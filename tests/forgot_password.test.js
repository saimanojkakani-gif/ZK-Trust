import assert from 'assert';
import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers } from '../backend/src/services/authService.js';
import { requireAuth } from '../backend/src/middleware/auth.js';
import { validateLoginInput } from '../backend/src/middleware/validateInput.js';
import { resetRateLimiters } from '../backend/src/middleware/rateLimit.js';
import { loginUser, getCurrentUser } from '../backend/src/controllers/authController.js';
import {
  forgotPassword,
  verifyResetOtp,
  resetPassword,
} from '../backend/src/controllers/passwordResetController.js';
import { setEmailTransporterForTest } from '../backend/src/services/emailService.js';

function mockReqRes({ body = {}, headers = {}, method = 'POST', originalUrl = '/api/test' } = {}) {
  const req = { body, headers, method, originalUrl, path: originalUrl, ip: '127.0.0.1' };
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

function extractOtp(emailObj) {
  const m = String(emailObj?.text || '').match(/(\d{6})/);
  return m ? m[1] : null;
}

async function runTests() {
  console.log('\n=== ZK-Trust Forgot Password with Email OTP Test Suite (All 4 Roles) ===\n');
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

  const sentEmails = [];
  setEmailTransporterForTest({
    sendMail: async (mail) => {
      sentEmails.push(mail);
      return { messageId: `fp-mock-${sentEmails.length}` };
    },
  });

  // 1. Unregistered email returns identical generic message without sending email
  await test('1. Unregistered email returns generic 200 message (no account enumeration, no email sent)', async () => {
    const before = sentEmails.length;
    const { req, res } = mockReqRes({ body: { email: 'nonexistent.user@zktrust.local' } });
    await forgotPassword(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.ok(res.getData().message.toLowerCase().includes('if an active account exists'));
    assert.strictEqual(sentEmails.length, before, 'No email should be sent for unregistered account');
  });

  // 2. Test full independent recovery flow for ALL 4 ROLES
  const roles = [
    { role: 'ADMIN', email: 'admin@zktrust.local', oldPwd: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!', newPwd: 'NewAdmin#2026!' },
    { role: 'ISSUER', email: 'issuer@zktrust.local', oldPwd: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!', newPwd: 'NewIssuer#2026!' },
    { role: 'HOLDER', email: 'holder@zktrust.local', oldPwd: process.env.DEMO_HOLDER_PASSWORD || 'Holder@ZK2026!', newPwd: 'NewHolder#2026!' },
    { role: 'VERIFIER', email: 'verifier@zktrust.local', oldPwd: process.env.DEMO_VERIFIER_PASSWORD || 'Verifier@ZK2026!', newPwd: 'NewVerifier#2026!' },
  ];

  for (const r of roles) {
    await test(`2-${r.role}. Full recovery flow for ${r.role}: login -> reset OTP -> new pwd -> old pwd & old JWT fail -> role preserved`, async () => {
      // Login with original password to get an active JWT
      const preLogin = mockReqRes({ body: { email: r.email, password: r.oldPwd } });
      await new Promise((res) => validateLoginInput(preLogin.req, preLogin.res, res));
      await loginUser(preLogin.req, preLogin.res);
      assert.strictEqual(preLogin.res.getStatusCode(), 200);
      const oldToken = preLogin.res.getData().token;

      // Request OTP
      const before = sentEmails.length;
      const fp = mockReqRes({ body: { email: r.email } });
      await forgotPassword(fp.req, fp.res);
      assert.strictEqual(fp.res.getStatusCode(), 200);
      assert.strictEqual(sentEmails.length, before + 1);
      const otp = extractOtp(sentEmails[sentEmails.length - 1]);
      assert.ok(otp && /^\d{6}$/.test(otp));
      assert.ok(!JSON.stringify(fp.res.getData()).includes(otp), 'OTP must never appear in API response');

      // Ensure DB stores ONLY hash (never plaintext OTP)
      const dbRow = (await query('SELECT otp_hash FROM password_reset_otps WHERE email = $1 ORDER BY id DESC LIMIT 1', [r.email])).rows[0];
      assert.ok(dbRow.otp_hash && dbRow.otp_hash !== otp);

      // Verify OTP
      const vo = mockReqRes({ body: { email: r.email, otp } });
      await verifyResetOtp(vo.req, vo.res);
      assert.strictEqual(vo.res.getStatusCode(), 200);
      assert.strictEqual(vo.res.getData().verified, true);
      const resetToken = vo.res.getData().resetToken;
      assert.ok(resetToken);

      // Reused OTP must fail
      const reuseOtp = mockReqRes({ body: { email: r.email, otp } });
      await verifyResetOtp(reuseOtp.req, reuseOtp.res);
      assert.strictEqual(reuseOtp.res.getStatusCode(), 400);
      assert.strictEqual(reuseOtp.res.getData().code, 'OTP_ALREADY_USED');

      // Reset password (include spoofed role field to confirm role CANNOT change)
      const rp = mockReqRes({
        body: { email: r.email, resetToken, newPassword: r.newPwd, confirmPassword: r.newPwd, role: 'ADMIN' },
      });
      await resetPassword(rp.req, rp.res);
      assert.strictEqual(rp.res.getStatusCode(), 200);
      assert.strictEqual(rp.res.getData().message, 'Your password has been reset successfully.');

      // Reused reset token must fail
      const reuseToken = mockReqRes({
        body: { email: r.email, resetToken, newPassword: r.newPwd, confirmPassword: r.newPwd },
      });
      await resetPassword(reuseToken.req, reuseToken.res);
      assert.strictEqual(reuseToken.res.getStatusCode(), 401);

      // Old JWT MUST be invalidated (401 TOKEN_REVOKED)
      const oldJwtCheck = mockReqRes({ headers: { authorization: `Bearer ${oldToken}` }, method: 'GET', originalUrl: '/api/auth/me' });
      let nextCalled = false;
      await requireAuth(oldJwtCheck.req, oldJwtCheck.res, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, false);
      assert.strictEqual(oldJwtCheck.res.getStatusCode(), 401);
      assert.strictEqual(oldJwtCheck.res.getData().code, 'TOKEN_REVOKED');

      // Old password MUST fail login
      const oldLogin = mockReqRes({ body: { email: r.email, password: r.oldPwd } });
      await new Promise((res) => validateLoginInput(oldLogin.req, oldLogin.res, res));
      await loginUser(oldLogin.req, oldLogin.res);
      assert.strictEqual(oldLogin.res.getStatusCode(), 401);

      // New password MUST succeed login and preserve original role
      const newLogin = mockReqRes({ body: { email: r.email, password: r.newPwd } });
      await new Promise((res) => validateLoginInput(newLogin.req, newLogin.res, res));
      await loginUser(newLogin.req, newLogin.res);
      assert.strictEqual(newLogin.res.getStatusCode(), 200);
      assert.strictEqual(newLogin.res.getData().user.role, r.role, 'Role must remain unchanged');
    });
  }

  // 3. Resend cooldown enforced
  await test('3. Resend OTP enforces 60-second cooldown (HTTP 429 OTP_COOLDOWN)', async () => {
    const fp = mockReqRes({ body: { email: 'holder@zktrust.local' } });
    await forgotPassword(fp.req, fp.res);
    assert.strictEqual(fp.res.getStatusCode(), 429);
    assert.strictEqual(fp.res.getData().code, 'OTP_COOLDOWN');
  });

  // 4. Incorrect OTP + Max Attempts Lockout
  await test('4. Incorrect OTP decrements attempts and locks after 5 wrong tries', async () => {
    await query('DELETE FROM password_reset_otps WHERE email = $1', ['holder@zktrust.local']);
    const before = sentEmails.length;
    const fp = mockReqRes({ body: { email: 'holder@zktrust.local' } });
    await forgotPassword(fp.req, fp.res);
    const otp = extractOtp(sentEmails[before]);
    const wrongOtp = otp === '000000' ? '999999' : '000000';

    for (let i = 1; i <= 4; i++) {
      const vo = mockReqRes({ body: { email: 'holder@zktrust.local', otp: wrongOtp } });
      await verifyResetOtp(vo.req, vo.res);
      assert.strictEqual(vo.res.getStatusCode(), 400);
      assert.strictEqual(vo.res.getData().attemptsRemaining, 5 - i);
    }
    const fifth = mockReqRes({ body: { email: 'holder@zktrust.local', otp: wrongOtp } });
    await verifyResetOtp(fifth.req, fifth.res);
    assert.strictEqual(fifth.res.getStatusCode(), 429);
    assert.strictEqual(fifth.res.getData().code, 'OTP_MAX_ATTEMPTS');
  });

  // 5. Expired OTP rejected
  await test('5. Expired OTP is rejected with HTTP 400 OTP_EXPIRED', async () => {
    await query('DELETE FROM password_reset_otps WHERE email = $1', ['verifier@zktrust.local']);
    const before = sentEmails.length;
    const fp = mockReqRes({ body: { email: 'verifier@zktrust.local' } });
    await forgotPassword(fp.req, fp.res);
    const otp = extractOtp(sentEmails[before]);

    const past = new Date(Date.now() - 6 * 60 * 1000).toISOString();
    await query('UPDATE password_reset_otps SET expires_at = $1 WHERE email = $2', [past, 'verifier@zktrust.local']);

    const vo = mockReqRes({ body: { email: 'verifier@zktrust.local', otp } });
    await verifyResetOtp(vo.req, vo.res);
    assert.strictEqual(vo.res.getStatusCode(), 400);
    assert.strictEqual(vo.res.getData().code, 'OTP_EXPIRED');
  });

  // 6. Password mismatch, weak password, and unauthorized reset token rejected
  await test('6. Password mismatch, weak password, and forged reset token are rejected', async () => {
    const mismatch = mockReqRes({
      body: { email: 'holder@zktrust.local', resetToken: 'a'.repeat(32), newPassword: 'StrongPassword#1', confirmPassword: 'OtherPassword#1' },
    });
    await resetPassword(mismatch.req, mismatch.res);
    assert.strictEqual(mismatch.res.getStatusCode(), 400);
    assert.strictEqual(mismatch.res.getData().code, 'PASSWORD_MISMATCH');

    const weak = mockReqRes({
      body: { email: 'holder@zktrust.local', resetToken: 'a'.repeat(32), newPassword: 'weak', confirmPassword: 'weak' },
    });
    await resetPassword(weak.req, weak.res);
    assert.strictEqual(weak.res.getStatusCode(), 400);
    assert.strictEqual(weak.res.getData().code, 'WEAK_PASSWORD');

    const forged = mockReqRes({
      body: { email: 'holder@zktrust.local', resetToken: 'f'.repeat(48), newPassword: 'StrongPassword#1', confirmPassword: 'StrongPassword#1' },
    });
    await resetPassword(forged.req, forged.res);
    assert.strictEqual(forged.res.getStatusCode(), 401);
    assert.strictEqual(forged.res.getData().code, 'INVALID_RESET_TOKEN');
  });

  console.log(`\n✅ All ${passed}/${passed} Forgot Password tests passed across all 4 roles!\n`);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('\n❌ Forgot Password test suite failed:', err);
  process.exit(1);
});
