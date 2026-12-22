import { query } from '../db/index.js';
import { config } from '../config/index.js';
import { hashPassword, logAdminAction } from '../services/authService.js';
import {
  validateEmailFormat,
  generateOtp,
  generateOtpSalt,
  hashOtp,
  verifyOtpHash,
  generateVerificationToken,
  hashVerificationToken,
} from '../services/emailValidationService.js';
import { getEmailConfigStatus, sendPasswordResetOtpEmail } from '../services/emailService.js';

const GENERIC_FORGOT_MESSAGE =
  'If an active account exists for this email address, a 6-digit password recovery code has been sent.';

const RESET_OTP_EXPIRY_SECONDS = 60; // Strict 1-minute (60-second) OTP validity
const RESET_OTP_MAX_ATTEMPTS = 5;
const RESET_COOLDOWN_SECONDS = 60;
const RESET_TOKEN_TTL_SECONDS = 900; // 15-minute single-use reset token

/**
 * Validates strong password policy for password resets.
 */
export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return { valid: false, error: 'Password must be between 8 and 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, error: 'Password must include at least one lowercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, error: 'Password must include at least one number.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, error: 'Password must include at least one special character.' };
  }
  return { valid: true, error: null };
}

/**
 * POST /api/auth/forgot-password
 * Sends a 6-digit password recovery OTP to a registered user (ADMIN, ISSUER, HOLDER, VERIFIER).
 * Never reveals whether an email exists in the database and never logs/returns OTP values.
 */
export async function forgotPassword(req, res) {
  try {
    const emailCheck = validateEmailFormat(req.body?.email);
    if (!emailCheck.valid) {
      return res.status(400).json({
        code: 'INVALID_EMAIL_FORMAT',
        error: emailCheck.error,
      });
    }

    const normalizedEmail = emailCheck.normalizedEmail;

    // Check SMTP configuration BEFORE user lookup to prevent account enumeration when unconfigured
    const emailConfig = getEmailConfigStatus();
    if (!emailConfig.configured) {
      return res.status(503).json({
        code: 'EMAIL_NOT_CONFIGURED',
        error: `Email delivery is not configured on the server. Missing: ${emailConfig.missingFields.join(
          ', '
        )}. Configure SMTP credentials in backend/.env.`,
        missingFields: emailConfig.missingFields,
      });
    }

    // Check per-email resend cooldown using password_reset_otps (applies even if user doesn't exist? Only check existing records cleanly)
    const cooldownMs = RESET_COOLDOWN_SECONDS * 1000;
    const recentRes = await query(
      `SELECT id, last_sent_at
       FROM password_reset_otps
       WHERE email = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [normalizedEmail]
    );
    if (recentRes.rows.length > 0) {
      const elapsed = Date.now() - new Date(recentRes.rows[0].last_sent_at).getTime();
      if (elapsed < cooldownMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
        if (typeof res.set === 'function') res.set('Retry-After', String(retryAfterSeconds));
        return res.status(429).json({
          code: 'OTP_COOLDOWN',
          error: `Please wait ${retryAfterSeconds} seconds before requesting another recovery code.`,
          retryAfterSeconds,
        });
      }
    }

    // Look up active user across all four roles (ADMIN, ISSUER, HOLDER, VERIFIER)
    const userRes = await query(
      `SELECT id, username, email, role, is_active
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [normalizedEmail]
    );

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      // Never reveal whether email exists or is deactivated
      await logAdminAction({
        userRole: 'ANONYMOUS',
        action: 'PASSWORD_RESET_REQUESTED',
        resource: 'POST /api/auth/forgot-password',
        status: 'SUCCESS',
        details: 'Generic response returned',
      });
      return res.json({
        message: GENERIC_FORGOT_MESSAGE,
        expiresInSeconds: RESET_OTP_EXPIRY_SECONDS,
        resendCooldownSeconds: RESET_COOLDOWN_SECONDS,
      });
    }

    const user = userRes.rows[0];
    const otp = generateOtp(6);
    const salt = generateOtpSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = new Date(Date.now() + RESET_OTP_EXPIRY_SECONDS * 1000).toISOString();

    await sendPasswordResetOtpEmail({
      to: user.email,
      otp,
      expiresInMinutes: Math.round(RESET_OTP_EXPIRY_SECONDS / 60),
      username: user.username,
    });

    // Invalidate any older unconsumed OTPs for this user
    await query(
      `UPDATE password_reset_otps
       SET is_consumed = true
       WHERE user_id = $1 AND is_consumed = false`,
      [user.id]
    );

    await query(
      `INSERT INTO password_reset_otps
        (user_id, email, otp_hash, otp_salt, expires_at, attempts, max_attempts, is_consumed, last_sent_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, false, CURRENT_TIMESTAMP)`,
      [user.id, user.email.toLowerCase(), otpHash, salt, expiresAt, RESET_OTP_MAX_ATTEMPTS]
    );

    await logAdminAction({
      userId: user.id,
      userRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      resource: 'POST /api/auth/forgot-password',
      status: 'SUCCESS',
      details: { role: user.role },
    });

    return res.json({
      message: GENERIC_FORGOT_MESSAGE,
      expiresInSeconds: RESET_OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESET_COOLDOWN_SECONDS,
    });
  } catch (err) {
    if (err.code === 'EMAIL_NOT_CONFIGURED') {
      return res.status(503).json({ code: 'EMAIL_NOT_CONFIGURED', error: err.message });
    }
    if (err.code === 'EMAIL_DELIVERY_FAILED') {
      return res.status(502).json({ code: 'EMAIL_DELIVERY_FAILED', error: err.message });
    }
    console.error('Forgot password error:', err.message);
    return res.status(500).json({ error: 'Unable to process password reset request right now.' });
  }
}

/**
 * POST /api/auth/verify-reset-otp
 * Verifies the 6-digit password reset OTP and issues a single-use cryptographic reset token.
 */
export async function verifyResetOtp(req, res) {
  try {
    const emailCheck = validateEmailFormat(req.body?.email);
    if (!emailCheck.valid) {
      return res.status(400).json({ verified: false, code: 'INVALID_EMAIL_FORMAT', error: emailCheck.error });
    }

    const cleanOtp = typeof req.body?.otp === 'string' || typeof req.body?.otp === 'number'
      ? String(req.body.otp).trim()
      : '';
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        verified: false,
        code: 'INVALID_OTP_FORMAT',
        error: 'OTP must be a 6-digit numeric code.',
      });
    }

    const normalizedEmail = emailCheck.normalizedEmail;
    const result = await query(
      `SELECT id, user_id, email, otp_hash, otp_salt, expires_at, attempts, max_attempts, is_consumed, verified_at
       FROM password_reset_otps
       WHERE email = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [normalizedEmail]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({
        verified: false,
        code: 'INVALID_OTP',
        error: 'Invalid or expired OTP code. Please request a new code.',
      });
    }

    const record = result.rows[0];

    if (record.is_consumed || record.verified_at) {
      return res.status(400).json({
        verified: false,
        code: 'OTP_ALREADY_USED',
        error: 'This OTP has already been used or invalidated. Please request a new code.',
      });
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      await query('UPDATE password_reset_otps SET is_consumed = true WHERE id = $1', [record.id]);
      return res.status(400).json({
        verified: false,
        code: 'OTP_EXPIRED',
        error: 'Your OTP has expired. Please request a new OTP.',
      });
    }

    if (record.attempts >= record.max_attempts) {
      await query('UPDATE password_reset_otps SET is_consumed = true WHERE id = $1', [record.id]);
      return res.status(429).json({
        verified: false,
        code: 'OTP_MAX_ATTEMPTS',
        error: 'Maximum incorrect OTP attempts exceeded. Please request a new code.',
        attemptsRemaining: 0,
      });
    }

    const isMatch = verifyOtpHash(cleanOtp, record.otp_salt, record.otp_hash);
    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      const locked = nextAttempts >= record.max_attempts;
      await query(
        'UPDATE password_reset_otps SET attempts = $1, is_consumed = $2 WHERE id = $3',
        [nextAttempts, locked, record.id]
      );

      await logAdminAction({
        userId: record.user_id,
        userRole: 'USER',
        action: 'PASSWORD_RESET_OTP_FAILED',
        resource: 'POST /api/auth/verify-reset-otp',
        status: 'FAILURE',
        details: { attempts: nextAttempts, locked },
      });

      if (locked) {
        return res.status(429).json({
          verified: false,
          code: 'OTP_MAX_ATTEMPTS',
          error: 'Maximum incorrect OTP attempts reached. Please request a new code.',
          attemptsRemaining: 0,
        });
      }

      const attemptsRemaining = record.max_attempts - nextAttempts;
      return res.status(400).json({
        verified: false,
        code: 'INVALID_OTP',
        error: `Incorrect OTP code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`,
        attemptsRemaining,
      });
    }

    const resetToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(resetToken);
    const verifiedAt = new Date().toISOString();
    const tokenExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_SECONDS * 1000).toISOString();

    await query(
      `UPDATE password_reset_otps
       SET is_consumed = true,
           verified_at = $1,
           reset_token_hash = $2,
           reset_token_expires_at = $3,
           reset_token_consumed = false
       WHERE id = $4`,
      [verifiedAt, tokenHash, tokenExpiresAt, record.id]
    );

    await logAdminAction({
      userId: record.user_id,
      userRole: 'USER',
      action: 'PASSWORD_RESET_OTP_VERIFIED',
      resource: 'POST /api/auth/verify-reset-otp',
      status: 'SUCCESS',
      details: 'Reset token issued',
    });

    return res.json({
      verified: true,
      message: 'OTP verified successfully. You may now set a new password.',
      resetToken,
      tokenExpiresAt,
    });
  } catch (err) {
    console.error('Verify reset OTP error:', err.message);
    return res.status(500).json({ verified: false, error: 'Failed to verify password reset OTP.' });
  }
}

/**
 * POST /api/auth/reset-password
 * Resets the user's password using a valid single-use resetToken.
 * Increments users.token_version to immediately invalidate existing authenticated JWT sessions.
 * Never modifies the user's role.
 */
export async function resetPassword(req, res) {
  try {
    const emailCheck = validateEmailFormat(req.body?.email);
    if (!emailCheck.valid) {
      return res.status(400).json({ code: 'INVALID_EMAIL_FORMAT', error: emailCheck.error });
    }

    const { resetToken, newPassword, confirmPassword } = req.body || {};
    if (!resetToken || typeof resetToken !== 'string' || resetToken.trim().length < 16) {
      return res.status(401).json({
        code: 'INVALID_RESET_TOKEN',
        error: 'A valid password reset token is required.',
      });
    }

    if (typeof newPassword !== 'string' || newPassword !== confirmPassword) {
      return res.status(400).json({
        code: 'PASSWORD_MISMATCH',
        error: 'New password and confirm password do not match.',
      });
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return res.status(400).json({
        code: 'WEAK_PASSWORD',
        error: strength.error,
      });
    }

    const normalizedEmail = emailCheck.normalizedEmail;
    const tokenHash = hashVerificationToken(resetToken.trim());

    const tokenRes = await query(
      `SELECT id, user_id, email, reset_token_expires_at, reset_token_consumed
       FROM password_reset_otps
       WHERE email = $1 AND reset_token_hash = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [normalizedEmail, tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      await logAdminAction({
        userRole: 'ANONYMOUS',
        action: 'PASSWORD_RESET_UNAUTHORIZED',
        resource: 'POST /api/auth/reset-password',
        status: 'DENIED',
        details: 'Invalid reset token submitted',
      });
      return res.status(401).json({
        code: 'INVALID_RESET_TOKEN',
        error: 'Invalid or unauthorized password reset token.',
      });
    }

    const record = tokenRes.rows[0];
    if (record.reset_token_consumed) {
      return res.status(401).json({
        code: 'RESET_TOKEN_USED',
        error: 'This password reset token has already been used.',
      });
    }

    if (!record.reset_token_expires_at || new Date(record.reset_token_expires_at).getTime() < Date.now()) {
      await query('UPDATE password_reset_otps SET reset_token_consumed = true WHERE id = $1', [record.id]);
      return res.status(401).json({
        code: 'RESET_TOKEN_EXPIRED',
        error: 'Password reset token has expired. Please restart the password recovery process.',
      });
    }

    // Consume reset token atomically before updating password
    const consumed = await query(
      `UPDATE password_reset_otps
       SET reset_token_consumed = true
       WHERE id = $1 AND reset_token_consumed = false
       RETURNING id`,
      [record.id]
    );
    if (consumed.rows.length === 0) {
      return res.status(401).json({
        code: 'RESET_TOKEN_USED',
        error: 'This password reset token has already been used.',
      });
    }

    const newHash = hashPassword(newPassword);
    // Explicitly update ONLY password_hash and token_version — NEVER touch role!
    const updatedUser = await query(
      `UPDATE users
       SET password_hash = $1,
           token_version = COALESCE(token_version, 0) + 1
       WHERE id = $2
       RETURNING id, username, role`,
      [newHash, record.user_id]
    );

    if (updatedUser.rows.length === 0) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User account not found.' });
    }

    await logAdminAction({
      userId: updatedUser.rows[0].id,
      userRole: updatedUser.rows[0].role,
      action: 'PASSWORD_RESET_COMPLETED',
      resource: 'POST /api/auth/reset-password',
      status: 'SUCCESS',
      details: 'Password updated and prior JWT sessions invalidated',
    });

    return res.json({
      success: true,
      message: 'Your password has been reset successfully.',
    });
  } catch (err) {
    console.error('Reset password error:', err.message);
    return res.status(500).json({ error: 'Failed to reset password due to a server error.' });
  }
}
