import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';

// Load frontend React/QR dependencies so we test the EXACT QRCodeSVG renderer & jsQR decoder used in production UI
const requireFromFrontend = createRequire(new URL('../frontend/package.json', import.meta.url));
const React = requireFromFrontend('react');
const ReactDOMServer = requireFromFrontend('react-dom/server');
const { QRCodeSVG } = requireFromFrontend('qrcode.react');
const jsQR = requireFromFrontend('jsqr');

import {
  buildCredentialQrPayload,
  buildSessionQrPayloadString,
  parseQrPayload,
  findSensitiveQrFields,
} from '../frontend/src/utils/qrPayload.js';

import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { generateRandomSecret } from '../backend/src/services/cryptoService.js';
import { issueCredential, issueStudentCredential } from '../backend/src/controllers/issuerController.js';
import {
  createQrSession,
  getQrSession,
  scanQrSession,
  submitQrProof,
  rejectQrSession,
  getConsentRecords,
} from '../backend/src/controllers/qrController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const buildDir = path.resolve(__dirname, '../circuits/build');
const wasmPath = path.join(buildDir, 'age_verification_js/age_verification.wasm');
const zkeyPath = path.join(buildDir, 'age_verification_final.zkey');

function mockReqRes(body = {}, params = {}, queryParams = {}) {
  const req = { body, params, query: queryParams };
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

/**
 * Renders the real qrcode.react QRCodeSVG component to SVG markup,
 * rasterizes the module rectangles into an RGBA bitmap, and decodes it with jsQR.
 */
function encodeAndDecodeWithQrAndJsQr(value, size = 256, level = null) {
  const effectiveLevel = level || (value.length > 350 ? 'L' : 'M');
  const svg = ReactDOMServer.renderToStaticMarkup(
    React.createElement(QRCodeSVG, {
      value,
      size,
      level: effectiveLevel,
      marginSize: 2,
      bgColor: '#ffffff',
      fgColor: '#0f172a',
    })
  );

  const viewBoxMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert(viewBoxMatch, 'QRCodeSVG must emit a valid viewBox');
  const modules = parseInt(viewBoxMatch[1], 10);

  // Grab the second <path> (foreground dark modules)
  const paths = [...svg.matchAll(/<path[^>]*d="([^"]+)"/g)];
  assert(paths.length >= 2, 'QRCodeSVG must render background and foreground paths');
  const fgPath = paths[1][1];

  const scale = 4;
  const imgSize = modules * scale;
  const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
  // Fill white
  rgba.fill(255);

  const rectRegex = /M(\d+)[,\s]+(\d+)\s*h(\d+)v(\d+)/g;
  let rectCount = 0;
  let match;
  while ((match = rectRegex.exec(fgPath)) !== null) {
    rectCount++;
    const x0 = parseInt(match[1], 10);
    const y0 = parseInt(match[2], 10);
    const w = parseInt(match[3], 10);
    const h = parseInt(match[4], 10);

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
  assert(rectCount > 0, 'QR foreground path must contain encoded module rectangles');

  const decoded = jsQR(rgba, imgSize, imgSize);
  assert(decoded && decoded.data, 'jsQR failed to decode the SVG QR code produced by qrcode.react');
  return { decoded: decoded.data, modules, rectCount };
}

async function runTests() {
  console.log('\n================================================================');
  console.log('   QR CODE ENCODING/DECODING & SESSION INTEGRATION TEST SUITE   ');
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

  // Issue test credentials
  const userAge = 23;
  const userSecret = generateRandomSecret();
  const ageIssue = mockReqRes({ age: userAge, secret: userSecret, fullName: 'Alice Private' });
  await issueCredential(ageIssue.req, ageIssue.res);
  const ageCred = ageIssue.res.getData().credential;

  const stuIssue = mockReqRes({
    studentId: 'MIT-SECRET-998877',
    fullName: 'Bob Student',
    collegeName: 'Massachusetts Institute of Technology',
    department: 'Electrical Engineering',
    course: 'M.S. CS',
    graduationYear: 2027,
    issuerId: 'did:zktrust:issuer:mit-edu',
  });
  await issueStudentCredential(stuIssue.req, stuIssue.res);
  const stuCred = stuIssue.res.getData().credential;

  console.log('--- Group 1: Privacy & Payload Helpers ---');

  await test('buildCredentialQrPayload excludes DOB, exact age, student ID, name, secret, and extra PII', async () => {
    const exported = buildCredentialQrPayload({
      ...stuCred,
      studentId: 'MIT-SECRET-998877',
      age: 22,
      dateOfBirth: '2004-05-12',
      fullName: 'Bob Student',
      secret: 'super-secret-salt',
      privateData: { age: 22 },
    });

    assert.strictEqual(findSensitiveQrFields(exported).length, 0);
    assert.strictEqual(exported.department, undefined);
    assert.strictEqual(exported.course, undefined);
    assert.strictEqual(exported.collegeName, undefined);
    assert.strictEqual(exported.graduationYear, undefined);
    assert.strictEqual(exported.credentialId, stuCred.credentialId);
    assert.strictEqual(exported.commitment, stuCred.commitment);
    assert.strictEqual(exported.issuerSignature, stuCred.issuerSignature);
  });

  await test('parseQrPayload accepts valid JSON sessions & zktrust:// deep links, rejects unsafe/invalid payloads', async () => {
    const deep = parseQrPayload('zktrust://verify?sessionId=qr_sess_abc123&type=AGE&nonce=999');
    assert.strictEqual(deep.valid, true);
    assert.strictEqual(deep.kind, 'session');
    assert.strictEqual(deep.session.sessionId, 'qr_sess_abc123');
    assert.strictEqual(deep.session.credentialType, 'AGE');
    assert.strictEqual(deep.session.nonce, '999');

    const badJson = parseQrPayload('not-json-at-all');
    assert.strictEqual(badJson.valid, false);

    const credQr = parseQrPayload(JSON.stringify(buildCredentialQrPayload(ageCred)));
    assert.strictEqual(credQr.valid, false);
    assert.strictEqual(credQr.kind, 'credential');

    const unsafeQr = parseQrPayload(JSON.stringify({ sessionId: 'qr_sess_1', dateOfBirth: '2000-01-01' }));
    assert.strictEqual(unsafeQr.valid, false);
    assert(unsafeQr.error.includes('dateOfBirth'));
  });

  console.log('\n--- Group 2: Real QR Code Round-Trip (qrcode.react -> jsQR) ---');

  let ageQrSession = null;
  await test('Creates AGE QR session and round-trip decodes generated QRCodeSVG via jsQR', async () => {
    const { req, res } = mockReqRes({
      verifierId: 'verifier:campus-bar',
      verifierName: 'Campus Lounge Terminal',
      credentialType: 'AGE',
      requiredClaims: { minAge: 21 },
      expirySeconds: 300,
    });
    await createQrSession(req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    ageQrSession = res.getData();

    const qrStr = buildSessionQrPayloadString(ageQrSession);
    const parsedQr = JSON.parse(qrStr);
    assert.strictEqual(findSensitiveQrFields(parsedQr).length, 0, 'Session QR must contain zero sensitive fields');

    const { decoded, modules } = encodeAndDecodeWithQrAndJsQr(qrStr, 256);
    assert.strictEqual(decoded, qrStr, 'Decoded QR content must match original session payload exactly');
    assert(modules >= 21, `Expected valid ISO/IEC 18004 module count >= 21, got ${modules}`);

    const parsedDecoded = parseQrPayload(decoded);
    assert.strictEqual(parsedDecoded.valid, true);
    assert.strictEqual(parsedDecoded.session.sessionId, ageQrSession.sessionId);
    assert.strictEqual(parsedDecoded.session.nonce, ageQrSession.nonce);
  });

  await test('Round-trip decodes zktrust:// deep-link QR via jsQR', async () => {
    const { decoded } = encodeAndDecodeWithQrAndJsQr(ageQrSession.qrDeepLink, 240);
    assert.strictEqual(decoded, ageQrSession.qrDeepLink);
    const parsed = parseQrPayload(decoded);
    assert.strictEqual(parsed.valid, true);
    assert.strictEqual(parsed.session.sessionId, ageQrSession.sessionId);
  });

  await test('Round-trip decodes exported wallet credential QR via jsQR with zero PII', async () => {
    const exportStr = JSON.stringify(buildCredentialQrPayload(stuCred));
    const { decoded } = encodeAndDecodeWithQrAndJsQr(exportStr, 240);
    assert.strictEqual(decoded, exportStr);
    const parsed = JSON.parse(decoded);
    assert.strictEqual(findSensitiveQrFields(parsed).length, 0);
    assert(!decoded.includes('MIT-SECRET-998877'), 'QR must never contain raw student ID');
    assert(!decoded.includes('Bob Student'), 'QR must never contain full name');
  });

  console.log('\n--- Group 3: QR Session Lifecycle, Security & Groth16 Proof Integration ---');

  await test('Returns 404 for invalid/non-existent QR session ID', async () => {
    const { req, res } = mockReqRes({}, { id: 'qr_sess_does_not_exist' });
    await getQrSession(req, res);
    assert.strictEqual(res.getStatusCode(), 404);
  });

  await test('Transitions PENDING -> SCANNED on scanQrSession', async () => {
    const { req, res } = mockReqRes({}, { id: ageQrSession.sessionId });
    await scanQrSession(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().status, 'SCANNED');
  });

  await test('Rejects AGE>=18 Groth16 proof submitted to an AGE>=21 QR session', async () => {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        privateAge: userAge.toString(),
        privateSecret: userSecret.toString(),
        publicCommitment: ageCred.commitment.toString(),
        minAge: '18',
        nonce: ageQrSession.nonce.toString(),
      },
      wasmPath,
      zkeyPath
    );

    const { req, res } = mockReqRes(
      {
        proof,
        publicSignals,
        credentialPayload: {
          credentialId: ageCred.credentialId,
          issuerId: ageCred.issuerId,
          commitment: ageCred.commitment,
          issuedAt: ageCred.issuedAt,
          expiresAt: ageCred.expiresAt,
        },
        issuerSignature: ageCred.issuerSignature,
        disclosedClaims: { minAge: 18 },
      },
      { id: ageQrSession.sessionId }
    );
    await submitQrProof(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert(res.getData().error.includes('does not satisfy session requirement'));
  });

  await test('Accepts real AGE>=21 Groth16 proof bound to QR session nonce and prevents replay', async () => {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        privateAge: userAge.toString(),
        privateSecret: userSecret.toString(),
        publicCommitment: ageCred.commitment.toString(),
        minAge: '21',
        nonce: ageQrSession.nonce.toString(),
      },
      wasmPath,
      zkeyPath
    );

    const submitPayload = {
      proof,
      publicSignals,
      credentialPayload: {
        credentialId: ageCred.credentialId,
        issuerId: ageCred.issuerId,
        commitment: ageCred.commitment,
        issuedAt: ageCred.issuedAt,
        expiresAt: ageCred.expiresAt,
      },
      issuerSignature: ageCred.issuerSignature,
      disclosedClaims: { minAge: 21 },
    };

    const ok = mockReqRes(submitPayload, { id: ageQrSession.sessionId });
    await submitQrProof(ok.req, ok.res);
    assert.strictEqual(ok.res.getStatusCode(), 200);
    assert.strictEqual(ok.res.getData().result.verified, true);
    assert.strictEqual(ok.res.getData().result.securityChecks.zkProofValid, true);

    // Replay attempt must fail
    const replay = mockReqRes(submitPayload, { id: ageQrSession.sessionId });
    await submitQrProof(replay.req, replay.res);
    assert.strictEqual(replay.res.getStatusCode(), 400);
  });

  await test('Transitions expired SCANNED session to EXPIRED on getQrSession', async () => {
    const create = mockReqRes({ credentialType: 'STUDENT', requiredClaims: { enrollmentStatus: 'ENROLLED' } });
    await createQrSession(create.req, create.res);
    const sessId = create.res.getData().sessionId;

    const scan = mockReqRes({}, { id: sessId });
    await scanQrSession(scan.req, scan.res);
    assert.strictEqual(scan.res.getStatusCode(), 200);

    await query('UPDATE qr_verification_sessions SET expires_at = $1 WHERE session_id = $2', [
      new Date(Date.now() - 10000).toISOString(),
      sessId,
    ]);

    const poll = mockReqRes({}, { id: sessId });
    await getQrSession(poll.req, poll.res);
    assert.strictEqual(poll.res.getData().status, 'EXPIRED');
  });

  await test('Supports rejecting a QR session and recording consent refusal', async () => {
    const create = mockReqRes({ credentialType: 'STUDENT', requiredClaims: { enrollmentStatus: 'ENROLLED' } });
    await createQrSession(create.req, create.res);
    const sessId = create.res.getData().sessionId;

    const rej = mockReqRes({ reason: 'User declined', credentialId: stuCred.credentialId }, { id: sessId });
    await rejectQrSession(rej.req, rej.res);
    assert.strictEqual(rej.res.getStatusCode(), 200);
    assert.strictEqual(rej.res.getData().status, 'REJECTED');

    const consent = mockReqRes();
    await getConsentRecords(consent.req, consent.res);
    const found = consent.res.getData().consentRecords.find((r) => r.session_or_request_id === sessId);
    assert(found && found.consent_action === 'REJECTED');
  });

  console.log('\n================================================================');
  console.log(`QR PAYLOAD & SESSION TEST SUMMARY: ${passed} of ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal QR test error:', err);
  process.exit(1);
});
