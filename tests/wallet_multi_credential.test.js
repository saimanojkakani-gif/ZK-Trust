import assert from 'assert';
import {
  LOCAL_STORAGE_KEY,
  loadWalletState,
  saveWalletState,
  addCredentialEntry,
  removeCredentialEntry,
  applyStatusUpdates,
  getEffectiveCredentialStatus,
} from '../frontend/src/utils/walletStore.js';
import { initDatabase } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import {
  issueCredential,
  issueStudentCredential,
  issueKycCredential,
} from '../backend/src/controllers/issuerController.js';
import {
  revokeCredential,
  batchCheckStatus,
} from '../backend/src/controllers/revocationController.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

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

async function runTests() {
  console.log('\n================================================================');
  console.log('   MULTI-CREDENTIAL WALLET (R1) AUTOMATED TEST SUITE            ');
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

  // Issue 3 real credentials from backend controllers
  const ageRes = mockReqRes({ age: 21, dateOfBirth: '2005-05-14', fullName: 'Alex Vance' });
  await issueCredential(ageRes.req, ageRes.res);
  assert.strictEqual(ageRes.res.getStatusCode(), 201);
  const ageIssued = ageRes.res.getData();

  // Capture console.log during student issuance to verify raw studentId is NOT logged
  const loggedLines = [];
  const originalLog = console.log;
  console.log = (...args) => {
    loggedLines.push(args.join(' '));
  };
  let studentIssued;
  try {
    const stuRes = mockReqRes({
      studentId: 'PRIVATE-STU-774411',
      fullName: 'Alex Vance',
      collegeName: 'Massachusetts Institute of Technology',
      department: 'Computer Science',
      course: 'B.S. CS',
      graduationYear: 2027,
      issuerId: 'did:zktrust:issuer:mit-edu',
    });
    await issueStudentCredential(stuRes.req, stuRes.res);
    assert.strictEqual(stuRes.res.getStatusCode(), 201);
    studentIssued = stuRes.res.getData();
  } finally {
    console.log = originalLog;
  }

  const kycRes = mockReqRes({
    fullName: 'Alex Vance',
    kycTier: 2,
    jurisdiction: 'US',
    idType: 'PASSPORT',
    issuerId: 'did:zktrust:issuer:trust-kyc',
  });
  await issueKycCredential(kycRes.req, kycRes.res);
  assert.strictEqual(kycRes.res.getStatusCode(), 201);
  const kycIssued = kycRes.res.getData();

  await test('Empty wallet initializes cleanly with zero credentials and no error', async () => {
    const initial = loadWalletState(storage);
    assert.strictEqual(initial.credentials.length, 0);
    assert.strictEqual(initial.activeCredentialId, null);
    assert.strictEqual(initial.error, null);
  });

  await test('Backend issuance responses include required metadata and never leak privateData inside credential', async () => {
    for (const issued of [ageIssued, studentIssued, kycIssued]) {
      assert(issued.credential.credentialType);
      assert(issued.credential.issuerId);
      assert(issued.credential.issuedAt);
      assert(issued.credential.expiresAt);
      assert.strictEqual(issued.credential.status, 'ACTIVE');
      assert.strictEqual(issued.credential.secret, undefined);
      assert.strictEqual(issued.credential.dateOfBirth, undefined);
    }
    const leaked = loggedLines.some((l) => l.includes('PRIVATE-STU-774411'));
    assert.strictEqual(leaked, false, 'Plaintext studentId must NOT be logged on server console');
  });

  let wallet = loadWalletState(storage);

  await test('Stores three different credentials simultaneously without overwriting previous entries', async () => {
    // 1. Add Age
    const step1 = addCredentialEntry(wallet, ageIssued.credential, ageIssued.privateData);
    assert.strictEqual(step1.added, true);
    assert.strictEqual(step1.credentials.length, 1);

    // 2. Add Student (must preserve Age)
    const step2 = addCredentialEntry(step1, studentIssued.credential, studentIssued.privateData);
    assert.strictEqual(step2.added, true);
    assert.strictEqual(step2.credentials.length, 2);
    assert(step2.credentials.some((c) => c.credential.credentialId === ageIssued.credential.credentialId));

    // 3. Add KYC (must preserve Age + Student)
    const step3 = addCredentialEntry(step2, kycIssued.credential, kycIssued.privateData);
    assert.strictEqual(step3.added, true);
    assert.strictEqual(step3.credentials.length, 3);
    assert(step3.credentials.some((c) => c.credential.credentialId === ageIssued.credential.credentialId));
    assert(step3.credentials.some((c) => c.credential.credentialId === studentIssued.credential.credentialId));
    assert(step3.credentials.some((c) => c.credential.credentialId === kycIssued.credential.credentialId));
    assert.strictEqual(step3.activeCredentialId, kycIssued.credential.credentialId);

    const saved = saveWalletState(storage, step3.credentials, step3.activeCredentialId);
    assert.strictEqual(saved.ok, true);
    wallet = step3;
  });

  await test('Persists all three credentials and exact proof-generation format after page refresh', async () => {
    // Simulate full reload by reading fresh from storage
    const raw = storage.getItem(LOCAL_STORAGE_KEY);
    assert(raw, 'zktrust_wallet_data_v2 key must exist in localStorage');
    const parsedRaw = JSON.parse(raw);
    assert(Array.isArray(parsedRaw.credentials) && parsedRaw.credentials.length === 3);
    assert.strictEqual(parsedRaw.activeCredentialId, kycIssued.credential.credentialId);

    const reloaded = loadWalletState(storage);
    assert.strictEqual(reloaded.error, null);
    assert.strictEqual(reloaded.credentials.length, 3);
    assert.strictEqual(reloaded.activeCredentialId, kycIssued.credential.credentialId);

    const ageItem = reloaded.credentials.find((c) => c.credential.credentialType === 'AGE');
    assert(ageItem && ageItem.privateData.age === 21 && ageItem.privateData.secret);
  });

  await test('Prevents duplicate credential IDs on add and deduplicates on reload', async () => {
    const dup = addCredentialEntry(wallet, ageIssued.credential, ageIssued.privateData);
    assert.strictEqual(dup.added, false);
    assert.strictEqual(dup.duplicate, true);
    assert.strictEqual(dup.credentials.length, 3);

    // Reject missing credentialId
    const invalid = addCredentialEntry(wallet, {}, {});
    assert.strictEqual(invalid.added, false);
    assert(invalid.error && invalid.error.includes('credentialId'));

    // Simulate pre-existing duplicates in localStorage
    const dupStorage = createMemoryStorage();
    dupStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify({
        credentials: [
          { credential: ageIssued.credential, privateData: ageIssued.privateData },
          { credential: ageIssued.credential, privateData: ageIssued.privateData },
          { credential: studentIssued.credential, privateData: studentIssued.privateData },
        ],
        activeCredentialId: ageIssued.credential.credentialId,
      })
    );
    const deduped = loadWalletState(dupStorage);
    assert.strictEqual(deduped.credentials.length, 2);
  });

  await test('Synchronizes revocation status across all wallet credentials without losing privateData', async () => {
    // Revoke student credential on backend
    const rev = mockReqRes({
      credentialId: studentIssued.credential.credentialId,
      issuerId: studentIssued.credential.issuerId,
      reason: 'Graduated / Test revocation',
    });
    await revokeCredential(rev.req, rev.res);
    assert.strictEqual(rev.res.getStatusCode(), 200);

    // Batch status check from wallet
    const ids = wallet.credentials.map((c) => c.credential.credentialId);
    const batch = mockReqRes({ credentialIds: ids });
    await batchCheckStatus(batch.req, batch.res);
    assert.strictEqual(batch.res.getStatusCode(), 200);

    const synced = applyStatusUpdates(wallet, batch.res.getData().statuses);
    assert.strictEqual(synced.changed, true);

    const stuAfter = synced.credentials.find((c) => c.credential.credentialId === studentIssued.credential.credentialId);
    const ageAfter = synced.credentials.find((c) => c.credential.credentialId === ageIssued.credential.credentialId);
    const kycAfter = synced.credentials.find((c) => c.credential.credentialId === kycIssued.credential.credentialId);

    assert.strictEqual(stuAfter.credential.status, 'REVOKED');
    assert.strictEqual(stuAfter.credential.revocationDetails.reason, 'Graduated / Test revocation');
    assert.strictEqual(ageAfter.credential.status, 'ACTIVE');
    assert.strictEqual(kycAfter.credential.status, 'ACTIVE');
    assert.strictEqual(ageAfter.privateData.age, 21);

    // Effective status helper check for expiry
    const expiredCred = { ...ageAfter.credential, expiresAt: new Date(Date.now() - 1000).toISOString() };
    assert.strictEqual(getEffectiveCredentialStatus(expiredCred), 'EXPIRED');
    assert.strictEqual(getEffectiveCredentialStatus(stuAfter.credential), 'REVOKED');
    assert.strictEqual(getEffectiveCredentialStatus(ageAfter.credential), 'ACTIVE');

    wallet = synced;
  });

  await test('Removes individual credentials cleanly and updates activeCredentialId', async () => {
    // Active is KYC -> remove KYC -> should select next credential
    const afterRemoveKyc = removeCredentialEntry(wallet, kycIssued.credential.credentialId);
    assert.strictEqual(afterRemoveKyc.credentials.length, 2);
    assert.notStrictEqual(afterRemoveKyc.activeCredentialId, kycIssued.credential.credentialId);
    assert(afterRemoveKyc.activeCredentialId);

    // Remove remaining two -> empty state
    const afterRemoveStu = removeCredentialEntry(afterRemoveKyc, studentIssued.credential.credentialId);
    assert.strictEqual(afterRemoveStu.credentials.length, 1);
    const afterRemoveAll = removeCredentialEntry(afterRemoveStu, ageIssued.credential.credentialId);
    assert.strictEqual(afterRemoveAll.credentials.length, 0);
    assert.strictEqual(afterRemoveAll.activeCredentialId, null);
  });

  await test('Handles corrupted localStorage and storage write failures gracefully with useful errors', async () => {
    const badStorage = createMemoryStorage();
    badStorage.setItem(LOCAL_STORAGE_KEY, '{not-valid-json');
    const badLoad = loadWalletState(badStorage);
    assert.strictEqual(badLoad.credentials.length, 0);
    assert(badLoad.error && badLoad.error.includes('Could not restore saved wallet data'));

    const failingStorage = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const saveRes = saveWalletState(failingStorage, wallet.credentials, wallet.activeCredentialId);
    assert.strictEqual(saveRes.ok, false);
    assert(saveRes.error && saveRes.error.includes('QuotaExceededError'));
  });

  console.log('\n================================================================');
  console.log(`MULTI-CREDENTIAL WALLET TEST SUMMARY: ${passed} of ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal wallet test error:', err);
  process.exit(1);
});
