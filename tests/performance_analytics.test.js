import assert from 'assert';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';

import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers } from '../backend/src/services/authService.js';
import { verifyGroth16Proof } from '../backend/src/services/zkVerifier.js';
import {
  recordAuthEvent,
  recordHealthCheckProbe,
  recordPerformanceMetric,
  calcAverage,
  calcMedian,
  calcP95,
  parseTimeRange,
} from '../backend/src/services/analyticsService.js';
import { apiResponseTimer } from '../backend/src/middleware/apiResponseTimer.js';
import { requireAuth, requireRole } from '../backend/src/middleware/auth.js';
import { validateLoginInput } from '../backend/src/middleware/validateInput.js';
import { resetRateLimiters } from '../backend/src/middleware/rateLimit.js';
import { loginUser } from '../backend/src/controllers/authController.js';
import { issueCredential, issueStudentCredential } from '../backend/src/controllers/issuerController.js';
import { revokeCredential } from '../backend/src/controllers/revocationController.js';
import { createVerificationChallenge, verifyProof } from '../backend/src/controllers/verifierController.js';
import {
  getPerformanceMetrics,
  getAuthenticationMetrics,
  getCredentialMetrics,
  getVerificationAnalytics,
  getEnhancedSystemHealth,
} from '../backend/src/controllers/analyticsController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'circuits/build');
const wasmPath = path.join(buildDir, 'age_verification_js/age_verification.wasm');
const zkeyPath = path.join(buildDir, 'age_verification_final.zkey');

function mockReqRes({ body = {}, params = {}, query: q = {}, headers = {}, method = 'GET', originalUrl = '/api/test', ip = '127.0.0.1' } = {}) {
  const listeners = {};
  const req = { body, params, query: q, headers, method, originalUrl, url: originalUrl, path: originalUrl, ip, socket: { remoteAddress: ip } };
  let statusCode = 200;
  let data = null;
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(v) {
      statusCode = v;
    },
    on(event, fn) {
      listeners[event] = fn;
    },
    emitFinish() {
      if (listeners.finish) listeners.finish();
    },
    status(c) {
      statusCode = c;
      return res;
    },
    set() {
      return res;
    },
    json(payload) {
      data = payload;
      return res;
    },
    getStatusCode: () => statusCode,
    getData: () => data,
  };
  return { req, res };
}

async function runChain(handlers, req, res) {
  let idx = 0;
  let nextCalled = true;
  while (idx < handlers.length && nextCalled) {
    nextCalled = false;
    const h = handlers[idx++];
    let err = null;
    await new Promise((resolve, reject) => {
      try {
        const ret = h(req, res, (e) => {
          nextCalled = true;
          err = e || null;
          resolve();
        });
        if (ret && typeof ret.then === 'function') ret.then(() => resolve(), reject);
        else if (!nextCalled) resolve();
      } catch (e) {
        reject(e);
      }
    });
    if (err) throw err;
  }
  return nextCalled;
}

async function run() {
  console.log('\n=== ZK-Trust Performance & Security Analytics Test Suite ===\n');
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  await initDatabase();
  await initIssuerKeys();
  await initDefaultUsers();
  resetRateLimiters();

  // Authenticate all 4 roles (also generates real authentication_events!)
  const tokens = {};
  for (const acc of [
    { role: 'ADMIN', email: 'admin@zktrust.local', password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!' },
    { role: 'ISSUER', email: 'issuer@zktrust.local', password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!' },
    { role: 'HOLDER', email: 'holder@zktrust.local', password: process.env.DEMO_HOLDER_PASSWORD || 'Holder@ZK2026!' },
    { role: 'VERIFIER', email: 'verifier@zktrust.local', password: process.env.DEMO_VERIFIER_PASSWORD || 'Verifier@ZK2026!' },
  ]) {
    const { req, res } = mockReqRes({ body: { email: acc.email, password: acc.password }, method: 'POST', originalUrl: '/api/auth/login' });
    await runChain([validateLoginInput, loginUser], req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    tokens[acc.role] = res.getData().token;
  }

  // Add 1 real failed login + 1 server error event to test auth denominator separation
  {
    const { req, res } = mockReqRes({ body: { email: 'holder@zktrust.local', password: 'WrongPassword!' }, method: 'POST', originalUrl: '/api/auth/login' });
    await runChain([validateLoginInput, loginUser], req, res);
    assert.strictEqual(res.getStatusCode(), 401);
  }
  await recordAuthEvent({ eventType: 'LOGIN', status: 'ERROR', failureCategory: 'SERVER_ERROR' });

  // Issue 2 credentials (1 AGE, 1 STUDENT) and revoke 1
  const ageIssue = mockReqRes({
    body: { fullName: 'Perf User', age: 21, dateOfBirth: '2005-05-14', issuerId: 'did:zktrust:issuer:gov-demo-1' },
    method: 'POST',
  });
  await issueCredential(ageIssue.req, ageIssue.res);
  assert.strictEqual(ageIssue.res.getStatusCode(), 201);
  const ageCred = ageIssue.res.getData();

  const stuIssue = mockReqRes({
    body: {
      studentId: 'STU-PERF-01',
      fullName: 'Perf Student',
      collegeName: 'MIT',
      department: 'CS',
      course: 'B.S. CS',
      graduationYear: 2027,
      issuerId: 'did:zktrust:issuer:mit-edu',
    },
    method: 'POST',
  });
  await issueStudentCredential(stuIssue.req, stuIssue.res);
  assert.strictEqual(stuIssue.res.getStatusCode(), 201);
  const stuCredId = stuIssue.res.getData().credential.credentialId;

  const revCall = mockReqRes({
    body: { credentialId: stuCredId, issuerId: 'did:zktrust:issuer:mit-edu', reason: 'Analytics test revocation' },
    method: 'POST',
  });
  await revokeCredential(revCall.req, revCall.res);
  assert.strictEqual(revCall.res.getStatusCode(), 200);

  // Real proof generation + verification + invalid fixture + replay attempt
  const ch1 = mockReqRes({ body: { minAge: 18, verifierId: 'v-perf', verifierName: 'Perf Gate' }, method: 'POST' });
  await createVerificationChallenge(ch1.req, ch1.res);
  const challenge1 = ch1.res.getData();

  const genStart = Date.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    {
      privateAge: '21',
      privateSecret: String(ageCred.privateData.secret),
      publicCommitment: String(ageCred.credential.commitment),
      minAge: '18',
      nonce: String(challenge1.nonce),
    },
    wasmPath,
    zkeyPath
  );
  const proofGenMs = Math.max(1, Date.now() - genStart);

  const validPayload = {
    requestId: challenge1.requestId,
    proof,
    publicSignals,
    credentialPayload: {
      credentialId: ageCred.credential.credentialId,
      issuerId: ageCred.credential.issuerId,
      commitment: ageCred.credential.commitment,
      issuedAt: ageCred.credential.issuedAt,
      expiresAt: ageCred.credential.expiresAt,
    },
    issuerSignature: ageCred.credential.issuerSignature,
    proofGenerationMs: proofGenMs,
  };

  await test('1-2. Real Groth16 proof generation & verification timings recorded cleanly', async () => {
    const vRes = mockReqRes({ body: validPayload, method: 'POST' });
    await verifyProof(vRes.req, vRes.res);
    assert.strictEqual(vRes.res.getStatusCode(), 200);

    // Controlled known-invalid proof fixture (BENCHMARK)
    const tamperedProof = { ...proof, pi_a: ['99999999', proof.pi_a[1], proof.pi_a[2]] };
    const invalidCheck = await verifyGroth16Proof(tamperedProof, publicSignals, {
      credentialType: 'AGE',
      operationId: 'fixture_tampered_1',
      dataSource: 'BENCHMARK',
      isKnownInvalidFixture: true,
    });
    assert.strictEqual(invalidCheck.isValid, false);
    assert.ok(invalidCheck.verificationTimeMs >= 0);

    // Replay attempt (should be categorized separately from invalid cryptographic proofs!)
    const replayRes = mockReqRes({ body: validPayload, method: 'POST' });
    await verifyProof(replayRes.req, replayRes.res);
    assert.strictEqual(replayRes.res.getStatusCode(), 400);
    assert.strictEqual(replayRes.res.getData().reasonCode, 'REPLAY_DETECTED');

    const perfReq = mockReqRes({ headers: { authorization: `Bearer ${tokens.ADMIN}` }, query: { range: '24h' } });
    await runChain([requireAuth, requireRole('ADMIN'), getPerformanceMetrics], perfReq.req, perfReq.res);
    assert.strictEqual(perfReq.res.getStatusCode(), 200);
    const data = perfReq.res.getData();
    assert.ok(data.proofGeneration.samples >= 1, 'Expected real PROOF_GEN_MS sample');
    assert.ok(data.proofVerification.samples >= 2, 'Expected real PROOF_VERIFY_MS samples');
    assert.ok(data.proofGeneration.avgMs > 0);
    assert.ok(data.proofVerification.avgMs >= 0);
  });

  await test('3 & 5. Verification analytics separates replays & measures 100% invalid proof rejection', async () => {
    const { req, res } = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      query: { range: 'all', source: 'ALL' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getVerificationAnalytics], req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.completedVerifications.successful, 1);
    assert.strictEqual(data.excludedCategories.replayAttempts, 1, 'Replay must be separated from invalid crypto proofs');
    assert.strictEqual(data.invalidProofRejection.submitted, 1);
    assert.strictEqual(data.invalidProofRejection.correctlyRejected, 1);
    assert.strictEqual(data.invalidProofRejection.incorrectlyAccepted, 0);
    assert.strictEqual(data.invalidProofRejection.rejectionRatePct, 100);
  });

  await test('4. Authentication success rate excludes server errors (4 ok / 5 valid = 80%)', async () => {
    const { req, res } = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      query: { range: '24h' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getAuthenticationMetrics], req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.successfulLogins, 4);
    assert.strictEqual(data.failedLogins, 1);
    assert.strictEqual(data.serverErrors, 1);
    assert.strictEqual(data.totalValidLoginAttempts, 5);
    assert.strictEqual(data.successRatePct, 80);
  });

  await test('6. Credential metrics exclude revoked credentials from active count & support type filter', async () => {
    const allRes = mockReqRes({ headers: { authorization: `Bearer ${tokens.ADMIN}` }, query: { range: 'all' } });
    await runChain([requireAuth, requireRole('ADMIN'), getCredentialMetrics], allRes.req, allRes.res);
    assert.strictEqual(allRes.res.getStatusCode(), 200);
    const allData = allRes.res.getData();
    assert.strictEqual(allData.totalIssued, 2);
    assert.strictEqual(allData.totalRevoked, 1);
    assert.strictEqual(allData.totalActive, 1);
    assert.ok(allData.trends.length >= 1);

    const stuRes = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      query: { range: 'all', credentialType: 'STUDENT' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getCredentialMetrics], stuRes.req, stuRes.res);
    assert.strictEqual(stuRes.res.getData().totalIssued, 1);
    assert.strictEqual(stuRes.res.getData().totalRevoked, 1);
    assert.strictEqual(stuRes.res.getData().totalActive, 0);
  });

  await test('7. API response timer middleware measures core APIs & excludes health/analytics routes', async () => {
    // Excluded routes must NOT record metrics
    const before = (await query(`SELECT COUNT(*) AS cnt FROM performance_metrics WHERE metric_type = 'API_RESPONSE_MS'`)).rows[0].cnt;
    for (const url of ['/api/health', '/api/admin/performance-metrics', '/api/admin/system-health']) {
      const m = mockReqRes({ originalUrl: url });
      await runChain([apiResponseTimer], m.req, m.res);
      m.res.emitFinish();
    }
    await new Promise((r) => setTimeout(r, 40));
    const afterExcluded = (await query(`SELECT COUNT(*) AS cnt FROM performance_metrics WHERE metric_type = 'API_RESPONSE_MS'`)).rows[0].cnt;
    assert.strictEqual(Number(afterExcluded), Number(before), 'Excluded endpoints must not be logged');

    // Included route MUST record timing
    const m2 = mockReqRes({ originalUrl: '/api/issuers', method: 'GET' });
    await runChain([apiResponseTimer], m2.req, m2.res);
    await new Promise((r) => setTimeout(r, 15));
    m2.res.emitFinish();
    await new Promise((r) => setTimeout(r, 60));
    const afterIncluded = (await query(`SELECT COUNT(*) AS cnt FROM performance_metrics WHERE metric_type = 'API_RESPONSE_MS'`)).rows[0].cnt;
    assert.ok(Number(afterIncluded) > Number(before), 'Included API route must record timing');
  });

  await test('8. System availability calculates accurately across multiple periodic health probes', async () => {
    await recordHealthCheckProbe();
    await recordHealthCheckProbe();
    await query(`INSERT INTO system_health_logs (service_name, status, response_time_ms) VALUES ('DATABASE', 'DOWN', 0)`);
    await recordHealthCheckProbe();

    const { req, res } = mockReqRes({ headers: { authorization: `Bearer ${tokens.ADMIN}` }, query: { range: '24h' } });
    await runChain([requireAuth, requireRole('ADMIN'), getEnhancedSystemHealth], req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.availability.totalProbes, 4);
    assert.strictEqual(data.availability.healthyProbes, 3);
    assert.strictEqual(data.availability.downProbes, 1);
    assert.strictEqual(data.availability.availabilityPct, 75);
  });

  await test('9-11. Stats helpers, date ranges, benchmark separation, and CSV export exist', async () => {
    assert.strictEqual(calcAverage([]), null);
    assert.strictEqual(calcMedian([10, 20, 30, 40]), 25);
    assert.strictEqual(calcP95([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]), 100);
    assert.strictEqual(parseTimeRange({ range: '7d' }).label, '7d');
    assert.strictEqual(parseTimeRange({ startDate: '2026-01-01', endDate: '2026-12-31' }).label, 'custom');

    const benchOnly = mockReqRes({ headers: { authorization: `Bearer ${tokens.ADMIN}` }, query: { source: 'BENCHMARK' } });
    await runChain([requireAuth, requireRole('ADMIN'), getVerificationAnalytics], benchOnly.req, benchOnly.res);
    assert.strictEqual(benchOnly.res.getData().invalidProofRejection.submitted, 1);

    const pageSrc = fs.readFileSync(path.join(rootDir, 'frontend/src/pages/PerformanceAnalytics.jsx'), 'utf8');
    assert.ok(pageSrc.includes('handleExportCsv'));
    assert.ok(pageSrc.includes('recharts'));
  });

  await test('12-14. All 5 analytics endpoints enforce ADMIN (200), non-ADMIN (403), unauthenticated (401)', async () => {
    const endpoints = [
      ['/api/admin/performance-metrics', getPerformanceMetrics],
      ['/api/admin/authentication-metrics', getAuthenticationMetrics],
      ['/api/admin/credential-metrics', getCredentialMetrics],
      ['/api/admin/verification-analytics', getVerificationAnalytics],
      ['/api/admin/system-health', getEnhancedSystemHealth],
    ];
    for (const [url, fn] of endpoints) {
      const u = mockReqRes({ originalUrl: url });
      await runChain([requireAuth, requireRole('ADMIN'), fn], u.req, u.res);
      assert.strictEqual(u.res.getStatusCode(), 401, `${url} must return 401`);

      for (const role of ['ISSUER', 'HOLDER', 'VERIFIER']) {
        const f = mockReqRes({ headers: { authorization: `Bearer ${tokens[role]}` }, originalUrl: url });
        await runChain([requireAuth, requireRole('ADMIN'), fn], f.req, f.res);
        assert.strictEqual(f.res.getStatusCode(), 403, `${url} must return 403 for ${role}`);
      }
    }
  });

  // Cleanly confirm zero sensitive data written to analytics tables
  await test('15. Analytics tables contain zero passwords, JWTs, or private witness data', async () => {
    const perfRows = JSON.stringify((await query('SELECT * FROM performance_metrics')).rows);
    const authRows = JSON.stringify((await query('SELECT * FROM authentication_events')).rows);
    for (const bad of ['Admin@ZK2026!', 'Holder@ZK2026!', 'scrypt$', 'privateSecret', '2005-05-14', 'eyJhbGci']) {
      assert.strictEqual(perfRows.includes(bad), false, `performance_metrics leaked ${bad}`);
      assert.strictEqual(authRows.includes(bad), false, `authentication_events leaked ${bad}`);
    }
  });

  console.log(`\n✅ All ${passed}/${passed} Performance & Security Analytics tests passed!\n`);
  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ Performance & Security Analytics tests failed:', err);
  process.exit(1);
});
