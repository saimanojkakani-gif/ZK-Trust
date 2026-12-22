import { query } from '../db/index.js';
import { config } from '../config/index.js';
import {
  validateEmailFormat,
  validateDomainFormat,
  checkInstitutionalDomainMatch,
  checkDuplicateRegistrarEmail,
  validateDomainDns,
  generateOtp,
  generateOtpSalt,
  hashOtp,
  verifyOtpHash,
  generateVerificationToken,
  hashVerificationToken,
} from '../services/emailValidationService.js';
import { getEmailConfigStatus, sendOtpEmail, sendVerificationStatusEmail } from '../services/emailService.js';

/**
 * Resolves the recipient email strictly from the authenticated user's DB account.
 * NEVER trusts an email address passed from the frontend as user identity.
 */
async function resolveAuthenticatedRecipientEmail(req) {
  if (!req.user?.id) return null;
  try {
    const userRes = await query('SELECT email FROM users WHERE id = $1 LIMIT 1', [parseInt(req.user.id, 10)]);
    const dbEmail = userRes.rows[0]?.email;
    return dbEmail ? String(dbEmail).trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Sends a deduplicated status notification email and logs delivery status without sensitive data.
 * Never throws; email failures never flip OTP verification outcomes.
 */
async function dispatchStatusNotification({
  req,
  record,
  status, // 'VERIFIED' | 'FAILED' | 'REJECTED'
  notificationKey,
  universityName,
  registrarEmail,
  reason,
  timestamp,
}) {
  // Duplicate notification prevention for already-notified completed events
  if (
    record &&
    record.status_notification_sent === true &&
    record.status_notification_key === notificationKey
  ) {
    return {
      sent: false,
      duplicatePrevented: true,
      status,
      reason: 'Notification already sent for this completed verification event.',
    };
  }

  const recipient = await resolveAuthenticatedRecipientEmail(req);
  if (!recipient) {
    return {
      sent: false,
      skipped: true,
      status,
      reason: 'No authenticated user session email available for notification.',
    };
  }

  const resolvedUniversity = universityName || record?.university_name || 'University Institution';
  const delivery = await sendVerificationStatusEmail({
    to: recipient,
    status,
    universityName: resolvedUniversity,
    registrarEmail,
    timestamp,
    reason,
  });

  // Mark notification sent on this record when delivery succeeds (or lock terminal key)
  if (record?.id && delivery.sent) {
    try {
      await query(
        `UPDATE email_otp_verifications
         SET status_notification_sent = true,
             status_notification_key = $1
         WHERE id = $2`,
        [notificationKey, record.id]
      );
    } catch {
      // Non-fatal
    }
  }

  // Safe audit/console log (NO OTP, NO passwords, NO tokens)
  console.log(
    `[Email Notification] status=${status} sent=${Boolean(delivery.sent)} key=${notificationKey}` +
      (delivery.code ? ` code=${delivery.code}` : '')
  );

  return {
    sent: Boolean(delivery.sent),
    recipient: delivery.sent ? recipient : null,
    status,
    ...(delivery.code ? { code: delivery.code } : {}),
    ...(delivery.error ? { error: delivery.error } : {}),
  };
}

/**
 * Shared preliminary validator for check & send-otp flows.
 */
async function runPreliminaryEmailChecks(rawEmail, rawOfficialDomain) {
  const emailCheck = validateEmailFormat(rawEmail);
  if (!emailCheck.valid) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_EMAIL_FORMAT',
      error: emailCheck.error,
      checks: {
        formatValid: false,
        notDuplicate: null,
        domainMatch: null,
        dnsMxValid: null,
      },
    };
  }

  let normalizedOfficialDomain = '';
  if (rawOfficialDomain !== undefined && rawOfficialDomain !== null && String(rawOfficialDomain).trim() !== '') {
    const domFormat = validateDomainFormat(rawOfficialDomain);
    if (!domFormat.valid) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_INSTITUTIONAL_DOMAIN',
        error: `Official institutional domain is invalid: ${domFormat.error}`,
        checks: {
          formatValid: true,
          notDuplicate: null,
          domainMatch: false,
          dnsMxValid: null,
        },
      };
    }
    normalizedOfficialDomain = domFormat.domain;
  } else {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_INSTITUTIONAL_DOMAIN',
      error: 'Official institutional domain is required before verifying the registrar email.',
      checks: {
        formatValid: true,
        notDuplicate: null,
        domainMatch: false,
        dnsMxValid: null,
      },
    };
  }

  // Case-insensitive duplicate detection
  const duplicateCheck = await checkDuplicateRegistrarEmail(emailCheck.normalizedEmail);
  if (duplicateCheck.isDuplicate) {
    return {
      ok: false,
      status: 409,
      code: 'DUPLICATE_EMAIL',
      error: duplicateCheck.message,
      checks: {
        formatValid: true,
        notDuplicate: false,
        domainMatch: null,
        dnsMxValid: null,
      },
    };
  }

  // Institutional domain matching policy
  const matchCheck = checkInstitutionalDomainMatch(emailCheck.domain, normalizedOfficialDomain);
  if (!matchCheck.matched) {
    return {
      ok: false,
      status: 400,
      code: 'DOMAIN_MISMATCH',
      error: matchCheck.warning,
      checks: {
        formatValid: true,
        notDuplicate: true,
        domainMatch: false,
        domainMatchType: matchCheck.matchType,
        dnsMxValid: null,
      },
      normalizedEmail: emailCheck.normalizedEmail,
      emailDomain: emailCheck.domain,
      officialDomain: normalizedOfficialDomain,
    };
  }

  // DNS / MX validation
  const dnsCheck = await validateDomainDns(emailCheck.domain);
  if (!dnsCheck.valid) {
    return {
      ok: false,
      status: dnsCheck.transientError ? 503 : 400,
      code: dnsCheck.transientError ? 'DNS_LOOKUP_UNAVAILABLE' : 'INVALID_EMAIL_DOMAIN',
      error: dnsCheck.error,
      checks: {
        formatValid: true,
        notDuplicate: true,
        domainMatch: true,
        domainMatchType: matchCheck.matchType,
        dnsMxValid: false,
        mxRecordCount: 0,
      },
      normalizedEmail: emailCheck.normalizedEmail,
      emailDomain: emailCheck.domain,
      officialDomain: normalizedOfficialDomain,
    };
  }

  return {
    ok: true,
    normalizedEmail: emailCheck.normalizedEmail,
    emailDomain: emailCheck.domain,
    officialDomain: normalizedOfficialDomain,
    checks: {
      formatValid: true,
      notDuplicate: true,
      domainMatch: true,
      domainMatchType: matchCheck.matchType,
      dnsMxValid: true,
      mxRecordCount: dnsCheck.mxRecordCount,
    },
  };
}

/**
 * POST /api/issuer/email/check
 * Runs format validation, duplicate check, institutional domain match, and DNS/MX verification.
 */
export async function checkUniversityEmail(req, res) {
  try {
    const { email, officialDomain } = req.body || {};
    const result = await runPreliminaryEmailChecks(email, officialDomain);
    const emailConfig = getEmailConfigStatus();

    if (!result.ok) {
      return res.status(result.status).json({
        valid: false,
        available: result.checks?.notDuplicate ?? null,
        code: result.code,
        error: result.error,
        checks: result.checks,
        emailDomain: result.emailDomain || null,
        officialDomain: result.officialDomain || null,
        emailDeliveryConfigured: emailConfig.configured,
      });
    }

    return res.json({
      valid: true,
      available: true,
      normalizedEmail: result.normalizedEmail,
      emailDomain: result.emailDomain,
      officialDomain: result.officialDomain,
      checks: result.checks,
      emailDeliveryConfigured: emailConfig.configured,
      missingEmailConfigFields: emailConfig.configured ? [] : emailConfig.missingFields,
      note: 'Email syntax, uniqueness, institutional domain match, and MX records passed. MX records confirm mail routing only—not mailbox existence. Verify ownership with an OTP.',
    });
  } catch (err) {
    console.error('University email check error:', err.message);
    return res.status(500).json({ error: `Failed to validate email: ${err.message}` });
  }
}

/**
 * POST /api/issuer/email/send-otp
 * Sends a cryptographically secure 6-digit OTP to the registrar email via SMTP.
 * Never returns or logs the OTP value. Never simulates delivery if SMTP is unconfigured.
 */
export async function sendUniversityEmailOtp(req, res) {
  try {
    const { email, officialDomain, universityName } = req.body || {};

    // 1. Re-run all preliminary checks server-side (prevent frontend bypass)
    const preliminary = await runPreliminaryEmailChecks(email, officialDomain);
    if (!preliminary.ok) {
      return res.status(preliminary.status).json({
        sent: false,
        code: preliminary.code,
        error: preliminary.error,
        checks: preliminary.checks,
      });
    }

    const { normalizedEmail, officialDomain: normalizedOfficialDomain } = preliminary;

    // 2. Enforce resend cooldown (default 60s)
    const cooldownMs = config.otp.resendCooldownSeconds * 1000;
    const recentRes = await query(
      `SELECT id, last_sent_at
       FROM email_otp_verifications
       WHERE email = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [normalizedEmail]
    );

    if (recentRes.rows.length > 0) {
      const lastSent = new Date(recentRes.rows[0].last_sent_at).getTime();
      const elapsed = Date.now() - lastSent;
      if (elapsed < cooldownMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
        if (typeof res.set === 'function') {
          res.set('Retry-After', String(retryAfterSeconds));
        }
        return res.status(429).json({
          sent: false,
          code: 'OTP_COOLDOWN',
          error: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
          retryAfterSeconds,
        });
      }
    }

    // 3. Enforce per-email rolling window OTP request cap
    const windowStart = new Date(Date.now() - config.otp.rateLimitWindowSeconds * 1000).toISOString();
    const countRes = await query(
      `SELECT COUNT(*) AS request_count
       FROM email_otp_verifications
       WHERE email = $1 AND created_at >= $2`,
      [normalizedEmail, windowStart]
    );
    const requestCount = parseInt(countRes.rows[0]?.request_count || '0', 10);
    if (requestCount >= config.otp.rateLimitMaxRequests) {
      return res.status(429).json({
        sent: false,
        code: 'OTP_RATE_LIMITED',
        error: `Maximum OTP request limit (${config.otp.rateLimitMaxRequests} per ${Math.round(
          config.otp.rateLimitWindowSeconds / 60
        )} minutes) reached for this email. Please try again later.`,
      });
    }

    // 4. Verify SMTP email delivery is actually configured (NO simulation fallback)
    const emailConfig = getEmailConfigStatus();
    if (!emailConfig.configured) {
      return res.status(503).json({
        sent: false,
        code: 'EMAIL_NOT_CONFIGURED',
        error: `Email delivery is not configured on the server. Missing: ${emailConfig.missingFields.join(
          ', '
        )}. Configure SMTP environment variables in backend/.env to enable real OTP delivery.`,
        missingFields: emailConfig.missingFields,
      });
    }

    // 5. Generate CSPRNG OTP and hash with per-OTP salt (scrypt)
    const otp = generateOtp(6);
    const salt = generateOtpSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = new Date(Date.now() + config.otp.expirySeconds * 1000).toISOString();
    const expiresInMinutes = Math.max(1, Math.round(config.otp.expirySeconds / 60));

    // 6. Send email via SMTP BEFORE storing/invalidating previous OTP so transient failures don't lock the user
    await sendOtpEmail({
      to: normalizedEmail,
      otp,
      expiresInMinutes,
      universityName: universityName ? String(universityName).trim() : '',
    });

    // 7. Invalidate previous active OTPs for this email (prevent reuse of older OTPs)
    await query(
      `UPDATE email_otp_verifications
       SET is_consumed = true
       WHERE email = $1 AND is_consumed = false`,
      [normalizedEmail]
    );

    // 8. Persist hashed OTP record (NEVER plaintext)
    await query(
      `INSERT INTO email_otp_verifications
        (email, institutional_domain, university_name, otp_hash, otp_salt, expires_at, attempts, max_attempts, is_consumed, verification_status, status_notification_sent, last_sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, false, 'PENDING', false, CURRENT_TIMESTAMP)`,
      [
        normalizedEmail,
        normalizedOfficialDomain,
        universityName ? String(universityName).trim().slice(0, 255) : null,
        otpHash,
        salt,
        expiresAt,
        config.otp.maxAttempts,
      ]
    );

    return res.json({
      sent: true,
      message: `Verification OTP has been sent to ${normalizedEmail}. Please check your inbox.`,
      normalizedEmail,
      institutionalDomain: normalizedOfficialDomain,
      expiresAt,
      expiresInSeconds: config.otp.expirySeconds,
      resendCooldownSeconds: config.otp.resendCooldownSeconds,
      maxAttempts: config.otp.maxAttempts,
    });
  } catch (err) {
    if (err.code === 'EMAIL_NOT_CONFIGURED') {
      return res.status(503).json({
        sent: false,
        code: 'EMAIL_NOT_CONFIGURED',
        error: err.message,
        missingFields: err.missingFields || [],
      });
    }
    if (err.code === 'EMAIL_DELIVERY_FAILED') {
      return res.status(502).json({
        sent: false,
        code: 'EMAIL_DELIVERY_FAILED',
        error: err.message,
      });
    }
    console.error('Send OTP error:', err.message);
    return res.status(500).json({ sent: false, error: `Failed to send verification OTP: ${err.message}` });
  }
}

/**
 * POST /api/issuer/email/verify-otp
 * Verifies the user-submitted OTP against the stored scrypt hash.
 * Enforces expiry, attempt limits, institutional domain consistency, and single-use consumption.
 */
export async function verifyUniversityEmailOtp(req, res) {
  try {
    const { email, otp, officialDomain, universityName, rejected = false, rejectionReason = '' } = req.body || {};

    const emailCheck = validateEmailFormat(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ verified: false, status: 'FAILED', code: 'INVALID_EMAIL_FORMAT', error: emailCheck.error });
    }

    const normalizedEmail = emailCheck.normalizedEmail;

    // Fetch latest OTP record for this email
    const result = await query(
      `SELECT id, email, institutional_domain, university_name, otp_hash, otp_salt, expires_at,
              attempts, max_attempts, is_consumed, verification_status, status_notification_sent,
              status_notification_key, verified_at
       FROM email_otp_verifications
       WHERE email = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [normalizedEmail]
    );

    // Handle explicit verification rejection
    if (rejected === true) {
      const record = result.rows[0] || null;
      const nowIso = new Date().toISOString();
      const reasonText =
        rejectionReason && String(rejectionReason).trim()
          ? String(rejectionReason).trim().slice(0, 250)
          : 'University registrar email verification was explicitly rejected.';

      if (record) {
        if (record.verification_status === 'REJECTED' && record.status_notification_sent) {
          const dupNote = await dispatchStatusNotification({
            req,
            record,
            status: 'REJECTED',
            notificationKey: 'REJECTED',
            universityName,
            registrarEmail: normalizedEmail,
            reason: reasonText,
            timestamp: nowIso,
          });
          return res.status(400).json({
            verified: false,
            status: 'REJECTED',
            code: 'VERIFICATION_REJECTED',
            error: reasonText,
            statusNotification: dupNote,
          });
        }

        await query(
          `UPDATE email_otp_verifications
           SET is_consumed = true, verification_status = 'REJECTED'
           WHERE id = $1`,
          [record.id]
        );
      }

      const statusNotification = await dispatchStatusNotification({
        req,
        record,
        status: 'REJECTED',
        notificationKey: 'REJECTED',
        universityName,
        registrarEmail: normalizedEmail,
        reason: reasonText,
        timestamp: nowIso,
      });

      return res.status(400).json({
        verified: false,
        status: 'REJECTED',
        code: 'VERIFICATION_REJECTED',
        error: reasonText,
        statusNotification,
      });
    }

    const cleanOtp = typeof otp === 'string' || typeof otp === 'number' ? String(otp).trim() : '';
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        code: 'INVALID_OTP_FORMAT',
        error: 'OTP must be a 6-digit numeric code.',
      });
    }

    if (result.rows.length === 0) {
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        code: 'OTP_NOT_FOUND',
        error: 'No verification OTP found for this email address. Please request a new OTP.',
      });
    }

    const record = result.rows[0];
    const nowIso = new Date().toISOString();

    // Prevent OTP reuse & prevent duplicate notifications for already-completed events
    if (record.is_consumed || record.verified_at) {
      const terminalKey = record.verified_at
        ? 'VERIFIED'
        : record.verification_status === 'REJECTED'
        ? 'REJECTED'
        : record.status_notification_key || 'OTP_ALREADY_USED';

      const statusNotification = {
        sent: false,
        duplicatePrevented: true,
        status: record.verified_at ? 'VERIFIED' : record.verification_status || 'FAILED',
        reason: 'Notification already handled for this completed verification event.',
      };

      return res.status(400).json({
        verified: false,
        status: record.verification_status === 'REJECTED' ? 'REJECTED' : 'FAILED',
        code: 'OTP_ALREADY_USED',
        error: 'This OTP has already been used or invalidated. Please request a new OTP.',
        statusNotification,
      });
    }

    // Ensure official institutional domain wasn't swapped after sending OTP
    if (officialDomain !== undefined && officialDomain !== null && String(officialDomain).trim() !== '') {
      const domCheck = validateDomainFormat(officialDomain);
      if (!domCheck.valid || domCheck.domain !== record.institutional_domain) {
        const reason = 'Institutional domain does not match the domain for which this OTP was issued. Please request a new OTP.';
        await query(`UPDATE email_otp_verifications SET verification_status = 'FAILED' WHERE id = $1`, [record.id]);
        const statusNotification = await dispatchStatusNotification({
          req,
          record,
          status: 'FAILED',
          notificationKey: 'DOMAIN_CHANGED',
          universityName,
          registrarEmail: normalizedEmail,
          reason,
          timestamp: nowIso,
        });
        return res.status(400).json({
          verified: false,
          status: 'FAILED',
          code: 'DOMAIN_CHANGED',
          error: reason,
          statusNotification,
        });
      }
    }

    // Check expiration
    if (new Date(record.expires_at).getTime() < Date.now()) {
      const reason = 'This OTP has expired (5-minute validity window). Please request a new OTP.';
      await query(
        `UPDATE email_otp_verifications SET is_consumed = true, verification_status = 'FAILED' WHERE id = $1`,
        [record.id]
      );
      const statusNotification = await dispatchStatusNotification({
        req,
        record,
        status: 'FAILED',
        notificationKey: 'OTP_EXPIRED',
        universityName,
        registrarEmail: normalizedEmail,
        reason,
        timestamp: nowIso,
      });
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        code: 'OTP_EXPIRED',
        error: reason,
        statusNotification,
      });
    }

    // Check max attempts
    if (record.attempts >= record.max_attempts) {
      const reason = 'Maximum incorrect OTP attempts exceeded. Please request a new OTP.';
      await query(
        `UPDATE email_otp_verifications SET is_consumed = true, verification_status = 'FAILED' WHERE id = $1`,
        [record.id]
      );
      const statusNotification = await dispatchStatusNotification({
        req,
        record,
        status: 'FAILED',
        notificationKey: 'OTP_MAX_ATTEMPTS',
        universityName,
        registrarEmail: normalizedEmail,
        reason,
        timestamp: nowIso,
      });
      return res.status(429).json({
        verified: false,
        status: 'FAILED',
        code: 'OTP_MAX_ATTEMPTS',
        error: reason,
        attemptsRemaining: 0,
        statusNotification,
      });
    }

    // Verify OTP hash using timing-safe comparison
    const isMatch = verifyOtpHash(cleanOtp, record.otp_salt, record.otp_hash);

    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      const locked = nextAttempts >= record.max_attempts;
      await query(
        `UPDATE email_otp_verifications
         SET attempts = $1, is_consumed = $2, verification_status = 'FAILED'
         WHERE id = $3`,
        [nextAttempts, locked, record.id]
      );

      if (locked) {
        const reason = 'Incorrect OTP. Maximum verification attempts reached. Please request a new OTP.';
        const statusNotification = await dispatchStatusNotification({
          req,
          record,
          status: 'FAILED',
          notificationKey: 'OTP_MAX_ATTEMPTS',
          universityName,
          registrarEmail: normalizedEmail,
          reason,
          timestamp: nowIso,
        });
        return res.status(429).json({
          verified: false,
          status: 'FAILED',
          code: 'OTP_MAX_ATTEMPTS',
          error: reason,
          attemptsRemaining: 0,
          statusNotification,
        });
      }

      const attemptsRemaining = record.max_attempts - nextAttempts;
      const reason = `Incorrect OTP code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`;
      const statusNotification = await dispatchStatusNotification({
        req,
        record,
        status: 'FAILED',
        notificationKey: `INVALID_OTP_${nextAttempts}`,
        universityName,
        registrarEmail: normalizedEmail,
        reason,
        timestamp: nowIso,
      });
      return res.status(400).json({
        verified: false,
        status: 'FAILED',
        code: 'INVALID_OTP',
        error: reason,
        attemptsRemaining,
        statusNotification,
      });
    }

    // Success: issue single-use cryptographic verification token (only hash stored in DB)
    const verificationToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(verificationToken);
    const verifiedAt = new Date().toISOString();
    const tokenExpiresAt = new Date(
      Date.now() + config.otp.verificationTokenTtlSeconds * 1000
    ).toISOString();

    await query(
      `UPDATE email_otp_verifications
       SET is_consumed = true,
           verification_status = 'VERIFIED',
           verified_at = $1,
           verification_token_hash = $2,
           token_expires_at = $3,
           token_consumed = false
       WHERE id = $4`,
      [verifiedAt, tokenHash, tokenExpiresAt, record.id]
    );

    // Send success status notification (SMTP failure NEVER turns a valid OTP into a failure!)
    const statusNotification = await dispatchStatusNotification({
      req,
      record,
      status: 'VERIFIED',
      notificationKey: 'VERIFIED',
      universityName,
      registrarEmail: normalizedEmail,
      reason: 'University registrar email verification completed successfully.',
      timestamp: verifiedAt,
    });

    return res.json({
      verified: true,
      status: 'VERIFIED',
      message: 'Email Verified Successfully.',
      normalizedEmail,
      institutionalDomain: record.institutional_domain,
      verifiedAt,
      verificationToken,
      tokenExpiresAt,
      statusNotification,
    });
  } catch (err) {
    console.error('Verify OTP error:', err.message);
    return res.status(500).json({ verified: false, error: `Failed to verify OTP: ${err.message}` });
  }
}
