import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { config } from '../backend/src/config/index.js';
import {
  initDefaultUsers,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  sanitizeDetails,
} from '../backend/src/services/authService.js';
import {
  requireAuth,
  requireRole,
  optionalRbac,
} from '../backend/src/middleware/auth.js';
import {
  validateLoginInput,
  validateRegisterInput,
} from '../backend/src/middleware/validateInput.js';
import {
  createRateLimiter,
  resetRateLimiters,
} from '../backend/src/middleware/rateLimit.js';
import {
  registerUser,
  loginUser,
  logoutUser,
  getCurrentUser,
  getAdminAuditLogs,
  getAdminUsers,
  getRoleGateResponse,
} from '../backend/src/controllers/authController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function mockReqRes({
  body = {},
  params = {},
  query: queryParams = {},
  headers = {},
  method = 'POST',
  originalUrl = '/api/test',
  ip = '127.0.0.1',
} = {}) {
  const req = {
    body,
    params,
    query: queryParams,
    headers,
    method,
    originalUrl,
    path: originalUrl,
    ip,
    socket: { remoteAddress: ip },
  };
  let statusCode = 200;
  let responseData = null;
  const resHeaders = {};

  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    set(name, value) {
      resHeaders[String(name).toLowerCase()] = String(value);
      return res;
    },
    json(data) {
      responseData = data;
      return res;
    },
    getStatusCode: () => statusCode,
    getData: () => responseData,
    getHeader: (name) => resHeaders[String(name).toLowerCase()],
  };

  return { req, res };
}

/**
 * Runs an Express-style middleware chain sequentially on mock req/res.
 */
async function runChain(handlers, req, res) {
  let idx = 0;
  let calledNext = true;

  while (idx < handlers.length && calledNext) {
    calledNext = false;
    const handler = handlers[idx++];
    let nextErr = null;
    await new Promise((resolve, reject) => {
      try {
        const ret = handler(req, res, (err) => {
          calledNext = true;
          nextErr = err || null;
          resolve();
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(() => resolve(), reject);
        } else if (!calledNext) {
          resolve();
        }
      } catch (err) {
        reject(err);
      }
    });
    if (nextErr) throw nextErr;
  }

  return { completed: calledNext };
}

function assertNoSensitiveFields(payload, label) {
  const raw = JSON.stringify(payload || {});
  const forbiddenSubstrings = [
    'password_hash',
    'passwordHash',
    '"password"',
    'scrypt$16384$',
    'Issuer@ZK2026!',
    'Holder@ZK2026!',
    'Verifier@ZK2026!',
    'Admin@ZK2026!',
    'BEGIN PRIVATE KEY',
    'BEGIN EC PRIVATE KEY',
    'privateKey',
  ];
  for (const term of forbiddenSubstrings) {
    assert.strictEqual(
      raw.includes(term),
      false,
      `${label} must not expose sensitive value/field: ${term}`
    );
  }
}

async function flushAsyncLogs() {
  await new Promise((r) => setTimeout(r, 80));
}

async function runTests() {
  console.log('\n=== ZK-Trust R4 RBAC & Credential Protection Tests ===\n');

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  // Initialize DB, Issuer Keys, and R4 Default Users
  await initDatabase();
  await initIssuerKeys();
  await initDefaultUsers();
  resetRateLimiters();

  const tokens = {};
  const users = {};

  // --- Tests 1–4: Login for all 4 roles ---
  const accounts = [
    { key: 'ISSUER', email: 'issuer@zktrust.local', password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!' },
    { key: 'HOLDER', email: 'holder@zktrust.local', password: process.env.DEMO_HOLDER_PASSWORD || 'Holder@ZK2026!' },
    { key: 'VERIFIER', email: 'verifier@zktrust.local', password: process.env.DEMO_VERIFIER_PASSWORD || 'Verifier@ZK2026!' },
    { key: 'ADMIN', email: 'admin@zktrust.local', password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!' },
  ];

  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    await test(`${i + 1}. ${acc.key} login succeeds and issues valid JWT`, async () => {
      const { req, res } = mockReqRes({
        body: { email: acc.email, password: acc.password },
        method: 'POST',
        originalUrl: '/api/auth/login',
      });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 200, `${acc.key} login should return 200`);
      const data = res.getData();
      assert.ok(data.token && typeof data.token === 'string', 'JWT token must be returned');
      assert.strictEqual(data.user.role, acc.key, `Role must be ${acc.key}`);
      assert.strictEqual(data.user.email, acc.email);
      assertNoSensitiveFields(data, `${acc.key} login response`);

      const verified = verifyAuthToken(data.token);
      assert.strictEqual(verified.valid, true, 'Returned JWT must verify cleanly');
      assert.strictEqual(verified.user.role, acc.key);

      tokens[acc.key] = data.token;
      users[acc.key] = data.user;
    });
  }

  // --- Test 5: Incorrect role returns HTTP 403 ---
  await test('5. Incorrect role returns HTTP 403 on strict RBAC gates and optionalRbac', async () => {
    // HOLDER -> ISSUER panel
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'GET',
        originalUrl: '/api/auth/rbac/issuer-panel',
      });
      await runChain([requireAuth, requireRole('ISSUER', 'ADMIN'), getRoleGateResponse('ISSUER')], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
      assert.strictEqual(res.getData().code, 'FORBIDDEN');
    }
    // ISSUER -> VERIFIER desk
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        method: 'GET',
        originalUrl: '/api/auth/rbac/verifier-desk',
      });
      await runChain([requireAuth, requireRole('VERIFIER', 'ADMIN'), getRoleGateResponse('VERIFIER')], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // VERIFIER -> ADMIN console
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.VERIFIER}` },
        method: 'GET',
        originalUrl: '/api/auth/rbac/admin-console',
      });
      await runChain([requireAuth, requireRole('ADMIN'), getRoleGateResponse('ADMIN')], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // HOLDER with Bearer token -> optionalRbac('ISSUER', 'ADMIN') must return 403
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'POST',
        originalUrl: '/api/issuer/issue-credential',
      });
      const result = await runChain([optionalRbac('ISSUER', 'ADMIN')], req, res);
      assert.strictEqual(result.completed, false);
      assert.strictEqual(res.getStatusCode(), 403);
    }
    // Positive check: ISSUER -> ISSUER panel returns 200
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ISSUER}` },
        method: 'GET',
        originalUrl: '/api/auth/rbac/issuer-panel',
      });
      await runChain([requireAuth, requireRole('ISSUER', 'ADMIN'), getRoleGateResponse('ISSUER')], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().authorized, true);
    }
  });

  // --- Test 6: Unauthenticated request returns HTTP 401 ---
  await test('6. Unauthenticated and invalid/tampered token requests return HTTP 401', async () => {
    // Missing Bearer header
    {
      const { req, res } = mockReqRes({
        method: 'GET',
        originalUrl: '/api/admin/audit-logs',
      });
      await runChain([requireAuth, requireRole('ADMIN'), getAdminAuditLogs], req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().code, 'UNAUTHENTICATED');
    }
    // Tampered JWT signature
    {
      const parts = tokens.ADMIN.split('.');
      const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tampered}` },
        method: 'GET',
        originalUrl: '/api/auth/me',
      });
      await runChain([requireAuth, getCurrentUser], req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().code, 'INVALID_TOKEN');
    }
    // Malformed token
    {
      const { req, res } = mockReqRes({
        headers: { authorization: 'Bearer not-a-jwt' },
        method: 'GET',
        originalUrl: '/api/auth/me',
      });
      await runChain([requireAuth, getCurrentUser], req, res);
      assert.strictEqual(res.getStatusCode(), 401);
    }
  });

  // --- Test 7: Invalid inputs rejected with 400 (and self-register ADMIN rejected with 403) ---
  await test('7. Invalid login/register inputs are rejected and ADMIN self-registration is blocked', async () => {
    // Empty login body
    {
      const { req, res } = mockReqRes({ body: {} });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().code, 'INVALID_INPUT');
    }
    // Missing password on login
    {
      const { req, res } = mockReqRes({ body: { email: 'holder@zktrust.local', password: '' } });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
    }
    // Wrong password returns 401
    {
      const { req, res } = mockReqRes({ body: { email: 'holder@zktrust.local', password: 'WrongPassword123!' } });
      await runChain([validateLoginInput, loginUser], req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().code, 'INVALID_CREDENTIALS');
    }
    // Short password on register
    {
      const { req, res } = mockReqRes({
        body: { username: 'new_user', email: 'newuser@example.org', password: '123', role: 'HOLDER' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
    }
    // Bad email on register
    {
      const { req, res } = mockReqRes({
        body: { username: 'new_user', email: 'not-an-email', password: 'ValidPassword123!', role: 'HOLDER' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
    }
    // Invalid username on register
    {
      const { req, res } = mockReqRes({
        body: { username: 'a', email: 'newuser@example.org', password: 'ValidPassword123!', role: 'HOLDER' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 400);
    }
    // Self-registration as ADMIN -> 403 FORBIDDEN_ROLE
    {
      const { req, res } = mockReqRes({
        body: { username: 'evil_admin', email: 'evil@example.org', password: 'ValidPassword123!', role: 'ADMIN' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 403);
      assert.strictEqual(res.getData().code, 'FORBIDDEN_ROLE');
    }
    // Valid HOLDER registration -> 201
    {
      const { req, res } = mockReqRes({
        body: { username: 'r4_test_holder', email: 'r4holder@example.org', password: 'StrongHolderPass#2026', role: 'HOLDER' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 201);
      assert.strictEqual(res.getData().user.role, 'HOLDER');
      assertNoSensitiveFields(res.getData(), 'register response');
    }
    // Duplicate email registration -> 409
    {
      const { req, res } = mockReqRes({
        body: { username: 'r4_test_holder_2', email: 'r4holder@example.org', password: 'StrongHolderPass#2026', role: 'HOLDER' },
      });
      await runChain([validateRegisterInput, registerUser], req, res);
      assert.strictEqual(res.getStatusCode(), 409);
      assert.strictEqual(res.getData().code, 'USER_EXISTS');
    }
  });

  // --- Test 8: Rate limiter returns HTTP 429 ---
  await test('8. Rate limiter returns HTTP 429 with Retry-After header when threshold exceeded', async () => {
    const testLimiter = createRateLimiter({
      windowMs: 60 * 1000,
      max: 3,
      message: 'Too many authentication attempts.',
    });

    for (let i = 0; i < 3; i++) {
      const { req, res } = mockReqRes({ ip: '10.0.0.42' });
      const { completed } = await runChain([testLimiter], req, res);
      assert.strictEqual(completed, true, `Request ${i + 1} should pass rate limiter`);
    }

    const { req, res } = mockReqRes({ ip: '10.0.0.42' });
    const { completed } = await runChain([testLimiter], req, res);
    assert.strictEqual(completed, false, '4th request must be blocked');
    assert.strictEqual(res.getStatusCode(), 429);
    assert.strictEqual(res.getData().code, 'RATE_LIMITED');
    assert.ok(Number(res.getHeader('Retry-After')) >= 1, 'Retry-After header must be set');
  });

  // --- Test 9: Passwords securely hashed with scrypt ---
  await test('9. Passwords are stored as salted scrypt hashes and never plaintext', async () => {
    const rows = await query('SELECT email, password_hash, role FROM users');
    assert.ok(rows.rows.length >= 4, 'At least 4 seeded users should exist');

    for (const row of rows.rows) {
      assert.ok(
        row.password_hash.startsWith('scrypt$16384$8$1$'),
        `Hash for ${row.email} must use scrypt$16384$8$1$ format`
      );
      assert.strictEqual(row.password_hash.split('$').length, 6);
    }

    const h1 = hashPassword('SamePassword!1');
    const h2 = hashPassword('SamePassword!1');
    assert.notStrictEqual(h1, h2, 'Random per-user salt must produce unique hashes');
    assert.strictEqual(verifyPassword('SamePassword!1', h1), true);
    assert.strictEqual(verifyPassword('DifferentPass!2', h1), false);
    assert.strictEqual(verifyPassword('SamePassword!1', 'scrypt$bad$hash'), false);
  });

  // --- Test 10: No sensitive info exposed in APIs, audit sanitization, or git ---
  await test('10. Sensitive data is excluded from /me, /admin/users, sanitizeDetails, and .env is gitignored', async () => {
    // /api/auth/me
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'GET',
        originalUrl: '/api/auth/me',
      });
      await runChain([requireAuth, getCurrentUser], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assertNoSensitiveFields(res.getData(), 'GET /api/auth/me');
    }
    // /api/admin/users
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.ADMIN}` },
        method: 'GET',
        originalUrl: '/api/admin/users',
      });
      await runChain([requireAuth, requireRole('ADMIN'), getAdminUsers], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.ok(res.getData().users.length >= 4);
      assertNoSensitiveFields(res.getData(), 'GET /api/admin/users');
    }
    // sanitizeDetails strips secrets and PEM keys
    const sanitizedObj = sanitizeDetails({
      action: 'test',
      password: 'SuperSecretPassword!',
      token: 'eyJhbGciOiJIUzI1NiJ9.secret.sig',
      privateKey: 'raw-key-bytes',
      secret: 'top-secret',
      dob: '2000-01-01',
      otp: '123456',
    });
    assert.ok(!sanitizedObj.includes('SuperSecretPassword!'));
    assert.ok(!sanitizedObj.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!sanitizedObj.includes('raw-key-bytes'));
    assert.ok(!sanitizedObj.includes('top-secret'));
    assert.ok(!sanitizedObj.includes('2000-01-01'));
    assert.ok(!sanitizedObj.includes('123456'));
    assert.ok(sanitizedObj.includes('[REDACTED]'));

    const sanitizedStr = sanitizeDetails(
      'Authorization: Bearer abc.def.ghi -----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----'
    );
    assert.ok(!sanitizedStr.includes('abc.def.ghi'));
    assert.ok(!sanitizedStr.includes('SECRET'));
    assert.ok(sanitizedStr.includes('[REDACTED_KEY]'));
    assert.ok(sanitizedStr.includes('Bearer [REDACTED]'));

    // .gitignore includes .env
    const gitignoreContent = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
    const lines = gitignoreContent.split(/\r?\n/).map((l) => l.trim());
    assert.ok(lines.includes('.env'), '.gitignore must include .env');
  });

  // --- Test 11: ADMIN can view admin audit logs ---
  await test('11. ADMIN can view and filter admin audit logs with zero secret exposure', async () => {
    // Also record a logout event to confirm it appears
    {
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${tokens.HOLDER}` },
        method: 'POST',
        originalUrl: '/api/auth/logout',
      });
      await runChain([requireAuth, logoutUser], req, res);
      assert.strictEqual(res.getStatusCode(), 200);
    }

    await flushAsyncLogs();

    const { req, res } = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      method: 'GET',
      originalUrl: '/api/admin/audit-logs',
      query: { limit: '50' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getAdminAuditLogs], req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.ok(Array.isArray(data.logs) && data.logs.length > 0, 'Audit logs must be returned');
    assertNoSensitiveFields(data, 'GET /api/admin/audit-logs');

    const actions = data.logs.map((l) => l.action);
    assert.ok(actions.includes('USER_LOGIN'), 'Must contain USER_LOGIN events');
    assert.ok(actions.includes('FORBIDDEN_ACCESS'), 'Must contain FORBIDDEN_ACCESS events');
    assert.ok(actions.includes('AUTH_REQUIRED'), 'Must contain AUTH_REQUIRED events');
    assert.ok(actions.includes('USER_LOGOUT'), 'Must contain USER_LOGOUT events');

    for (const entry of data.logs) {
      assert.ok('user_id' in entry);
      assert.ok('user_role' in entry);
      assert.ok('action' in entry);
      assert.ok('status' in entry);
      assert.ok('created_at' in entry);
    }

    // Filter test (ILIKE action + status)
    const { req: fReq, res: fRes } = mockReqRes({
      headers: { authorization: `Bearer ${tokens.ADMIN}` },
      method: 'GET',
      originalUrl: '/api/admin/audit-logs',
      query: { action: 'LOGIN', status: 'FAILURE' },
    });
    await runChain([requireAuth, requireRole('ADMIN'), getAdminAuditLogs], fReq, fRes);
    assert.strictEqual(fRes.getStatusCode(), 200);
    assert.ok(fRes.getData().logs.length >= 1, 'Should find failed login attempt');
    assert.ok(fRes.getData().logs.every((l) => l.status === 'FAILURE'));
  });

  // --- Test 12: Non-ADMIN roles cannot access admin audit logs or users ---
  await test('12. ISSUER, HOLDER, and VERIFIER receive HTTP 403 on admin audit logs and users', async () => {
    for (const role of ['ISSUER', 'HOLDER', 'VERIFIER']) {
      // /api/admin/audit-logs
      {
        const { req, res } = mockReqRes({
          headers: { authorization: `Bearer ${tokens[role]}` },
          method: 'GET',
          originalUrl: '/api/admin/audit-logs',
        });
        await runChain([requireAuth, requireRole('ADMIN'), getAdminAuditLogs], req, res);
        assert.strictEqual(res.getStatusCode(), 403, `${role} must be blocked from admin audit logs`);
      }
      // /api/admin/users
      {
        const { req, res } = mockReqRes({
          headers: { authorization: `Bearer ${tokens[role]}` },
          method: 'GET',
          originalUrl: '/api/admin/users',
        });
        await runChain([requireAuth, requireRole('ADMIN'), getAdminUsers], req, res);
        assert.strictEqual(res.getStatusCode(), 403, `${role} must be blocked from admin users list`);
      }
    }
  });

  // --- Extra: ENFORCE_RBAC=true strict mode & backward compatibility ---
  await test('13. optionalRbac honors ENFORCE_RBAC=true and stays backward-compatible when false', async () => {
    const prevConfig = config.auth.enforceRbac;
    const prevEnv = process.env.ENFORCE_RBAC;
    try {
      // Default (false): unauthenticated passes through
      config.auth.enforceRbac = false;
      delete process.env.ENFORCE_RBAC;
      {
        const { req, res } = mockReqRes({ method: 'POST', originalUrl: '/api/issuer/issue-credential' });
        const { completed } = await runChain([optionalRbac('ISSUER', 'ADMIN')], req, res);
        assert.strictEqual(completed, true, 'Unauthenticated request must pass when ENFORCE_RBAC=false');
      }

      // Strict (true): unauthenticated -> 401
      config.auth.enforceRbac = true;
      process.env.ENFORCE_RBAC = 'true';
      {
        const { req, res } = mockReqRes({ method: 'POST', originalUrl: '/api/issuer/issue-credential' });
        const { completed } = await runChain([optionalRbac('ISSUER', 'ADMIN')], req, res);
        assert.strictEqual(completed, false);
        assert.strictEqual(res.getStatusCode(), 401);
      }

      // Strict (true): wrong role -> 403
      {
        const { req, res } = mockReqRes({
          headers: { authorization: `Bearer ${tokens.VERIFIER}` },
          method: 'POST',
          originalUrl: '/api/issuer/issue-credential',
        });
        const { completed } = await runChain([optionalRbac('ISSUER', 'ADMIN')], req, res);
        assert.strictEqual(completed, false);
        assert.strictEqual(res.getStatusCode(), 403);
      }

      // Strict (true): right role -> allowed
      {
        const { req, res } = mockReqRes({
          headers: { authorization: `Bearer ${tokens.ISSUER}` },
          method: 'POST',
          originalUrl: '/api/issuer/issue-credential',
        });
        const { completed } = await runChain([optionalRbac('ISSUER', 'ADMIN')], req, res);
        assert.strictEqual(completed, true);
      }
    } finally {
      config.auth.enforceRbac = prevConfig;
      if (prevEnv === undefined) {
        delete process.env.ENFORCE_RBAC;
      } else {
        process.env.ENFORCE_RBAC = prevEnv;
      }
    }
  });

  // --- Extra: signAuthToken/verifyAuthToken sanity ---
  await test('14. Expired token is rejected with HTTP 401', async () => {
    const prevTtl = config.auth.tokenTtlSeconds;
    try {
      config.auth.tokenTtlSeconds = -10;
      const expired = signAuthToken(users.ADMIN);
      const { req, res } = mockReqRes({
        headers: { authorization: `Bearer ${expired.token}` },
        method: 'GET',
        originalUrl: '/api/auth/me',
      });
      await runChain([requireAuth, getCurrentUser], req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().code, 'INVALID_TOKEN');
      assert.ok(res.getData().error.toLowerCase().includes('expired'));
    } finally {
      config.auth.tokenTtlSeconds = prevTtl;
    }
  });

  console.log(`\n✅ All ${passed}/${passed} R4 RBAC & Security tests passed!\n`);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('\n❌ R4 test suite failed:', err);
  process.exit(1);
});
