import assert from 'assert';
import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys } from '../backend/src/services/issuerKeyManager.js';
import { config } from '../backend/src/config/index.js';
import {
  setDnsResolverForTest,
  resetDnsResolver,
  DUPLICATE_EMAIL_MESSAGE,
} from '../backend/src/services/emailValidationService.js';
import {
  setEmailTransporterForTest,
  resetEmailTransporter,
} from '../backend/src/services/emailService.js';
import {
  checkUniversityEmail,
  sendUniversityEmailOtp,
  verifyUniversityEmailOtp,
} from '../backend/src/controllers/universityEmailController.js';
import { registerUniversity, listColleges } from '../backend/src/controllers/issuerController.js';

function mockReqRes(body = {}, params = {}, queryParams = {}) {
  const headers = {};
  const req = {
    body,
    params,
    query: queryParams,
    ip: '127.0.0.1',
  };
  let statusCode = 200;
  let responseData = null;

  const res = {
    set(k, v) {
      headers[k] = v;
      return res;
    },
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
    getHeader: (k) => headers[k],
  };

  return { req, res };
}

function extractOtp(text) {
  const match = String(text || '').match(/OTP is:\s*(\d{6})/);
  return match ? match[1] : null;
}

async function runTests() {
  console.log('\n================================================================');
  console.log('   UNIVERSITY EMAIL VALIDATION & OTP VERIFICATION TEST SUITE    ');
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

  let lastSentEmail = null;
  const installValidDnsAndMockSmtp = () => {
    setDnsResolverForTest(async (domain) => {
      if (domain.includes('nonexistent') || domain.includes('bad-mx')) {
        const err = new Error('queryMx ENOTFOUND ' + domain);
        err.code = 'ENOTFOUND';
        throw err;
      }
      if (domain.includes('null-mx')) {
        return [{ exchange: '.', priority: 0 }];
      }
      if (domain.includes('empty-mx')) {
        return [];
      }
      if (domain.includes('timeout-dns')) {
        const err = new Error('DNS timeout');
        err.code = 'ETIMEOUT';
        throw err;
      }
      return [{ exchange: `mail.${domain}`, priority: 10 }];
    });

    setEmailTransporterForTest({
      sendMail: async (mail) => {
        lastSentEmail = mail;
        return { messageId: `mock-${Date.now()}` };
      },
    });
  };

  // --- 1. Unconfigured SMTP Check (Before installing mock transporter) ---
  console.log('--- Group 1: Email Delivery Configuration Safety ---');

  await test('Rejects OTP send with 503 EMAIL_NOT_CONFIGURED when SMTP is not configured (no simulation)', async () => {
    const { config } = await import('../backend/src/config/index.js');
    const prevEmailCfg = { ...config.email };
    try {
      config.email.smtpHost = '';
      config.email.smtpUser = '';
      config.email.smtpPass = '';
      config.email.from = '';
      resetEmailTransporter();
      setDnsResolverForTest(async () => [{ exchange: 'mx.cmu.edu', priority: 10 }]);

      const { req, res } = mockReqRes({
        email: 'registrar@cmu.edu',
        officialDomain: 'cmu.edu',
        universityName: 'Carnegie Mellon University',
      });
      await sendUniversityEmailOtp(req, res);

      assert.strictEqual(res.getStatusCode(), 503);
      assert.strictEqual(res.getData().sent, false);
      assert.strictEqual(res.getData().code, 'EMAIL_NOT_CONFIGURED');
      assert(Array.isArray(res.getData().missingFields) && res.getData().missingFields.length > 0);

      // Ensure no OTP record was created
      const dbCheck = await query('SELECT * FROM email_otp_verifications WHERE email = $1', ['registrar@cmu.edu']);
      assert.strictEqual(dbCheck.rows.length, 0, 'Must not store fake OTP record when SMTP unconfigured');
    } finally {
      Object.assign(config.email, prevEmailCfg);
    }
  });

  // Enable deterministic DNS & capturing SMTP transporter for remaining tests
  installValidDnsAndMockSmtp();

  // --- 2. Email Format Validation ---
  console.log('\n--- Group 2: Email Format Validation ---');

  const invalidEmails = [
    'registrar.com',
    'registrar@',
    'abc@',
    'test@@gmail.com',
    '@cmu.edu',
    'reg istrar@cmu.edu',
    '.registrar@cmu.edu',
    'registrar.@cmu.edu',
    'reg..istrar@cmu.edu',
    'registrar@invalid',
    'registrar@cmu.123',
    'reg<script>@cmu.edu',
    '',
  ];

  await test('Rejects all invalid, incomplete, spaced, and malformed email formats', async () => {
    for (const badEmail of invalidEmails) {
      const { req, res } = mockReqRes({ email: badEmail, officialDomain: 'cmu.edu' });
      await checkUniversityEmail(req, res);
      assert.strictEqual(res.getStatusCode(), 400, `Expected 400 for "${badEmail}", got ${res.getStatusCode()}`);
      assert.strictEqual(res.getData().valid, false);
      assert.strictEqual(res.getData().code, 'INVALID_EMAIL_FORMAT');
    }
  });

  // --- 3. Valid & Subdomain Email + Domain Validation ---
  console.log('\n--- Group 3: Valid Institutional Email & DNS/MX Validation ---');

  await test('Accepts valid unused institutional email (registrar@cmu.edu)', async () => {
    const { req, res } = mockReqRes({ email: '  Registrar@CMU.EDU  ', officialDomain: 'cmu.edu' });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.valid, true);
    assert.strictEqual(data.available, true);
    assert.strictEqual(data.normalizedEmail, 'registrar@cmu.edu');
    assert.strictEqual(data.checks.formatValid, true);
    assert.strictEqual(data.checks.notDuplicate, true);
    assert.strictEqual(data.checks.domainMatch, true);
    assert.strictEqual(data.checks.domainMatchType, 'EXACT');
    assert.strictEqual(data.checks.dnsMxValid, true);
    assert.strictEqual(data.checks.mxRecordCount, 1);
  });

  await test('Accepts valid official subdomain email (registrar@cs.cmu.edu for cmu.edu)', async () => {
    const { req, res } = mockReqRes({ email: 'registrar@cs.cmu.edu', officialDomain: 'https://www.cmu.edu/' });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    assert.strictEqual(res.getData().checks.domainMatchType, 'SUBDOMAIN');
  });

  await test('Rejects non-existent domain (ENOTFOUND)', async () => {
    const { req, res } = mockReqRes({
      email: 'registrar@nonexistent-uni.edu',
      officialDomain: 'nonexistent-uni.edu',
    });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'INVALID_EMAIL_DOMAIN');
    assert.strictEqual(res.getData().checks.dnsMxValid, false);
  });

  await test('Rejects domain with Null MX record (RFC 7505) or empty MX records', async () => {
    const nullRes = mockReqRes({ email: 'registrar@null-mx.edu', officialDomain: 'null-mx.edu' });
    await checkUniversityEmail(nullRes.req, nullRes.res);
    assert.strictEqual(nullRes.res.getStatusCode(), 400);
    assert.strictEqual(nullRes.res.getData().code, 'INVALID_EMAIL_DOMAIN');

    const emptyRes = mockReqRes({ email: 'registrar@empty-mx.edu', officialDomain: 'empty-mx.edu' });
    await checkUniversityEmail(emptyRes.req, emptyRes.res);
    assert.strictEqual(emptyRes.res.getStatusCode(), 400);
    assert.strictEqual(emptyRes.res.getData().code, 'INVALID_EMAIL_DOMAIN');
  });

  await test('Returns 503 DNS_LOOKUP_UNAVAILABLE when DNS times out', async () => {
    const { req, res } = mockReqRes({ email: 'registrar@timeout-dns.edu', officialDomain: 'timeout-dns.edu' });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 503);
    assert.strictEqual(res.getData().code, 'DNS_LOOKUP_UNAVAILABLE');
  });

  // --- 4. Institutional Domain Matching ---
  console.log('\n--- Group 4: Institutional Domain Matching ---');

  await test('Rejects registrar email domain mismatch (registrar@gmail.com for cmu.edu)', async () => {
    const { req, res } = mockReqRes({ email: 'registrar@gmail.com', officialDomain: 'cmu.edu' });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'DOMAIN_MISMATCH');
    assert.strictEqual(res.getData().checks.domainMatch, false);
    assert(res.getData().error.toLowerCase().includes('mismatch'));
  });

  // --- 5. Duplicate Email Detection ---
  console.log('\n--- Group 5: Case-Insensitive Duplicate Email Detection ---');

  await test('Detects duplicate seeded registrar email case-insensitively', async () => {
    const { req, res } = mockReqRes({
      email: 'REGISTRAR@MIT.EDU.EXAMPLE',
      officialDomain: 'mit.edu.example',
    });
    await checkUniversityEmail(req, res);
    assert.strictEqual(res.getStatusCode(), 409);
    assert.strictEqual(res.getData().code, 'DUPLICATE_EMAIL');
    assert.strictEqual(res.getData().error, DUPLICATE_EMAIL_MESSAGE);
  });

  // --- 6. Registration Bypass Prevention ---
  console.log('\n--- Group 6: Registration Bypass Prevention ---');

  await test('Blocks direct API registration without email verification token', async () => {
    const { req, res } = mockReqRes({
      universityName: 'Carnegie Mellon University',
      officialDomain: 'cmu.edu',
      contactEmail: 'registrar@cmu.edu',
    });
    await registerUniversity(req, res);
    assert.strictEqual(res.getStatusCode(), 403);
    assert.strictEqual(res.getData().code, 'EMAIL_NOT_VERIFIED');
  });

  await test('Blocks direct API registration with forged verification token', async () => {
    const { req, res } = mockReqRes({
      universityName: 'Carnegie Mellon University',
      officialDomain: 'cmu.edu',
      contactEmail: 'registrar@cmu.edu',
      verificationToken: 'deadbeef'.repeat(8),
    });
    await registerUniversity(req, res);
    assert.strictEqual(res.getStatusCode(), 403);
    assert.strictEqual(res.getData().code, 'EMAIL_NOT_VERIFIED');
  });

  // --- 7. Full OTP Security Workflow ---
  console.log('\n--- Group 7: OTP Generation, Hashing, Cooldown, Rate Limits, Expiry & Reuse ---');

  let cmuOtp = null;
  await test('Sends OTP, stores only salted hash (never plaintext), and never exposes OTP in response', async () => {
    lastSentEmail = null;
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      officialDomain: 'cmu.edu',
      universityName: 'Carnegie Mellon University',
    });
    await sendUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.sent, true);

    cmuOtp = extractOtp(lastSentEmail?.text);
    assert(cmuOtp && /^\d{6}$/.test(cmuOtp), 'Expected 6-digit OTP in delivered email');

    // Never expose OTP in API response
    assert(!JSON.stringify(data).includes(cmuOtp), 'OTP must NEVER appear in API response!');

    // Never store plaintext OTP in DB
    const dbRes = await query('SELECT * FROM email_otp_verifications WHERE email = $1', ['registrar@cmu.edu']);
    assert.strictEqual(dbRes.rows.length, 1);
    const row = dbRes.rows[0];
    assert.notStrictEqual(row.otp_hash, cmuOtp, 'OTP must be hashed, never plaintext');
    assert(row.otp_hash.length === 64, 'scrypt 32-byte hash should be 64 hex chars');
    assert(row.otp_salt && row.otp_salt.length === 32, 'Per-OTP random salt must be stored');
  });

  await test('Enforces resend cooldown on rapid repeated OTP requests', async () => {
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      officialDomain: 'cmu.edu',
      universityName: 'Carnegie Mellon University',
    });
    await sendUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 429);
    assert.strictEqual(res.getData().code, 'OTP_COOLDOWN');
    assert(res.getData().retryAfterSeconds > 0);
  });

  await test('Rejects incorrect OTP and tracks remaining attempts', async () => {
    const wrongOtp = cmuOtp === '000000' ? '111111' : '000000';
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      otp: wrongOtp,
      officialDomain: 'cmu.edu',
    });
    await verifyUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'INVALID_OTP');
    assert.strictEqual(res.getData().attemptsRemaining, config.otp.maxAttempts - 1);
  });

  await test('Rejects OTP verification if institutional domain was changed after sending OTP', async () => {
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      otp: cmuOtp,
      officialDomain: 'other-univ.edu',
    });
    await verifyUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'DOMAIN_CHANGED');
  });

  let cmuVerificationToken = null;
  await test('Correct OTP verifies email and returns single-use verification token', async () => {
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      otp: cmuOtp,
      officialDomain: 'cmu.edu',
    });
    await verifyUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 200);
    const data = res.getData();
    assert.strictEqual(data.verified, true);
    assert.strictEqual(data.status, 'VERIFIED');
    assert(data.verifiedAt);
    assert(data.verificationToken && data.verificationToken.length === 64);
    cmuVerificationToken = data.verificationToken;
  });

  await test('Rejects reused OTP after successful verification', async () => {
    const { req, res } = mockReqRes({
      email: 'registrar@cmu.edu',
      otp: cmuOtp,
      officialDomain: 'cmu.edu',
    });
    await verifyUniversityEmailOtp(req, res);
    assert.strictEqual(res.getStatusCode(), 400);
    assert.strictEqual(res.getData().code, 'OTP_ALREADY_USED');
  });

  await test('Blocks registration if institutional domain does not match OTP-verified domain', async () => {
    const { req, res } = mockReqRes({
      universityName: 'Carnegie Mellon Sub',
      officialDomain: 'cs.cmu.edu',
      contactEmail: 'registrar@cmu.edu',
      verificationToken: cmuVerificationToken,
    });
    await registerUniversity(req, res);
    assert.strictEqual(res.getStatusCode(), 400); // domain mismatch between cmu.edu and cs.cmu.edu
  });

  await test('Registers university successfully after OTP email verification and persists verified status', async () => {
    const { req, res } = mockReqRes({
      universityName: 'Carnegie Mellon University',
      officialDomain: 'cmu.edu',
      contactEmail: 'Registrar@CMU.edu',
      verificationToken: cmuVerificationToken,
    });
    await registerUniversity(req, res);
    assert.strictEqual(res.getStatusCode(), 201);
    const uni = res.getData().university;
    assert.strictEqual(uni.registrarEmail, 'registrar@cmu.edu');
    assert.strictEqual(uni.institutionalDomain, 'cmu.edu');
    assert.strictEqual(uni.emailVerified, true);
    assert(uni.emailVerifiedAt);

    // Check DB persisted columns
    const orgRes = await query('SELECT * FROM organizations WHERE org_id = $1', [uni.orgId]);
    assert.strictEqual(orgRes.rows.length, 1);
    assert.strictEqual(orgRes.rows[0].registrar_email, 'registrar@cmu.edu');
    assert.strictEqual(orgRes.rows[0].institutional_domain, 'cmu.edu');
    assert.strictEqual(orgRes.rows[0].email_verified, true);
    assert(orgRes.rows[0].email_verified_at);

    // Verify listColleges includes verification metadata
    const listRes = mockReqRes();
    await listColleges(listRes.req, listRes.res);
    const cmu = listRes.res.getData().colleges.find((c) => c.issuer_id === uni.issuerId);
    assert(cmu);
    assert.strictEqual(cmu.email_verified, true);
  });

  await test('Rejects duplicate registration using already-registered email (case-insensitive)', async () => {
    const { req, res } = mockReqRes({
      universityName: 'CMU Duplicate Attempt',
      officialDomain: 'cmu.edu',
      contactEmail: 'REGISTRAR@CMU.EDU',
      verificationToken: cmuVerificationToken,
    });
    await registerUniversity(req, res);
    assert.strictEqual(res.getStatusCode(), 409);
    assert.strictEqual(res.getData().code, 'DUPLICATE_EMAIL');
    assert.strictEqual(res.getData().error, DUPLICATE_EMAIL_MESSAGE);
  });

  await test('Rejects expired OTP', async () => {
    const { req: sendReq, res: sendRes } = mockReqRes({
      email: 'admin@princeton.edu',
      officialDomain: 'princeton.edu',
      universityName: 'Princeton University',
    });
    await sendUniversityEmailOtp(sendReq, sendRes);
    assert.strictEqual(sendRes.getStatusCode(), 200);
    const otp = extractOtp(lastSentEmail?.text);

    // Expire OTP in DB
    await query(
      `UPDATE email_otp_verifications
       SET expires_at = $1
       WHERE email = $2`,
      [new Date(Date.now() - 60000).toISOString(), 'admin@princeton.edu']
    );

    const { req: verifyReq, res: verifyRes } = mockReqRes({
      email: 'admin@princeton.edu',
      otp,
      officialDomain: 'princeton.edu',
    });
    await verifyUniversityEmailOtp(verifyReq, verifyRes);
    assert.strictEqual(verifyRes.getStatusCode(), 400);
    assert.strictEqual(verifyRes.getData().code, 'OTP_EXPIRED');
  });

  await test('Locks OTP after maximum incorrect attempts (brute-force protection)', async () => {
    // Allow immediate resend by backdating last_sent_at
    await query(
      `UPDATE email_otp_verifications SET last_sent_at = $1 WHERE email = $2`,
      [new Date(Date.now() - 120000).toISOString(), 'admin@princeton.edu']
    );

    const { req: sendReq, res: sendRes } = mockReqRes({
      email: 'admin@princeton.edu',
      officialDomain: 'princeton.edu',
      universityName: 'Princeton University',
    });
    await sendUniversityEmailOtp(sendReq, sendRes);
    assert.strictEqual(sendRes.getStatusCode(), 200);
    const realOtp = extractOtp(lastSentEmail?.text);
    const wrongOtp = realOtp === '999999' ? '888888' : '999999';

    for (let i = 1; i < config.otp.maxAttempts; i++) {
      const attempt = mockReqRes({ email: 'admin@princeton.edu', otp: wrongOtp, officialDomain: 'princeton.edu' });
      await verifyUniversityEmailOtp(attempt.req, attempt.res);
      assert.strictEqual(attempt.res.getStatusCode(), 400);
    }

    // Final allowed wrong attempt triggers lock
    const lockAttempt = mockReqRes({ email: 'admin@princeton.edu', otp: wrongOtp, officialDomain: 'princeton.edu' });
    await verifyUniversityEmailOtp(lockAttempt.req, lockAttempt.res);
    assert.strictEqual(lockAttempt.res.getStatusCode(), 429);
    assert.strictEqual(lockAttempt.res.getData().code, 'OTP_MAX_ATTEMPTS');

    // Even real OTP must now be rejected
    const afterLock = mockReqRes({ email: 'admin@princeton.edu', otp: realOtp, officialDomain: 'princeton.edu' });
    await verifyUniversityEmailOtp(afterLock.req, afterLock.res);
    assert.strictEqual(afterLock.res.getStatusCode(), 400);
    assert.strictEqual(afterLock.res.getData().code, 'OTP_ALREADY_USED');
  });

  await test('Enforces per-email rolling window OTP request rate limit', async () => {
    const email = 'rate-test@yale.edu';
    const domain = 'yale.edu';

    for (let i = 0; i < config.otp.rateLimitMaxRequests; i++) {
      // Backdate previous rows to bypass 60s cooldown while remaining inside rolling 15-min window
      await query(
        `UPDATE email_otp_verifications SET last_sent_at = $1 WHERE email = $2`,
        [new Date(Date.now() - 120000).toISOString(), email]
      );
      const step = mockReqRes({ email, officialDomain: domain, universityName: 'Yale University' });
      await sendUniversityEmailOtp(step.req, step.res);
      assert.strictEqual(step.res.getStatusCode(), 200, `Request ${i + 1} should succeed`);
    }

    await query(
      `UPDATE email_otp_verifications SET last_sent_at = $1 WHERE email = $2`,
      [new Date(Date.now() - 120000).toISOString(), email]
    );
    const blocked = mockReqRes({ email, officialDomain: domain, universityName: 'Yale University' });
    await sendUniversityEmailOtp(blocked.req, blocked.res);
    assert.strictEqual(blocked.res.getStatusCode(), 429);
    assert.strictEqual(blocked.res.getData().code, 'OTP_RATE_LIMITED');
  });

  resetDnsResolver();
  resetEmailTransporter();

  console.log('\n================================================================');
  console.log(`EMAIL VERIFICATION TEST SUMMARY: ${passed} of ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
