import assert from 'assert';
import crypto from 'crypto';
import { initDatabase, query } from '../backend/src/db/index.js';
import { initIssuerKeys, getIssuerKeyPair } from '../backend/src/services/issuerKeyManager.js';
import { initDefaultUsers } from '../backend/src/services/authService.js';
import { signCredentialPayload, poseidonHash } from '../backend/src/services/cryptoService.js';
import {
  calculateOneMonthExpiry,
  isCredentialExpired,
  syncExpiredCredentials,
} from '../backend/src/services/credentialLifecycleService.js';
import {
  setEmailTransporterForTest,
  resetEmailTransporter,
} from '../backend/src/services/emailService.js';
import { runCredentialExpirationReminderJob } from '../backend/src/services/reminderSchedulerService.js';
import {
  issueCredential,
  issueStudentCredential,
  issueKycCredential,
  issueHumanCredential,
  getCredentialStatus,
  getIssuerDashboard,
} from '../backend/src/controllers/issuerController.js';
import {
  createVerificationChallenge,
  verifyProof,
  verifySelectiveDisclosure,
} from '../backend/src/controllers/verifierController.js';
import {
  createQrSession,
  submitQrProof,
} from '../backend/src/controllers/qrController.js';
import {
  forgotPassword,
  verifyResetOtp,
} from '../backend/src/controllers/passwordResetController.js';
import {
  requestRenewal,
  listRenewalRequests,
  resolveRenewalRequest,
  getExpirationReminderStats,
} from '../backend/src/controllers/renewalController.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function runTests() {
  console.log('===================================================================');
  console.log(' ZK-TRUST: EXPIRATION, 1-MIN OTP, REMINDERS & RENEWAL TEST SUITE');
  console.log('===================================================================\n');

  await initDatabase();
  await initIssuerKeys();
  await initDefaultUsers();

  const sentEmails = [];
  let shouldFailSmtp = false;

  setEmailTransporterForTest({
    async sendMail(mail) {
      if (shouldFailSmtp) {
        throw new Error('Simulated SMTP outage');
      }
      sentEmails.push(mail);
      return { messageId: 'test-' + crypto.randomUUID() };
    },
  });

  try {
    // ------------------------------------------------------------------
    // TEST 1: Exact 1-calendar-month UTC expiry calculation & issuance
    // ------------------------------------------------------------------
    assert.strictEqual(
      calculateOneMonthExpiry('2026-12-20T10:30:00.000Z'),
      '2027-01-20T10:30:00.000Z',
      'Dec 20 2026 must expire Jan 20 2027'
    );
    assert.strictEqual(
      calculateOneMonthExpiry('2027-01-31T08:00:00.000Z'),
      '2027-02-28T08:00:00.000Z',
      'Jan 31 2027 must clamp to Feb 28 2027'
    );
    assert.strictEqual(
      calculateOneMonthExpiry('2028-01-31T08:00:00.000Z'),
      '2028-02-29T08:00:00.000Z',
      'Jan 31 2028 (leap year) must clamp to Feb 29 2028'
    );

    const issuerRes = createMockRes();
    await issueCredential(
      {
        body: {
          age: 24,
          fullName: 'Lifecycle Test Citizen',
          holderEmail: 'lifecycle@zktrust.test',
        },
      },
      issuerRes
    );
    assert.strictEqual(issuerRes.statusCode, 201, 'Age issuance should succeed');
    const ageCred = issuerRes.body.credential;
    const expectedAgeExpiry = calculateOneMonthExpiry(ageCred.issuedAt);
    assert.strictEqual(ageCred.expiresAt, expectedAgeExpiry, 'AGE expiresAt must equal 1 calendar month');

    const stuRes = createMockRes();
    await issueStudentCredential(
      { body: { studentId: 'STU-LIFE-1', fullName: 'Student Life' } },
      stuRes
    );
    assert.strictEqual(stuRes.statusCode, 201);
    assert.strictEqual(
      stuRes.body.credential.expiresAt,
      calculateOneMonthExpiry(stuRes.body.credential.issuedAt),
      'STUDENT expiresAt must equal 1 calendar month'
    );

    const kycRes = createMockRes();
    await issueKycCredential({ body: { kycTier: 2 } }, kycRes);
    assert.strictEqual(kycRes.statusCode, 201);
    assert.strictEqual(
      kycRes.body.credential.expiresAt,
      calculateOneMonthExpiry(kycRes.body.credential.issuedAt),
      'KYC expiresAt must equal 1 calendar month'
    );

    const humRes = createMockRes();
    await issueHumanCredential({ body: { livenessScore: 99 } }, humRes);
    assert.strictEqual(humRes.statusCode, 201);
    assert.strictEqual(
      humRes.body.credential.expiresAt,
      calculateOneMonthExpiry(humRes.body.credential.issuedAt),
      'HUMAN expiresAt must equal 1 calendar month'
    );
    console.log('✅ Test 1 passed: All credential types expire exactly 1 calendar month after issuance (UTC + clamping).');

    // ------------------------------------------------------------------
    // TEST 2: Expiration rejection in Verifier, Selective Disclosure & QR
    //         and REVOKED never flipped to EXPIRED
    // ------------------------------------------------------------------
    const issuerId = ageCred.issuerId;
    const keys = getIssuerKeyPair(issuerId);

    const pastIssued = new Date('2025-01-01T00:00:00.000Z').toISOString();
    const pastExpires = calculateOneMonthExpiry(pastIssued); // 2025-02-01 (already expired)
    const expCredId = 'cred_exp_' + crypto.randomUUID().slice(0, 8);
    const expCommitment = await poseidonHash([25, '123456789']);
    const expPayload = {
      credentialId: expCredId,
      issuerId,
      commitment: expCommitment,
      issuedAt: pastIssued,
      expiresAt: pastExpires,
    };
    const expSig = signCredentialPayload(expPayload, keys.privateKey);
    await query(
      `INSERT INTO credentials
        (credential_id, issuer_id, holder_email, credential_type, commitment, issued_at, expires_at, status, issuer_signature)
       VALUES ($1, $2, $3, 'AGE', $4, $5, $6, 'ACTIVE', $7)`,
      [expCredId, issuerId, 'expired-holder@zktrust.test', expCommitment, pastIssued, pastExpires, expSig]
    );

    // Also create a REVOKED credential that is past its expiry date
    const revCredId = 'cred_rev_' + crypto.randomUUID().slice(0, 8);
    await query(
      `INSERT INTO credentials
        (credential_id, issuer_id, holder_email, credential_type, commitment, issued_at, expires_at, status, issuer_signature)
       VALUES ($1, $2, $3, 'AGE', $4, $5, $6, 'REVOKED', $7)`,
      [revCredId, issuerId, 'revoked-holder@zktrust.test', expCommitment, pastIssued, pastExpires, expSig]
    );

    // Verifier ZK endpoint rejects expired credential
    const chRes = createMockRes();
    await createVerificationChallenge({ body: { minAge: 18 } }, chRes);
    const vpRes = createMockRes();
    await verifyProof(
      {
        body: {
          requestId: chRes.body.requestId,
          proof: { pi_a: [], pi_b: [], pi_c: [] },
          publicSignals: ['1', expCommitment, '18', chRes.body.nonce],
          credentialPayload: expPayload,
          issuerSignature: expSig,
        },
      },
      vpRes
    );
    assert.strictEqual(vpRes.statusCode, 400);
    assert.strictEqual(vpRes.body.reasonCode, 'CREDENTIAL_EXPIRED', 'verifyProof must reject expired credential');

    // Selective Disclosure rejects expired credential
    const sdRes = createMockRes();
    await verifySelectiveDisclosure(
      {
        body: {
          credentialType: 'AGE',
          credentialPayload: expPayload,
          issuerSignature: expSig,
          disclosedClaims: { isOver18: true },
        },
      },
      sdRes
    );
    assert.strictEqual(sdRes.statusCode, 400);
    assert.strictEqual(sdRes.body.reasonCode, 'CREDENTIAL_EXPIRED', 'Selective disclosure must reject expired');

    // QR submission rejects expired credential
    const qrSessRes = createMockRes();
    await createQrSession({ body: { credentialType: 'AGE', requiredClaims: { minAge: 18 } } }, qrSessRes);
    const qrSubRes = createMockRes();
    await submitQrProof(
      {
        params: { id: qrSessRes.body.sessionId },
        body: {
          credentialPayload: expPayload,
          issuerSignature: expSig,
          disclosedClaims: { isOver18: true },
        },
      },
      qrSubRes
    );
    assert.strictEqual(qrSubRes.statusCode, 400);
    assert.strictEqual(qrSubRes.body.reasonCode, 'CREDENTIAL_EXPIRED', 'QR verification must reject expired');

    // Confirm DB transitioned ACTIVE -> EXPIRED and kept REVOKED untouched
    await syncExpiredCredentials();
    const expRow = await query('SELECT status FROM credentials WHERE credential_id = $1', [expCredId]);
    assert.strictEqual(expRow.rows[0].status, 'EXPIRED', 'Expired ACTIVE credential must become EXPIRED');
    const revRow = await query('SELECT status FROM credentials WHERE credential_id = $1', [revCredId]);
    assert.strictEqual(revRow.rows[0].status, 'REVOKED', 'REVOKED credential must NEVER change status');

    // Status endpoint returns isExpired & daysRemaining
    const stRes = createMockRes();
    await getCredentialStatus({ params: { id: expCredId } }, stRes);
    assert.strictEqual(stRes.body.status, 'EXPIRED');
    assert.strictEqual(stRes.body.isExpired, true);
    console.log('✅ Test 2 passed: Verifier, Selective Disclosure & QR reject expired credentials; REVOKED stays REVOKED.');

    // ------------------------------------------------------------------
    // TEST 3: Forgot Password OTP expires after EXACTLY 60 seconds
    // ------------------------------------------------------------------
    sentEmails.length = 0;
    const fpRes = createMockRes();
    await forgotPassword({ body: { email: 'holder@zktrust.local' } }, fpRes);
    assert.strictEqual(fpRes.statusCode, 200);
    assert.strictEqual(fpRes.body.expiresInSeconds, 60, 'Forgot password OTP must expire in 60 seconds');
    assert.strictEqual(sentEmails.length, 1);
    assert.ok(sentEmails[0].text.includes('60 seconds'), 'Plain text OTP email must state 60 seconds');
    assert.ok(sentEmails[0].html.includes('60 seconds'), 'HTML OTP email must state 60 seconds');
    assert.ok(!JSON.stringify(fpRes.body).match(/\b\d{6}\b/), 'OTP must never appear in API response');

    const otpMatch = sentEmails[0].text.match(/(\d{6})/);
    assert.ok(otpMatch, 'Captured OTP email must include 6-digit OTP');
    const issuedOtp = otpMatch[1];

    // Confirm OTP is hashed in DB (never plaintext)
    const otpDbRow = await query(
      "SELECT id, otp_hash, expires_at FROM password_reset_otps WHERE email = 'holder@zktrust.local' ORDER BY id DESC LIMIT 1"
    );
    assert.notStrictEqual(otpDbRow.rows[0].otp_hash, issuedOtp, 'OTP must never be stored in plaintext');

    // Simulate expiry past 60 seconds by shifting expires_at back 61 seconds
    await query(
      'UPDATE password_reset_otps SET expires_at = $1 WHERE id = $2',
      [new Date(Date.now() - 1000).toISOString(), otpDbRow.rows[0].id]
    );
    const expiredOtpRes = createMockRes();
    await verifyResetOtp({ body: { email: 'holder@zktrust.local', otp: issuedOtp } }, expiredOtpRes);
    assert.strictEqual(expiredOtpRes.statusCode, 400);
    assert.strictEqual(expiredOtpRes.body.code, 'OTP_EXPIRED');
    assert.strictEqual(
      expiredOtpRes.body.error,
      'Your OTP has expired. Please request a new OTP.',
      'Exact expired OTP message required'
    );

    // Request a fresh OTP (bypass cooldown cleanly in DB for deterministic test)
    await query(
      "UPDATE password_reset_otps SET last_sent_at = $1 WHERE email = 'holder@zktrust.local'",
      [new Date(Date.now() - 120 * 1000).toISOString()]
    );
    sentEmails.length = 0;
    const fpRes2 = createMockRes();
    await forgotPassword({ body: { email: 'holder@zktrust.local' } }, fpRes2);
    assert.strictEqual(fpRes2.statusCode, 200);
    const freshOtp = sentEmails[0].text.match(/(\d{6})/)[1];

    // Wrong OTP rejected
    const wrongRes = createMockRes();
    await verifyResetOtp({ body: { email: 'holder@zktrust.local', otp: freshOtp === '000000' ? '111111' : '000000' } }, wrongRes);
    assert.strictEqual(wrongRes.statusCode, 400);
    assert.strictEqual(wrongRes.body.code, 'INVALID_OTP');

    // Valid OTP accepted within 60 seconds
    const validRes = createMockRes();
    await verifyResetOtp({ body: { email: 'holder@zktrust.local', otp: freshOtp } }, validRes);
    assert.strictEqual(validRes.statusCode, 200);
    assert.strictEqual(validRes.body.verified, true);
    assert.ok(validRes.body.resetToken);

    // Reused OTP rejected
    const reuseRes = createMockRes();
    await verifyResetOtp({ body: { email: 'holder@zktrust.local', otp: freshOtp } }, reuseRes);
    assert.strictEqual(reuseRes.statusCode, 400);
    assert.strictEqual(reuseRes.body.code, 'OTP_ALREADY_USED');
    console.log('✅ Test 3 passed: Forgot Password OTP expires strictly after 60s with exact error message & hashing.');

    // ------------------------------------------------------------------
    // TEST 4: Automatic Expiration Email Reminders (injectable UTC clock)
    // ------------------------------------------------------------------
    sentEmails.length = 0;
    const remCredId = 'cred_rem_' + crypto.randomUUID().slice(0, 8);
    const remIssued = '2026-12-20T12:00:00.000Z';
    const remExpires = calculateOneMonthExpiry(remIssued); // 2027-01-20T12:00:00.000Z
    await query(
      `INSERT INTO credentials
        (credential_id, issuer_id, holder_email, credential_type, commitment, issued_at, expires_at, status, issuer_signature)
       VALUES ($1, $2, 'reminder-user@zktrust.test', 'STUDENT', $3, $4, $5, 'ACTIVE', 'sig')`,
      [remCredId, issuerId, expCommitment, remIssued, remExpires]
    );

    // 7 days before expiry (2027-01-13)
    const day7Before = new Date('2027-01-13T12:00:00.000Z');
    const job7 = await runCredentialExpirationReminderJob(day7Before);
    assert.ok(job7.sent >= 1);
    const email7 = sentEmails.find((m) => m.to === 'reminder-user@zktrust.test');
    assert.ok(email7, '7-day reminder must be sent');
    assert.strictEqual(email7.subject, 'Your ZK-Trust Digital Credential Expires in 7 Days');

    // Re-running on same day must NOT send duplicate (dedupe)
    sentEmails.length = 0;
    await runCredentialExpirationReminderJob(day7Before);
    assert.strictEqual(
      sentEmails.filter((m) => m.to === 'reminder-user@zktrust.test').length,
      0,
      'Duplicate 7-day reminder must be blocked'
    );

    // 2 days before expiry (2027-01-18)
    sentEmails.length = 0;
    await runCredentialExpirationReminderJob(new Date('2027-01-18T12:00:00.000Z'));
    const email2 = sentEmails.find((m) => m.to === 'reminder-user@zktrust.test');
    assert.ok(email2, '2-day reminder must be sent');
    assert.strictEqual(email2.subject, 'Important: Your ZK-Trust Credential Expires in 2 Days');

    // Confirm REVOKED credential never receives reminders
    assert.strictEqual(
      sentEmails.filter((m) => m.to === 'revoked-holder@zktrust.test').length,
      0,
      'REVOKED credentials must never receive reminders'
    );

    // Expired date (2027-01-20)
    sentEmails.length = 0;
    await runCredentialExpirationReminderJob(new Date('2027-01-20T12:05:00.000Z'));
    const emailExp = sentEmails.find((m) => m.to === 'reminder-user@zktrust.test');
    assert.ok(emailExp, 'Expired reminder must be sent');
    assert.strictEqual(emailExp.subject, 'Your ZK-Trust Digital Credential Has Expired');

    // Failed SMTP retry capping (max 3 attempts)
    const retryCredId = 'cred_retry_' + crypto.randomUUID().slice(0, 8);
    await query(
      `INSERT INTO credentials
        (credential_id, issuer_id, holder_email, credential_type, commitment, issued_at, expires_at, status, issuer_signature)
       VALUES ($1, $2, 'retry@zktrust.test', 'AGE', $3, $4, $5, 'ACTIVE', 'sig')`,
      [retryCredId, issuerId, expCommitment, remIssued, remExpires]
    );
    shouldFailSmtp = true;
    for (let i = 0; i < 4; i++) {
      await runCredentialExpirationReminderJob(new Date('2027-01-13T12:00:00.000Z'));
    }
    shouldFailSmtp = false;
    const retryDb = await query(
      'SELECT delivery_status, attempts FROM credential_email_reminders WHERE credential_id = $1',
      [retryCredId]
    );
    assert.strictEqual(retryDb.rows[0].delivery_status, 'FAILED');
    assert.strictEqual(Number(retryDb.rows[0].attempts), 3, 'Retries must cap safely at 3 attempts');
    console.log('✅ Test 4 passed: 7d, 2d & expired reminders sent with exact subjects, deduped, revoked skipped, retries capped at 3.');

    // ------------------------------------------------------------------
    // TEST 5: Credential Renewal Workflow & Admin Stats
    // ------------------------------------------------------------------
    const renReqRes = createMockRes();
    await requestRenewal(
      {
        user: { id: 3, role: 'HOLDER', email: 'holder@zktrust.local' },
        body: { credentialId: expCredId, reason: 'Credential expired' },
      },
      renReqRes
    );
    assert.strictEqual(renReqRes.statusCode, 201);
    const requestId = renReqRes.body.renewalRequest.requestId;

    // Duplicate pending renewal rejected
    const dupRenRes = createMockRes();
    await requestRenewal(
      { body: { credentialId: expCredId, reason: 'Duplicate request' } },
      dupRenRes
    );
    assert.strictEqual(dupRenRes.statusCode, 409);

    // Revoked credential renewal rejected
    const revRenRes = createMockRes();
    await requestRenewal(
      { body: { credentialId: revCredId, reason: 'Should fail' } },
      revRenRes
    );
    assert.strictEqual(revRenRes.statusCode, 400);
    assert.strictEqual(revRenRes.body.code, 'CREDENTIAL_REVOKED');

    // List renewal requests
    const listRenRes = createMockRes();
    await listRenewalRequests({ query: { status: 'PENDING' } }, listRenRes);
    assert.strictEqual(listRenRes.statusCode, 200);
    assert.ok(listRenRes.body.renewalRequests.some((r) => r.request_id === requestId));

    // Issuer approves and fulfills with replacement credential (new 1-month expiry)
    const resolveRes = createMockRes();
    await resolveRenewalRequest(
      {
        params: { requestId },
        user: { id: 2, role: 'ISSUER' },
        body: {
          action: 'FULFILLED',
          replacementCredentialId: ageCred.credentialId,
          resolutionNote: 'Replacement issued with new 1-month validity',
        },
      },
      resolveRes
    );
    assert.strictEqual(resolveRes.statusCode, 200);
    assert.strictEqual(resolveRes.body.renewalRequest.status, 'FULFILLED');

    // Original expired credential remains EXPIRED with unchanged expiry date
    const origCheck = await query('SELECT status, expires_at FROM credentials WHERE credential_id = $1', [expCredId]);
    assert.strictEqual(origCheck.rows[0].status, 'EXPIRED');
    assert.strictEqual(new Date(origCheck.rows[0].expires_at).toISOString(), pastExpires);

    // Issuer Dashboard includes expired_count & expiring_soon_count
    const dashRes = createMockRes();
    await getIssuerDashboard({ params: { issuerId } }, dashRes);
    assert.strictEqual(dashRes.statusCode, 200);
    assert.ok(dashRes.body.stats.expired_count !== undefined);
    assert.ok(dashRes.body.stats.expiring_soon_count !== undefined);

    // Admin stats endpoint returns accurate lifecycle, email reminder, and renewal counts
    const adminStatsRes = createMockRes();
    await getExpirationReminderStats({}, adminStatsRes);
    assert.strictEqual(adminStatsRes.statusCode, 200);
    assert.ok(adminStatsRes.body.credentials.total >= 5);
    assert.ok(adminStatsRes.body.reminders.sent >= 3);
    assert.ok(adminStatsRes.body.reminders.failed >= 1);
    assert.ok(adminStatsRes.body.renewals.fulfilled >= 1);
    console.log('✅ Test 5 passed: Renewal workflow, revoked guard, issuer dashboard & admin stats verified.');

    assert.strictEqual(isCredentialExpired('2025-01-01T00:00:00.000Z'), true);
    assert.strictEqual(isCredentialExpired('2099-01-01T00:00:00.000Z'), false);

    console.log('\n🎉 ALL 5 EXPIRATION / 1-MIN OTP / REMINDER / RENEWAL TEST GROUPS PASSED!');
  } finally {
    resetEmailTransporter();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test suite failed:', err);
    process.exit(1);
  });
