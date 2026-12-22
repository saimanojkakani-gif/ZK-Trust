import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';

import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import {
  issueCredential,
  getCredentialStatus,
} from '../backend/src/controllers/issuerController.js';
import {
  revokeCredential,
  getRevocationStatus,
  batchCheckStatus,
  listRevocations,
} from '../backend/src/controllers/revocationController.js';
import {
  createVerificationChallenge,
  verifyProof,
  getAuditLogs,
} from '../backend/src/controllers/verifierController.js';
import {
  addCredentialEntry,
  applyStatusUpdates,
  getEffectiveCredentialStatus,
  saveWalletState,
  loadWalletState,
} from '../frontend/src/utils/walletStore.js';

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

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

async function runTests() {
  console.log('\n================================================================');
  console.log('   PHASE-2 R1: END-TO-END REVOCATION INTEGRATION TEST SUITE     ');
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

  const storage = createMemoryStorage();
  const revocationReason = 'Synthetic test: Credential compromised and reissued';
  let issuedCred = null;
  let issuedPrivate = null;
  let wallet = loadWalletState(storage);
  let challenge = null;

  // Step 1: Issue a valid synthetic age credential
  await test('1. Issue a valid synthetic age credential', async () => {
    const { req, res } = mockReqRes({
      fullName: 'Synthetic Demo User',
      age: 24,
      dateOfBirth: '2002-06-15',
    });
    await issueCredential(req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    const data = res.getData();
    issuedCred = data.credential;
    issuedPrivate = data.privateData;
    assert(issuedCred.credentialId.startsWith('cred_age_'));

    const added = addCredentialEntry(wallet, issuedCred, issuedPrivate);
    assert.strictEqual(added.added, true);
    saveWalletState(storage, added.credentials, added.activeCredentialId);
    wallet = added;
  });

  // Step 2: Confirm initial status is ACTIVE
  await test('2. Confirm initial status is ACTIVE across credential & revocation APIs', async () => {
    const statusCall = mockReqRes({}, { id: issuedCred.credentialId });
    await getCredentialStatus(statusCall.req, statusCall.res);
    assert.strictEqual(statusCall.res.getStatusCode(), 200);
    assert.strictEqual(statusCall.res.getData().status, 'ACTIVE');
    assert.strictEqual(statusCall.res.getData().isRevoked, false);

    const revStatus = mockReqRes({}, { id: issuedCred.credentialId });
    await getRevocationStatus(revStatus.req, revStatus.res);
    assert.strictEqual(revStatus.res.getStatusCode(), 200);
    assert.strictEqual(revStatus.res.getData().status, 'ACTIVE');
    assert.strictEqual(revStatus.res.getData().isRevoked, false);
  });

  // Step 3: Revoke that credential through the existing revocation API
  await test('3. Revoke credential through POST /api/credentials/revoke', async () => {
    const { req, res } = mockReqRes({
      credentialId: issuedCred.credentialId,
      issuerId: issuedCred.issuerId,
      reason: revocationReason,
    });
    await revokeCredential(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert(res.getData().revocation);
    assert.strictEqual(res.getData().revocation.credential_id, issuedCred.credentialId);
    assert.strictEqual(res.getData().revocation.reason, revocationReason);
  });

  // Step 4: Confirm database records the revocation
  await test('4. Confirm database records revocation in credentials, credential_revocations, and listRevocations', async () => {
    const credRow = await query('SELECT status FROM credentials WHERE credential_id = $1', [
      issuedCred.credentialId,
    ]);
    assert.strictEqual(credRow.rows.length, 1);
    assert.strictEqual(credRow.rows[0].status, 'REVOKED');

    const revRow = await query(
      'SELECT credential_id, issuer_id, reason, revoked_at FROM credential_revocations WHERE credential_id = $1',
      [issuedCred.credentialId]
    );
    assert.strictEqual(revRow.rows.length, 1);
    assert.strictEqual(revRow.rows[0].reason, revocationReason);
    assert.strictEqual(revRow.rows[0].issuer_id, issuedCred.issuerId);

    const listCall = mockReqRes();
    await listRevocations(listCall.req, listCall.res);
    assert.strictEqual(listCall.res.getStatusCode(), 200);
    assert(
      listCall.res.getData().revocations.some((r) => r.credential_id === issuedCred.credentialId),
      'Public revocation list must include the revoked credential'
    );
  });

  // Step 5: Confirm wallet refreshes and displays REVOKED
  await test('5. Confirm wallet refresh + batch sync displays REVOKED status', async () => {
    const reloaded = loadWalletState(storage);
    const ids = reloaded.credentials.map((c) => c.credential.credentialId);
    const batch = mockReqRes({ credentialIds: ids });
    await batchCheckStatus(batch.req, batch.res);
    assert.strictEqual(batch.res.getStatusCode(), 200);

    const synced = applyStatusUpdates(reloaded, batch.res.getData().statuses);
    assert.strictEqual(synced.changed, true);
    saveWalletState(storage, synced.credentials, synced.activeCredentialId);

    const refreshedAgain = loadWalletState(storage);
    const target = refreshedAgain.credentials.find(
      (c) => c.credential.credentialId === issuedCred.credentialId
    );
    assert(target);
    assert.strictEqual(target.credential.status, 'REVOKED');
    assert.strictEqual(getEffectiveCredentialStatus(target.credential), 'REVOKED');
    assert.strictEqual(target.credential.revocationDetails.reason, revocationReason);
  });

  // Step 6: Create a fresh verification challenge
  await test('6. Create a fresh verification challenge (Age >= 18)', async () => {
    const { req, res } = mockReqRes({
      verifierName: 'Revocation Test Terminal',
      purpose: 'Age check (18+)',
      minAge: 18,
    });
    await createVerificationChallenge(req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    challenge = res.getData();
    assert.strictEqual(challenge.status, 'PENDING');
    assert(challenge.nonce);
  });

  // Steps 7, 8 & 9: Attempt real Groth16 verification using the revoked credential & verify understandable rejection
  await test('7-9. Verifier rejects real Groth16 proof from revoked credential with clear reason & date', async () => {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        privateAge: issuedPrivate.age.toString(),
        privateSecret: issuedPrivate.secret.toString(),
        publicCommitment: issuedCred.commitment.toString(),
        minAge: '18',
        nonce: challenge.nonce.toString(),
      },
      wasmPath,
      zkeyPath
    );

    const { req, res } = mockReqRes({
      requestId: challenge.requestId,
      proof,
      publicSignals,
      credentialPayload: {
        credentialId: issuedCred.credentialId,
        issuerId: issuedCred.issuerId,
        commitment: issuedCred.commitment,
        issuedAt: issuedCred.issuedAt,
        expiresAt: issuedCred.expiresAt,
      },
      issuerSignature: issuedCred.issuerSignature,
    });
    await verifyProof(req, res);

    assert.strictEqual(res.getStatusCode(), 400);
    const body = res.getData();
    assert.strictEqual(body.verified, false);
    assert(
      body.error.toLowerCase().includes('revoked'),
      `Expected understandable revocation error, got: ${body.error}`
    );
    assert(
      body.error.includes(revocationReason),
      `Expected revocation reason in error message, got: ${body.error}`
    );
  });

  // Step 10: Ensure NO successful (VALID) verification audit event is recorded for the revoked credential
  await test('10. Confirm audit logs record REJECTED (with issuer ID) and ZERO VALID events for the revoked credential', async () => {
    const logCall = mockReqRes({}, {}, { limit: 50 });
    await getAuditLogs(logCall.req, logCall.res);
    assert.strictEqual(logCall.res.getStatusCode(), 200);
    const logs = logCall.res.getData().logs;

    const validEvents = logs.filter(
      (l) => l.request_id === challenge.requestId && l.result === 'VALID'
    );
    assert.strictEqual(validEvents.length, 0, 'Must NOT record a VALID audit event for a revoked credential');

    const rejectedEvents = logs.filter(
      (l) => l.request_id === challenge.requestId && l.result === 'REJECTED'
    );
    assert.strictEqual(rejectedEvents.length, 1, 'Expected one REJECTED audit record');
    assert.strictEqual(rejectedEvents[0].issuer_id, issuedCred.issuerId);
    assert(rejectedEvents[0].rejection_reason.toLowerCase().includes('revoked'));
    assert(rejectedEvents[0].rejection_reason.includes(revocationReason));

    // Confirm no private data leaked into audit logs
    const serialized = JSON.stringify(logs);
    assert(!serialized.includes('2002-06-15'), 'DOB must never appear in audit logs');
    assert(!serialized.includes(issuedPrivate.secret), 'Secret salt must never appear in audit logs');
  });

  console.log('\n================================================================');
  console.log(`REVOCATION INTEGRATION TEST SUMMARY: ${passed} of ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal revocation test error:', err);
  process.exit(1);
});
