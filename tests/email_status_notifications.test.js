import assert from 'assert';
import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers } from '../backend/src/services/authService.js';
import { config } from '../backend/src/config/index.js';
import { attachAuthIfPresent } from '../backend/src/middleware/auth.js';
import { validateLoginInput } from '../backend/src/middleware/validateInput.js';
import { loginUser } from '../backend/src/controllers/authController.js';
import {
  sendUniversityEmailOtp,
  verifyUniversityEmailOtp,
} from '../backend/src/controllers/universityEmailController.js';
import {
  setDnsResolverForTest,
} from '../backend/src/services/emailValidationService.js';
import {
  setEmailTransporterForTest,
  resetEmailTransporter,
} from '../backend/src/services/emailService.js';

function mockReqRes({ body = {}, headers = {} } = {}) {
  const req = { body, headers, ip: '127.0.0.1' };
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

async function runWithAuth(handler, req, res) {
  await new Promise((resolve) => attachAuthIfPresent(req, res, resolve));
  await handler(req, res);
}

function extractOtpFromEmail(emailObj) {
  const match = String(emailObj?.text || '').match(/(\d{6})/);
  return match ? match[1] : null;
}

async function runTests() {
  console.log('\n=== ZK-Trust Email Verification Status Notifications Test Suite ===\n');
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  await initDatabase();
  await initIssuerKeys();
  await initDefaultUsers();

  // Authenticate real ISSUER user (registered email: issuer@zktrust.local)
  const login = mockReqRes({
    body: {
      email: 'issuer@zktrust.local',
      password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!',
    },
  });
  await new Promise((r) => validateLoginInput(login.req, login.res, r));
  await loginUser(login.req, login.res);
  assert.strictEqual(login.res.getStatusCode(), 200);
  const issuerToken = login.res.getData().token;
  const authHeaders = { authorization: `Bearer ${issuerToken}` };

  // Deterministic DNS + capturing SMTP transporter
  const sentEmails = [];
  setDnsResolverForTest(async () => [{ exchange: 'mx.example.edu', priority: 10 }]);
  const installCapturingSmtp = () => {
    setEmailTransporterForTest({
      sendMail: async (mail) => {
        sentEmails.push(mail);
        return { messageId: `mock-${sentEmails.length}` };
      },
    });
  };
  installCapturingSmtp();

  // Helper to clear cooldown and send OTP cleanly
  async function sendFreshOtp(email, domain, uniName) {
    await query('DELETE FROM email_otp_verifications WHERE email = $1', [email]);
    const prevLen = sentEmails.length;
    const { req, res } = mockReqRes({
      body: { email, officialDomain: domain, universityName: uniName },
      headers: authHeaders,
    });
    await runWithAuth(sendUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const otpMail = sentEmails[prevLen];
    const otp = extractOtpFromEmail(otpMail);
    assert.ok(otp, 'Must extract 6-digit OTP from sent OTP email');
    return otp;
  }

  // Scenario 1 & 7: Correct OTP -> success notification sent ONLY to logged-in user's registered email
  let verifiedOtp;
  await test('1 & 7. Correct OTP sends success email strictly to authenticated user DB email (ignores spoofed fields)', async () => {
    verifiedOtp = await sendFreshOtp('reg1@cmu.edu', 'cmu.edu', 'Carnegie Mellon University');
    const beforeCount = sentEmails.length;

    const { req, res } = mockReqRes({
      body: {
        email: 'reg1@cmu.edu',
        otp: verifiedOtp,
        officialDomain: 'cmu.edu',
        universityName: 'Carnegie Mellon University',
        userEmail: 'spoofed-attacker@evil.example', // Must be ignored!
        notifyEmail: 'spoofed-attacker@evil.example',
      },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().verified, true);
    assert.strictEqual(res.getData().status, 'VERIFIED');
    assert.strictEqual(res.getData().statusNotification.sent, true);
    assert.strictEqual(res.getData().statusNotification.recipient, 'issuer@zktrust.local');

    assert.strictEqual(sentEmails.length, beforeCount + 1);
    const mail = sentEmails[sentEmails.length - 1];
    assert.strictEqual(mail.to, 'issuer@zktrust.local');
    assert.strictEqual(mail.subject, 'ZK-Trust - Email Verification Successful');
    assert.ok(mail.text.includes('Carnegie Mellon University'));
    assert.ok(mail.text.includes('reg1@cmu.edu'));
    assert.ok(mail.text.includes('VERIFIED'));
    assert.ok(!mail.text.includes(verifiedOtp), 'Status email must NEVER contain OTP');
    assert.ok(!mail.html.includes(verifiedOtp), 'Status HTML email must NEVER contain OTP');
  });

  // Scenario 6: Repeated OTP submission prevents duplicate notifications
  await test('6. Repeated OTP submission prevents duplicate notification emails', async () => {
    const beforeCount = sentEmails.length;
    const { req, res } = mockReqRes({
      body: { email: 'reg1@cmu.edu', otp: verifiedOtp, officialDomain: 'cmu.edu' },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'OTP_ALREADY_USED');
    assert.strictEqual(res.getData().statusNotification.duplicatePrevented, true);
    assert.strictEqual(sentEmails.length, beforeCount, 'No duplicate email may be sent');
  });

  // Scenario 2: Incorrect OTP -> failure notification sent
  await test('2. Incorrect OTP keeps status FAILED and sends failure notification (without OTP)', async () => {
    const otp = await sendFreshOtp('reg2@cmu.edu', 'cmu.edu', 'CMU Robotics Dept');
    const wrongOtp = otp === '111111' ? '222222' : '111111';
    const beforeCount = sentEmails.length;

    const { req, res } = mockReqRes({
      body: { email: 'reg2@cmu.edu', otp: wrongOtp, officialDomain: 'cmu.edu' },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().status, 'FAILED');
    assert.strictEqual(res.getData().code, 'INVALID_OTP');
    assert.strictEqual(res.getData().statusNotification.sent, true);

    assert.strictEqual(sentEmails.length, beforeCount + 1);
    const mail = sentEmails[sentEmails.length - 1];
    assert.strictEqual(mail.to, 'issuer@zktrust.local');
    assert.strictEqual(mail.subject, 'ZK-Trust - Email Verification Failed');
    assert.ok(mail.text.includes('CMU Robotics Dept'));
    assert.ok(mail.text.includes('FAILED'));
    assert.ok(!mail.text.includes(otp), 'Must never leak real OTP');
    assert.ok(!mail.text.includes(wrongOtp), 'Must never echo submitted OTP');
  });

  // Scenario 3: Expired OTP -> expiration notification sent
  await test('3. Expired OTP marks FAILED and sends expiration notification email', async () => {
    const otp = await sendFreshOtp('reg3@cmu.edu', 'cmu.edu', 'CMU Engineering');
    const past = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await query('UPDATE email_otp_verifications SET expires_at = $1 WHERE email = $2', [past, 'reg3@cmu.edu']);
    const beforeCount = sentEmails.length;

    const { req, res } = mockReqRes({
      body: { email: 'reg3@cmu.edu', otp, officialDomain: 'cmu.edu' },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().status, 'FAILED');
    assert.strictEqual(res.getData().code, 'OTP_EXPIRED');
    assert.strictEqual(res.getData().statusNotification.sent, true);

    const mail = sentEmails[sentEmails.length - 1];
    assert.strictEqual(mail.subject, 'ZK-Trust - Email Verification Failed');
    assert.ok(mail.text.toLowerCase().includes('expired'));
    assert.ok(!mail.text.includes(otp));
    assert.strictEqual(sentEmails.length, beforeCount + 1);
  });

  // Scenario 4: Explicit rejection -> REJECTED notification sent (and duplicate rejected call does not resend)
  await test('4. Explicit rejection sets REJECTED, sends notification once, and blocks duplicates', async () => {
    await sendFreshOtp('reg4@cmu.edu', 'cmu.edu', 'CMU Business School');
    const beforeCount = sentEmails.length;

    const r1 = mockReqRes({
      body: {
        email: 'reg4@cmu.edu',
        officialDomain: 'cmu.edu',
        rejected: true,
        rejectionReason: 'Registrar domain ownership rejected during review.',
      },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, r1.req, r1.res);
    assert.strictEqual(r1.res.getStatusCode(), 400);
    assert.strictEqual(r1.res.getData().status, 'REJECTED');
    assert.strictEqual(r1.res.getData().statusNotification.sent, true);
    assert.strictEqual(sentEmails.length, beforeCount + 1);

    const mail = sentEmails[sentEmails.length - 1];
    assert.strictEqual(mail.subject, 'ZK-Trust - Email Verification Failed');
    assert.ok(mail.text.includes('REJECTED'));
    assert.ok(mail.text.includes('Registrar domain ownership rejected'));

    // Duplicate rejection call -> NO duplicate email
    const r2 = mockReqRes({
      body: { email: 'reg4@cmu.edu', officialDomain: 'cmu.edu', rejected: true },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, r2.req, r2.res);
    assert.strictEqual(r2.res.getData().statusNotification.duplicatePrevented, true);
    assert.strictEqual(sentEmails.length, beforeCount + 1);
  });

  // Scenario 5: SMTP unavailable -> OTP verification STILL succeeds gracefully
  await test('5. SMTP failure does NOT turn successful OTP verification into failure', async () => {
    const otp = await sendFreshOtp('reg5@cmu.edu', 'cmu.edu', 'CMU AI Lab');

    // Now break SMTP completely before verifying OTP
    setEmailTransporterForTest({
      sendMail: async () => {
        throw new Error('Simulated Gmail SMTP outage');
      },
    });

    const { req, res } = mockReqRes({
      body: { email: 'reg5@cmu.edu', otp, officialDomain: 'cmu.edu' },
      headers: authHeaders,
    });
    await runWithAuth(verifyUniversityEmailOtp, req, res);
    assert.strictEqual(res.getStatusCode(), 200, 'OTP verification must remain 200 OK even if SMTP fails');
    assert.strictEqual(res.getData().verified, true);
    assert.strictEqual(res.getData().status, 'VERIFIED');
    assert.strictEqual(res.getData().statusNotification.sent, false);
    assert.strictEqual(res.getData().statusNotification.code, 'EMAIL_DELIVERY_FAILED');

    // Also confirm unconfigured SMTP returns EMAIL_NOT_CONFIGURED gracefully
    const prevCfg = { ...config.email };
    try {
      config.email.smtpHost = '';
      config.email.smtpUser = '';
      config.email.smtpPass = '';
      config.email.from = '';
      resetEmailTransporter();
      installCapturingSmtp();
      const otp6 = await sendFreshOtp('reg6@cmu.edu', 'cmu.edu', 'CMU Cyber Lab');
      resetEmailTransporter();
      const v6 = mockReqRes({
        body: { email: 'reg6@cmu.edu', otp: otp6, officialDomain: 'cmu.edu' },
        headers: authHeaders,
      });
      await runWithAuth(verifyUniversityEmailOtp, v6.req, v6.res);
      assert.strictEqual(v6.res.getStatusCode(), 200);
      assert.strictEqual(v6.res.getData().verified, true);
      assert.strictEqual(v6.res.getData().statusNotification.code, 'EMAIL_NOT_CONFIGURED');
    } finally {
      Object.assign(config.email, prevCfg);
      installCapturingSmtp();
    }
  });

  console.log(`\n✅ All ${passed}/${passed} Email Verification Status Notification tests passed!\n`);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('\n❌ Email status notification test suite failed:', err);
  process.exit(1);
});
