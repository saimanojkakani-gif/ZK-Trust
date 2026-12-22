import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';

const requireFromFrontend = createRequire(new URL('../frontend/package.json', import.meta.url));
const React = requireFromFrontend('react');
const ReactDOMServer = requireFromFrontend('react-dom/server');
const { QRCodeSVG } = requireFromFrontend('qrcode.react');
const jsQR = requireFromFrontend('jsqr');

import { buildCredentialQrPayload } from '../frontend/src/utils/qrPayload.js';
import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { config } from '../backend/src/config/index.js';
import { requireVerifierAuth } from '../backend/src/middleware/verifierAuth.js';
import {
  issueCredential,
  issueStudentCredential,
} from '../backend/src/controllers/issuerController.js';
import { revokeCredential } from '../backend/src/controllers/revocationController.js';
import {
  getVerifierEvents,
  createVerificationChallenge,
  verifyProof,
  verifySelectiveDisclosure,
  getAuditLogs,
  REPLAY_ERROR_MESSAGE,
} from '../backend/src/controllers/verifierController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const buildDir = path.resolve(__dirname, '../circuits/build');
const wasmPath = path.join(buildDir, 'age_verification_js/age_verification.wasm');
const zkeyPath = path.join(buildDir, 'age_verification_final.zkey');

function mockReqRes(body = {}, params = {}, queryParams = {}, headers = {}) {
  const req = { body, params, query: queryParams, headers };
  let statusCode = 200;
  let responseData = null;

  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    json(data) {
      responseData = data;
      return res;
    },
    getStatusCode: () => statusCode,
    getData: () => responseData,
  };

  return { req, res };
}

function encodeQrAndDecodeJsQr(value) {
  const svg = ReactDOMServer.renderToStaticMarkup(
    React.createElement(QRCodeSVG, {
      value,
      size: 240,
      level: value.length > 350 ? 'L' : 'M',
      marginSize: 2,
      bgColor: '#ffffff',
      fgColor: '#0f172a',
    })
  );
  const viewBox = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  const modules = parseInt(viewBox[1], 10);
  const fgPath = [...svg.matchAll(/<path[^>]*d="([^"]+)"/g)][1][1];
  const scale = 4;
  const imgSize = modules * scale;
  const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
  rgba.fill(255);
  const rectRegex = /M(\d+)[,\s]+(\d+)\s*h(\d+)v(\d+)/g;
  let m;
  while ((m = rectRegex.exec(fgPath)) !== null) {
    const [x0, y0, w, h] = [m[1], m[2], m[3], m[4]].map((n) => parseInt(n, 10));
    for (let y = y0 * scale; y < (y0 + h) * scale; y++) {
      for (let x = x0 * scale; x < (x0 + w) * scale; x++) {
        const idx = (y * imgSize + x) * 4;
        rgba[idx] = 15;
        rgba[idx + 1] = 23;
        rgba[idx + 2] = 42;
        rgba[idx + 3] = 255;
      }
    }
  }
  const decoded = jsQR(rgba, imgSize, imgSize);
  assert(decoded && decoded.data, 'jsQR must decode generated QRCodeSVG');
  return decoded.data;
}

async function runTests() {
  console.log('\n================================================================');
  console.log('   R3 VERIFIER INTEGRATION: AUTOMATED TEST SUITE (14 CASES)     ');
  console.log('================================================================\n');

  await initDatabase();
  await initIssuerKeys();

  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message}`);
    }
  }

  // Synthetic test identities
  const ageRes = mockReqRes({
    fullName: 'Riya Sharma Private',
    age: 22,
    dateOfBirth: '2004-03-19',
  });
  await issueCredential(ageRes.req, ageRes.res);
  const ageCred = ageRes.res.getData().credential;
  const agePrivate = ageRes.res.getData().privateData;

  const stuRes = mockReqRes({
    studentId: 'ADITYA-SECRET-2026-0042',
    fullName: 'Riya Sharma Private',
    collegeName: 'Massachusetts Institute of Technology',
    department: 'CSE',
    course: 'B.Tech CSE',
    graduationYear: 2027,
    issuerId: 'did:zktrust:issuer:mit-edu',
  });
  await issueStudentCredential(stuRes.req, stuRes.res);
  const stuCred = stuRes.res.getData().credential;

  const revokedRes = mockReqRes({
    fullName: 'Revoked User',
    age: 24,
    dateOfBirth: '2002-01-10',
  });
  await issueCredential(revokedRes.req, revokedRes.res);
  const revokedCred = revokedRes.res.getData().credential;
  const revokedPrivate = revokedRes.res.getData().privateData;

  await revokeCredential(
    mockReqRes({
      credentialId: revokedCred.credentialId,
      issuerId: revokedCred.issuerId,
      reason: 'Suspended for R3 test',
    }).req,
    mockReqRes().res
  );

  async function makeChallenge(overrides = {}) {
    const { req, res } = mockReqRes({
      eventId: 'evt_campus_hackathon',
      verifierId: 'verifier:campus-summit-18',
      verifierName: 'Campus Cybersecurity Summit Gate',
      purpose: 'Event entry age check (18+)',
      minAge: 18,
      ...overrides,
    });
    await createVerificationChallenge(req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    return res.getData();
  }

  async function proveAge(cred, priv, minAge, nonce) {
    return snarkjs.groth16.fullProve(
      {
        privateAge: priv.age.toString(),
        privateSecret: priv.secret.toString(),
        publicCommitment: cred.commitment.toString(),
        minAge: minAge.toString(),
        nonce: nonce.toString(),
      },
      wasmPath,
      zkeyPath
    );
  }

  let replayedSubmission = null;
  let replayChallenge = null;

  await test('0. GET /api/verifier/events returns available event metadata', async () => {
    const { req, res } = mockReqRes();
    await getVerifierEvents(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const events = res.getData().events;
    assert(Array.isArray(events) && events.length >= 3);
    assert(events.some((e) => e.eventId === 'evt_hackwithaditya_2026'));
  });

  await test('1. Valid ZK proof acceptance returns ACCESS_GRANTED, VERIFIED_OK, and audit entry', async () => {
    const ch = await makeChallenge();
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const submission = {
      requestId: ch.requestId,
      eventId: ch.eventId,
      proof,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    };

    const { req, res } = mockReqRes(submission);
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const body = res.getData();
    assert.strictEqual(body.verified, true);
    assert.strictEqual(body.accessDecision, 'ACCESS_GRANTED');
    assert.strictEqual(body.nonceStatus, 'VALID');
    assert.strictEqual(body.reasonCode, 'VERIFIED_OK');
    assert.strictEqual(body.eventId, 'evt_campus_hackathon');
    assert(body.verificationRefId && body.timestamp);

    replayedSubmission = submission;
    replayChallenge = ch;
  });

  await test('2. Invalid ZK proof structure rejection returns ACCESS_DENIED & INVALID_PROOF', async () => {
    const ch = await makeChallenge();
    const { publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const fakeProof = { pi_a: ['1', '2', '1'], pi_b: [['1', '2'], ['3', '4'], ['1', '0']], pi_c: ['1', '2', '1'] };
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof: fakeProof,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().accessDecision, 'ACCESS_DENIED');
    assert.strictEqual(res.getData().reasonCode, 'INVALID_PROOF');
  });

  await test('3. Tampered ZK proof rejection returns ACCESS_DENIED & INVALID_PROOF', async () => {
    const ch = await makeChallenge();
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const tampered = { ...proof, pi_a: ['777777777777777777777', proof.pi_a[1], proof.pi_a[2]] };
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof: tampered,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().verified, false);
    assert.strictEqual(res.getData().reasonCode, 'INVALID_PROOF');
  });

  await test('4. Valid student credential verification returns ACCESS_GRANTED', async () => {
    const { req, res } = mockReqRes({
      credentialType: 'STUDENT',
      eventId: 'evt_hackwithaditya_2026',
      verifierId: 'verifier:hackwithaditya-2026',
      verifierName: 'HackWithAditya 2026 Event Gate',
      credentialPayload: {
        credentialId: stuCred.credentialId,
        issuerId: stuCred.issuerId,
        commitment: stuCred.commitment,
        issuedAt: stuCred.issuedAt,
        expiresAt: stuCred.expiresAt,
      },
      issuerSignature: stuCred.issuerSignature,
      disclosedClaims: { enrollmentStatus: 'ENROLLED' },
    });
    await verifySelectiveDisclosure(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().accessDecision, 'ACCESS_GRANTED');
    assert.strictEqual(res.getData().reasonCode, 'VERIFIED_OK');
  });

  await test('5. Revoked credential rejection returns ACCESS_DENIED & CREDENTIAL_REVOKED', async () => {
    const ch = await makeChallenge();
    const { proof, publicSignals } = await proveAge(revokedCred, revokedPrivate, 18, ch.nonce);
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof,
      publicSignals,
      credentialPayload: revokedCred,
      issuerSignature: revokedCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().accessDecision, 'ACCESS_DENIED');
    assert.strictEqual(res.getData().reasonCode, 'CREDENTIAL_REVOKED');
  });

  await test('6. Missing nonce rejection returns MISSING_NONCE & nonceStatus=MISSING', async () => {
    const ch = await makeChallenge();
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof,
      publicSignals: [publicSignals[0], publicSignals[1], publicSignals[2], ''],
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().reasonCode, 'MISSING_NONCE');
    assert.strictEqual(res.getData().nonceStatus, 'MISSING');
  });

  await test('7. Invalid nonce rejection returns INVALID_NONCE & nonceStatus=INVALID', async () => {
    const ch = await makeChallenge();
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, '9876543210987654321');
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().reasonCode, 'INVALID_NONCE');
    assert.strictEqual(res.getData().nonceStatus, 'INVALID');
  });

  await test('8. Expired nonce/challenge rejection returns EXPIRED_NONCE & nonceStatus=EXPIRED', async () => {
    const ch = await makeChallenge();
    await query('UPDATE verification_requests SET expires_at = $1 WHERE request_id = $2', [
      new Date(Date.now() - 30000).toISOString(),
      ch.requestId,
    ]);
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const { req, res } = mockReqRes({
      requestId: ch.requestId,
      proof,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().reasonCode, 'EXPIRED_NONCE');
    assert.strictEqual(res.getData().nonceStatus, 'EXPIRED');
  });

  await test('9. Replayed proof rejection displays exact Replay Attack Detected message & logs REPLAY_DETECTED', async () => {
    const { req, res } = mockReqRes(replayedSubmission);
    await verifyProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    const body = res.getData();
    assert.strictEqual(body.accessDecision, 'ACCESS_DENIED');
    assert.strictEqual(body.reasonCode, 'REPLAY_DETECTED');
    assert.strictEqual(body.nonceStatus, 'ALREADY_CONSUMED');
    assert(body.error.includes(REPLAY_ERROR_MESSAGE));

    const logsRes = mockReqRes({}, {}, { eventId: 'evt_campus_hackathon', result: 'REJECTED' });
    await getAuditLogs(logsRes.req, logsRes.res);
    assert(
      logsRes.res
        .getData()
        .logs.some((l) => l.request_id === replayChallenge.requestId && l.reason_code === 'REPLAY_DETECTED')
    );
  });

  await test('10. Concurrent replay attempts: 5 simultaneous valid submissions -> STRICTLY 1 succeeds, 4 rejected', async () => {
    const ch = await makeChallenge({ eventId: 'evt_concurrent_test' });
    const { proof, publicSignals } = await proveAge(ageCred, agePrivate, 18, ch.nonce);
    const payload = {
      requestId: ch.requestId,
      eventId: ch.eventId,
      proof,
      publicSignals,
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    };

    const calls = Array.from({ length: 5 }, () => {
      const pair = mockReqRes(payload);
      return verifyProof(pair.req, pair.res).then(() => ({
        status: pair.res.getStatusCode(),
        data: pair.res.getData(),
      }));
    });

    const results = await Promise.all(calls);
    const accepted = results.filter((r) => r.status === 200 && r.data.verified === true);
    const rejected = results.filter((r) => r.status === 400 && r.data.reasonCode === 'REPLAY_DETECTED');

    assert.strictEqual(accepted.length, 1, `Expected exactly 1 accepted, got ${accepted.length}`);
    assert.strictEqual(rejected.length, 4, `Expected exactly 4 rejected as replay, got ${rejected.length}`);
  });

  await test('11. Audit log privacy: zero PII, secrets, raw credentials, or full proof payloads stored', async () => {
    const { req, res } = mockReqRes({}, {}, { limit: 100 });
    await getAuditLogs(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const logs = res.getData().logs;
    assert(logs.length >= 10);

    const dump = JSON.stringify(logs);
    assert(!dump.includes('Riya Sharma Private'), 'Student name leaked to audit logs!');
    assert(!dump.includes('2004-03-19'), 'DOB leaked to audit logs!');
    assert(!dump.includes('ADITYA-SECRET-2026-0042'), 'Student ID leaked to audit logs!');
    assert(!dump.includes(agePrivate.secret), 'Private secret salt leaked to audit logs!');
    assert(!dump.includes('"pi_a"'), 'Full ZK proof payload leaked to audit logs!');
    assert(!dump.includes('BEGIN PRIVATE KEY'), 'Private key leaked to audit logs!');
  });

  await test('12. Unauthorized verifier requests rejected with 401 when VERIFIER_API_KEY is configured', async () => {
    const prev = config.verification.verifierApiKey;
    config.verification.verifierApiKey = 'super-secret-verifier-key-123';
    try {
      // Missing key
      const missing = mockReqRes({}, {}, {}, {});
      let nextCalled = false;
      requireVerifierAuth(missing.req, missing.res, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, false);
      assert.strictEqual(missing.res.getStatusCode(), 401);
      assert.strictEqual(missing.res.getData().reasonCode, 'UNAUTHORIZED_VERIFIER');

      // Wrong key
      const wrong = mockReqRes({}, {}, {}, { 'x-verifier-api-key': 'wrong-key' });
      requireVerifierAuth(wrong.req, wrong.res, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, false);
      assert.strictEqual(wrong.res.getStatusCode(), 401);

      // Valid key
      const valid = mockReqRes({}, {}, {}, { 'x-verifier-api-key': 'super-secret-verifier-key-123' });
      requireVerifierAuth(valid.req, valid.res, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, true);
    } finally {
      config.verification.verifierApiKey = prev;
    }
  });

  await test('13. QR-based student credential verification workflow (QRCodeSVG -> jsQR -> verifySelectiveDisclosure)', async () => {
    const exportedStr = JSON.stringify(buildCredentialQrPayload(stuCred));
    const decodedStr = encodeQrAndDecodeJsQr(exportedStr);
    const parsed = JSON.parse(decodedStr);

    const { req, res } = mockReqRes({
      credentialType: parsed.credentialType,
      eventId: 'evt_hackwithaditya_2026',
      verifierId: 'verifier:hackwithaditya-2026',
      verifierName: 'HackWithAditya 2026 Event Gate',
      credentialPayload: {
        credentialId: parsed.credentialId,
        issuerId: parsed.issuerId,
        commitment: parsed.commitment,
        issuedAt: parsed.issuedAt,
        expiresAt: parsed.expiresAt,
      },
      issuerSignature: parsed.issuerSignature,
      disclosedClaims: { enrollmentStatus: 'ENROLLED' },
    });
    await verifySelectiveDisclosure(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().accessDecision, 'ACCESS_GRANTED');
  });

  await test('14. Verification API error handling (missing params, unknown challenge 404, malformed signals)', async () => {
    const missing = mockReqRes({});
    await verifyProof(missing.req, missing.res);
    assert.strictEqual(missing.res.getStatusCode(), 400);
    assert.strictEqual(missing.res.getData().reasonCode, 'MISSING_PARAMETERS');

    const unknown = mockReqRes({
      requestId: 'req_does_not_exist',
      proof: {},
      publicSignals: ['1', '2', '18', '4'],
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(unknown.req, unknown.res);
    assert.strictEqual(unknown.res.getStatusCode(), 404);
    assert.strictEqual(unknown.res.getData().reasonCode, 'CHALLENGE_NOT_FOUND');

    const ch = await makeChallenge();
    const malformed = mockReqRes({
      requestId: ch.requestId,
      proof: {},
      publicSignals: ['only-one'],
      credentialPayload: ageCred,
      issuerSignature: ageCred.issuerSignature,
    });
    await verifyProof(malformed.req, malformed.res);
    assert.strictEqual(malformed.res.getStatusCode(), 400);
    assert.strictEqual(malformed.res.getData().reasonCode, 'MALFORMED_SIGNALS');
  });

  console.log('\n================================================================');
  console.log(`R3 VERIFIER INTEGRATION SUMMARY: ${passed} of ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) process.exit(1);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal R3 test error:', err);
  process.exit(1);
});
