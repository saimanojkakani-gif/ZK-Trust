import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { initDatabase } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers, verifyAuthToken } from '../backend/src/services/authService.js';
import { config } from '../backend/src/config/index.js';
import { requireAuth, requireRole, optionalRbac } from '../backend/src/middleware/auth.js';
import { validateLoginInput, validateRegisterInput } from '../backend/src/middleware/validateInput.js';
import { resetRateLimiters } from '../backend/src/middleware/rateLimit.js';
import {
  registerUser,
  loginUser,
  getCurrentUser,
  getAdminUsers,
  getAdminAuditLogs,
  updateUserStatus,
  updateUserRole,
  getAdminOverview,
  getAdminVerifiers,
  getSystemHealth,
} from '../backend/src/controllers/authController.js';
import { issueCredential } from '../backend/src/controllers/issuerController.js';
import { revokeCredential } from '../backend/src/controllers/revocationController.js';
import { createQrSession, getConsentRecords } from '../backend/src/controllers/qrController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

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

function assertCleanResponse(obj, label) {
  const raw = JSON.stringify(obj || {});
  for (const forbidden of ['password_hash', 'passwordHash', 'scrypt$16384$', 'BEGIN PRIVATE KEY', 'privateKey']) {
    assert.strictEqual(raw.includes(forbidden), false, `${label} leaked sensitive string: ${forbidden}`);
  }
}

async function run() {
  console.log('\n=== ZK-Trust Four Role-Based Portals Test Suite ===\n');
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

  const tokens = {};
  const accounts = [
    { role: 'ISSUER', email: 'issuer@zktrust.local', password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!' },
    { role: 'HOLDER', email: 'holder@zktrust.local', password: process.env.DEMO_HOLDER_PASSWORD || 'Holder@ZK2026!' },
    { role: 'VERIFIER', email: 'verifier@zktrust.local', password: process.env.DEMO_VERIFIER_PASSWORD || 'Verifier@ZK2026!' },
    { role: 'ADMIN', email: 'admin@zktrust.local', password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!' },
  ];
  const users = {};

  await test('1. All 4 roles authenticate via /api/auth/login and verify via /api/auth/me', async () => {
    for (const acc of accounts) {
      const { req, res } = mockReqRes({ body: { email: acc.email, password: acc.password }, method: 'POST', originalUrl: '/api/auth/login' });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().user.role, acc.role);
      assertCleanResponse(res.getData(), `${acc.role} login`);
      assert.strictEqual(verifyAuthToken(res.getData().token).valid, true);
      tokens[acc.role] = res.getData().token;
      users[acc.role] = res.getData().user;

      const me = mockReqRes({ headers: { authorization: `Bearer ${tokens[acc.role]}` }, originalUrl: '/api/auth/me' });
      await runChain([requireAuth, getCurrentUser], me.req, me.res);
      assert.strictEqual(me.res.getStatusCode(), 200);
      assert.strictEqual(me.res.getData().user.role, acc.role);
    }
  });

  await test('2. Self-registration blocks ADMIN role creation with HTTP 403', async () => {
    const { req, res } = mockReqRes({
      body: { username: 'bad_admin', email: 'badadmin@example.org', password: 'StrongPassword#1', role: 'ADMIN' },
      method: 'POST',
      originalUrl: '/api/auth/register',
    });
    await runChain([validateRegisterInput, registerUser], req, res);
    assert.strictEqual(res.getStatusCode(), 403);
    assert.strictEqual(res.getData().code, 'FORBIDDEN_ROLE');
  });

  let tempHolderId;
  await test('3. Registering a HOLDER succeeds and creates non-privileged account', async () => {
    const { req, res } = mockReqRes({
      body: { username: 'portal_holder', email: 'portal_holder@example.org', password: 'StrongPassword#1', role: 'HOLDER' },
      method: 'POST',
      originalUrl: '/api/auth/register',
    });
    await runChain([validateRegisterInput, registerUser], req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    assert.strictEqual(res.getData().user.role, 'HOLDER');
    tempHolderId = res.getData().user.id;
  });

  let issuedCredId;
  await test('4. ISSUER can issue & revoke credential; HOLDER/VERIFIER blocked with HTTP 403', async () => {
    // HOLDER blocked from issuing
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'POST',
        originalUrl: '/api/issuer/issue-credential',
        body: { fullName: 'Test', age: 21, dateOfBirth: '2005-01-01', issuerId: 'did:zktrust:issuer:gov-demo-1' },
      });
      await runChain([optionalRbac('ISSUER', 'ADMIN'), issueCredential], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // ISSUER allowed to issue
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        method: 'POST',
        originalUrl: '/api/issuer/issue-credential',
        body: { fullName: 'Synthetic Holder', age: 22, dateOfBirth: '2004-03-10', issuerId: 'did:zktrust:issuer:gov-demo-1' },
      });
      await runChain([optionalRbac('ISSUER', 'ADMIN'), issueCredential], req, res);
      assert.strictEqual(res.getStatusCode(), 201);
      issuedCredId = res.getData().credential.credentialId;
    }
    // VERIFIER blocked from revoking
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.VERIFIER}` },
        method: 'POST',
        originalUrl: '/api/credentials/revoke',
        body: { credentialId: issuedCredId, issuerId: 'did:zktrust:issuer:gov-demo-1', reason: 'Unauthorized attempt' },
      });
      await runChain([optionalRbac('ISSUER', 'ADMIN'), revokeCredential], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // ISSUER allowed to revoke
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        method: 'POST',
        originalUrl: '/api/credentials/revoke',
        body: { credentialId: issuedCredId, issuerId: 'did:zktrust:issuer:gov-demo-1', reason: 'Authorized test revocation' },
      });
      await runChain([optionalRbac('ISSUER', 'ADMIN'), revokeCredential], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
    }
  });

  await test('5. QR session creation restricted to VERIFIER/ADMIN; consent records restricted to HOLDER/ADMIN', async () => {
    // HOLDER blocked from creating verifier QR session
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'POST',
        originalUrl: '/api/qr/qr-session',
        body: { verifierId: 'v1', verifierName: 'Demo', credentialType: 'AGE', requiredClaims: { minAge: 18 } },
      });
      await runChain([optionalRbac('VERIFIER', 'ADMIN'), createQrSession], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // VERIFIER allowed
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.VERIFIER}` },
        method: 'POST',
        originalUrl: '/api/qr/qr-session',
        body: { verifierId: 'v1', verifierName: 'Demo Verifier', credentialType: 'AGE', requiredClaims: { minAge: 18 } },
      });
      await runChain([optionalRbac('VERIFIER', 'ADMIN'), createQrSession], req, res);
      assert.strictEqual(res.getStatusCode(), 201);
    }
    // ISSUER blocked from reading consent records
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        originalUrl: '/api/qr/consent-records',
      });
      await runChain([optionalRbac('HOLDER', 'ADMIN'), getConsentRecords], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // HOLDER allowed
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        originalUrl: '/api/qr/consent-records',
      });
      await runChain([optionalRbac('HOLDER', 'ADMIN'), getConsentRecords], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
    }
  });

  await test('6. ADMIN overview, verifiers, and system health return live DB stats & block non-ADMINs (403/401)', async () => {
    const endpoints = [
      { url: '/api/admin/overview', fn: getAdminOverview },
      { url: '/api/admin/verifiers', fn: getAdminVerifiers },
      { url: '/api/admin/system-health', fn: getSystemHealth },
      { url: '/api/admin/users', fn: getAdminUsers },
      { url: '/api/admin/audit-logs', fn: getAdminAuditLogs },
    ];

    for (const ep of endpoints) {
      // Unauthenticated -> 401
      const unauth = mockReqRes({ originalUrl: ep.url });
      await runChain([requireAuth, requireRole('ADMIN'), ep.fn], unauth.req, unauth.res);
      assert.strictEqual(unauth.res.getStatusCode(), 401, `${ep.url} must return 401 unauthenticated`);

      // Non-admin -> 403
      for (const role of ['ISSUER', 'HOLDER', 'VERIFIER']) {
        const denied = mockReqRes({ headers: { authorization: `Bearer ${tokens[role]}` }, originalUrl: ep.url });
        await runChain([requireAuth, requireRole('ADMIN'), ep.fn], denied.req, denied.res);
        assert.strictEqual(denied.res.getStatusCode(), 403, `${ep.url} must return 403 for ${role}`);
      }

      // ADMIN -> 200 & zero secrets
      const ok = mockReqRes({ headers: { authorization: `Bearer ${tokens.ADMIN}` }, originalUrl: ep.url });
      await runChain([requireAuth, requireRole('ADMIN'), ep.fn], ok.req, ok.res);
      assert.strictEqual(ok.res.getStatusCode(), 200, `${ep.url} must return 200 for ADMIN`);
      assertCleanResponse(ok.res.getData(), ep.url);
    }
  });

  await test('7. ADMIN can deactivate/reactivate accounts; deactivated user login returns HTTP 403', async () => {
    // Non-admin blocked
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        params: { id: String(tempHolderId) },
        body: { isActive: false },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserStatus], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // Admin self-deactivation blocked
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        params: { id: String(users.ADMIN.id) },
        body: { isActive: false },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserStatus], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().code, 'SELF_DEACTIVATE_BLOCKED');
    }
    // Deactivate tempHolder
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        params: { id: String(tempHolderId) },
        body: { isActive: false },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserStatus], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().user.isActive, false);
    }
    // Login fails with 403 ACCOUNT_DISABLED
    {
      const { req, res } = mockReqRes({
        body: { email: 'portal_holder@example.org', password: 'StrongPassword#1' },
      });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
      assert.strictEqual(res.getData().code, 'ACCOUNT_DISABLED');
    }
    // Reactivate tempHolder
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        params: { id: String(tempHolderId) },
        body: { isActive: true },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserStatus], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().user.isActive, true);
    }
  });

  await test('8. ADMIN role management updates role, logs USER_ROLE_CHANGED, and protects last active ADMIN', async () => {
    // Protect last active ADMIN
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        params: { id: String(users.ADMIN.id) },
        body: { role: 'HOLDER' },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserRole], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().code, 'LAST_ADMIN_PROTECTED');
    }
    // Promote tempHolder -> VERIFIER and verify audit log
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        params: { id: String(tempHolderId) },
        body: { role: 'VERIFIER' },
      });
      await runChain([requireAuth, requireRole('ADMIN'), updateUserRole], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().user.role, 'VERIFIER');
    }
    const logs = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      query: { action: 'USER_ROLE_CHANGED' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getAdminAuditLogs], logs.req, logs.res);
    assert.strictEqual(logs.res.getStatusCode(), 200);
    assert.ok(logs.res.getData().logs.length >= 1, 'USER_ROLE_CHANGED must be audited');
  });

  await test('9. Strict ENFORCE_RBAC=true blocks unauthenticated calls to business endpoints (HTTP 401)', async () => {
    const prevCfg = config.auth.enforceRbac;
    const prevEnv = process.env.ENFORCE_RBAC;
    try {
      config.auth.enforceRbac = true;
      process.env.ENFORCE_RBAC = 'true';
      const { req, res } = mockReqRes({ method: 'POST', originalUrl: '/api/issuer/issue-credential' });
      const ok = await runChain([optionalRbac('ISSUER', 'ADMIN'), issueCredential], req, res);
      assert.strictEqual(ok, false);
      assert.strictEqual(res.getStatusCode(), 401);
    } finally {
      config.auth.enforceRbac = prevCfg;
      if (prevEnv === undefined) delete process.env.ENFORCE_RBAC;
      else process.env.ENFORCE_RBAC = prevEnv;
    }
  });

  await test('10. Frontend role redirect map and portal route files exist and wire protection', async () => {
    const authCtx = fs.readFileSync(path.join(rootDir, 'frontend/src/context/AuthContext.jsx'), 'utf8');
    assert.ok(authCtx.includes("ISSUER: '/issuer/dashboard'"));
    assert.ok(authCtx.includes("HOLDER: '/holder/dashboard'"));
    assert.ok(authCtx.includes("VERIFIER: '/verifier/dashboard'"));
    assert.ok(authCtx.includes("ADMIN: '/admin/dashboard'"));

    const appJsx = fs.readFileSync(path.join(rootDir, 'frontend/src/App.jsx'), 'utf8');
    assert.ok(appJsx.includes('path="/issuer"'));
    assert.ok(appJsx.includes('path="/holder"'));
    assert.ok(appJsx.includes('path="/verifier"'));
    assert.ok(appJsx.includes('path="/admin"'));
    assert.ok(appJsx.includes('RoleProtectedRoute'));
  });

  console.log(`\n✅ All ${passed}/${passed} Four Role-Based Portals tests passed!\n`);
  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ Four Role-Based Portals test suite failed:', err);
  process.exit(1);
});
