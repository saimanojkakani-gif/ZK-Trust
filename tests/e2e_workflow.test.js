import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';

import { initDatabase, isUsingInMemoryDb } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers } from '../backend/src/services/authService.js';
import { resetRateLimiters } from '../backend/src/middleware/rateLimit.js';
import { validateLoginInput } from '../backend/src/middleware/validateInput.js';
import { requireAuth, requireRole, optionalRbac } from '../backend/src/middleware/auth.js';
import { loginUser, getAdminOverview } from '../backend/src/controllers/authController.js';
import { issueCredential, getCredentialStatus } from '../backend/src/controllers/issuerController.js';
import {
  createVerificationChallenge,
  verifyProof,
  getAuditLogs,
} from '../backend/src/controllers/verifierController.js';
import { revokeCredential } from '../backend/src/controllers/revocationController.js';
import { stopHealthMonitor } from '../backend/src/services/analyticsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const buildDir = path.resolve(__dirname, '../circuits/build');
const wasmPath = path.join(buildDir, 'age_verification_js/age_verification.wasm');
const zkeyPath = path.join(buildDir, 'age_verification_final.zkey');

function mockReqRes({ body = {}, params = {}, query = {}, headers = {}, method = 'GET', originalUrl = '/api/test', ip = '127.0.0.1' } = {}) {
  const req = { body, params, query, headers, method, originalUrl, path: originalUrl, ip, socket: { remoteAddress: ip } };
  let statusCode = 200;
  let data = null;
  const res = {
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

/**
 * End-to-End 9-Step Core User Workflow Test:
 * Health -> Authenticate -> Issue -> Verify Status -> Groth16 Prove & Verify
 * -> Valid Accepted -> Tampered Rejected -> Privacy Audit Log -> Revoke & Block
 */
async function runE2E() {
  console.log('\n================================================================');
  console.log('   ZK-TRUST END-TO-END WORKFLOW TEST (9 STEPS)');
  console.log('================================================================\n');

  let passed = 0;
  async function step(label, fn) {
    await fn();
    passed++;
    console.log(`  [PASS] ${label}`);
  }

  // Step 1: Initialize isolated in-memory backend & verify health readiness
  await step('STEP 1: Initialize backend DB/keys/users and confirm health state', async () => {
    await initDatabase();
    await initIssuerKeys();
    await initDefaultUsers();
    resetRateLimiters();
    assert.strictEqual(isUsingInMemoryDb(), true, 'E2E test must run in isolated in-memory DB');
  });

  // Step 2: Authenticate issuer & admin accounts
  let issuerToken;
  let adminToken;
  await step('STEP 2: Authenticate ISSUER and ADMIN using scrypt + JWT login flow', async () => {
    const iss = mockReqRes({
      body: { email: 'issuer@zktrust.local', password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!' },
      method: 'POST',
      originalUrl: '/api/auth/login',
    });
    await runChain([validateLoginInput, loginUser], iss.req, iss.res);
    assert.strictEqual(iss.res.getStatusCode(), 200);
    issuerToken = iss.res.getData().token;

    const adm = mockReqRes({
      body: { email: 'admin@zktrust.local', password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!' },
      method: 'POST',
      originalUrl: '/api/auth/login',
    });
    await runChain([validateLoginInput, loginUser], adm.req, adm.res);
    assert.strictEqual(adm.res.getStatusCode(), 200);
    adminToken = adm.res.getData().token;
  });

  // Step 3: Issue synthetic digital age credential
  let issued;
  await step('STEP 3: Issue synthetic Age credential via authenticated ISSUER endpoint', async () => {
    const { req, res } = mockReqRes({
      body: {
        fullName: 'E2E Synthetic Citizen',
        age: 22,
        dateOfBirth: '2004-06-15',
        issuerId: 'did:zktrust:issuer:gov-demo-1',
      },
      headers: { authorization: `Bearer ${issuerToken}` },
      method: 'POST',
      originalUrl: '/api/issuer/issue-credential',
    });
    await runChain([optionalRbac('ISSUER', 'ADMIN'), issueCredential], req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    issued = res.getData();
    assert.ok(issued.credential?.credentialId);
    assert.ok(issued.credential?.issuerSignature);
    assert.ok(issued.privateData?.secret);
  });

  // Step 4: Confirm issued credential status is ACTIVE
  await step('STEP 4: Confirm issued credential status is ACTIVE in registry', async () => {
    const { req, res } = mockReqRes({ params: { id: issued.credential.credentialId } });
    await getCredentialStatus(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().status, 'ACTIVE');
  });

  // Step 5 & 6: Create challenge, generate REAL Groth16 proof, verify acceptance
  let validChallenge;
  let validProof;
  let validSignals;
  await step('STEP 5-6: Generate real Groth16 proof (Age >= 18) and confirm backend ACCEPTS it', async () => {
    const ch = mockReqRes({
      body: { verifierId: 'verifier:e2e', verifierName: 'E2E Event Gate', minAge: 18 },
      method: 'POST',
    });
    await createVerificationChallenge(ch.req, ch.res);
    assert.strictEqual(ch.res.getStatusCode(), 201);
    validChallenge = ch.res.getData();

    const start = Date.now();
    const out = await snarkjs.groth16.fullProve(
      {
        privateAge: '22',
        privateSecret: String(issued.privateData.secret),
        publicCommitment: String(issued.credential.commitment),
        minAge: '18',
        nonce: String(validChallenge.nonce),
      },
      wasmPath,
      zkeyPath
    );
    const proofGenerationMs = Math.max(1, Date.now() - start);
    validProof = out.proof;
    validSignals = out.publicSignals;

    const ver = mockReqRes({
      body: {
        requestId: validChallenge.requestId,
        proof: validProof,
        publicSignals: validSignals,
        credentialPayload: {
          credentialId: issued.credential.credentialId,
          issuerId: issued.credential.issuerId,
          commitment: issued.credential.commitment,
          issuedAt: issued.credential.issuedAt,
          expiresAt: issued.credential.expiresAt,
        },
        issuerSignature: issued.credential.issuerSignature,
        proofGenerationMs,
      },
      method: 'POST',
    });
    await verifyProof(ver.req, ver.res);
    assert.strictEqual(ver.res.getStatusCode(), 200);
    assert.strictEqual(ver.res.getData().verified, true);
    assert.strictEqual(ver.res.getData().accessDecision, 'ACCESS_GRANTED');
  });

  // Step 7: Tampered / invalid proof rejected
  await step('STEP 7: Verify tampered Groth16 proof is REJECTED cryptographically', async () => {
    const ch = mockReqRes({
      body: { verifierId: 'verifier:e2e', verifierName: 'E2E Tamper Gate', minAge: 18 },
      method: 'POST',
    });
    await createVerificationChallenge(ch.req, ch.res);
    const challenge2 = ch.res.getData();

    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        privateAge: '22',
        privateSecret: String(issued.privateData.secret),
        publicCommitment: String(issued.credential.commitment),
        minAge: '18',
        nonce: String(challenge2.nonce),
      },
      wasmPath,
      zkeyPath
    );

    const tamperedProof = { ...proof, pi_a: ['123456789', proof.pi_a[1], proof.pi_a[2]] };
    const ver = mockReqRes({
      body: {
        requestId: challenge2.requestId,
        proof: tamperedProof,
        publicSignals,
        credentialPayload: {
          credentialId: issued.credential.credentialId,
          issuerId: issued.credential.issuerId,
          commitment: issued.credential.commitment,
          issuedAt: issued.credential.issuedAt,
          expiresAt: issued.credential.expiresAt,
        },
        issuerSignature: issued.credential.issuerSignature,
      },
      method: 'POST',
    });
    await verifyProof(ver.req, ver.res);
    assert.strictEqual(ver.res.getStatusCode(), 400);
    assert.strictEqual(ver.res.getData().reasonCode, 'INVALID_PROOF');
  });

  // Step 8: Privacy-preserving audit record check (zero PII/DOB/secrets)
  await step('STEP 8: Verify audit logs record metadata with ZERO private PII/DOB/witness secrets', async () => {
    const logs = mockReqRes({ query: { limit: '20' } });
    await getAuditLogs(logs.req, logs.res);
    assert.strictEqual(logs.res.getStatusCode(), 200);
    const raw = JSON.stringify(logs.res.getData().logs);
    assert.ok(raw.includes('VERIFIED_OK'));
    assert.ok(raw.includes('INVALID_PROOF'));
    for (const secret of ['E2E Synthetic Citizen', '2004-06-15', String(issued.privateData.secret), '"age":22']) {
      assert.strictEqual(raw.includes(secret), false, `Audit log must not leak ${secret}`);
    }

    // Confirm admin overview also works with adminToken
    const ov = mockReqRes({ headers: { authorization: `Bearer ${adminToken}` } });
    await runChain([requireAuth, requireRole('ADMIN'), getAdminOverview], ov.req, ov.res);
    assert.strictEqual(ov.res.getStatusCode(), 200);
  });

  // Step 9: Revoke credential & confirm subsequent verification fails
  await step('STEP 9: Revoke credential and confirm fresh verification attempt is DENIED', async () => {
    const rev = mockReqRes({
      body: {
        credentialId: issued.credential.credentialId,
        issuerId: 'did:zktrust:issuer:gov-demo-1',
        reason: 'E2E lifecycle revocation test',
      },
      headers: { authorization: `Bearer ${issuerToken}` },
      method: 'POST',
      originalUrl: '/api/credentials/revoke',
    });
    await runChain([optionalRbac('ISSUER', 'ADMIN'), revokeCredential], rev.req, rev.res);
    assert.strictEqual(rev.res.getStatusCode(), 200);

    const ch = mockReqRes({
      body: { verifierId: 'verifier:e2e', verifierName: 'E2E Revocation Gate', minAge: 18 },
      method: 'POST',
    });
    await createVerificationChallenge(ch.req, ch.res);
    const challenge3 = ch.res.getData();

    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        privateAge: '22',
        privateSecret: String(issued.privateData.secret),
        publicCommitment: String(issued.credential.commitment),
        minAge: '18',
        nonce: String(challenge3.nonce),
      },
      wasmPath,
      zkeyPath
    );

    const ver = mockReqRes({
      body: {
        requestId: challenge3.requestId,
        proof,
        publicSignals,
        credentialPayload: {
          credentialId: issued.credential.credentialId,
          issuerId: issued.credential.issuerId,
          commitment: issued.credential.commitment,
          issuedAt: issued.credential.issuedAt,
          expiresAt: issued.credential.expiresAt,
        },
        issuerSignature: issued.credential.issuerSignature,
      },
      method: 'POST',
    });
    await verifyProof(ver.req, ver.res);
    assert.strictEqual(ver.res.getStatusCode(), 400);
    assert.strictEqual(ver.res.getData().reasonCode, 'CREDENTIAL_REVOKED');
  });

  stopHealthMonitor();
  console.log(`\n✅ E2E Workflow Summary: ${passed}/${passed} steps passed!\n`);
  process.exit(0);
}

runE2E().catch((err) => {
  stopHealthMonitor();
  console.error('\n❌ E2E Workflow test failed:', err);
  process.exit(1);
});
