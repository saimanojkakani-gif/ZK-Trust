import nodemailer from 'nodemailer';
import { config } from '../config/index.js';

let customTransporter = null;

/**
 * Internal hook used only by automated test suites to capture outgoing emails
 * without connecting to an external SMTP server. Never exposed via HTTP.
 */
export function setEmailTransporterForTest(transporter) {
  customTransporter = transporter;
}

/**
 * Resets any test transporter override.
 */
export function resetEmailTransporter() {
  customTransporter = null;
}

/**
 * Checks whether SMTP email delivery credentials are configured in the environment.
 * Never returns secret values.
 */
export function getEmailConfigStatus() {
  if (customTransporter) {
    return { configured: true, missingFields: [] };
  }

  const missingFields = [];
  if (!config.email.smtpHost) missingFields.push('SMTP_HOST');
  if (!config.email.smtpPort || Number.isNaN(config.email.smtpPort)) missingFields.push('SMTP_PORT');
  if (!config.email.smtpUser) missingFields.push('SMTP_USER');
  if (!config.email.smtpPass) missingFields.push('SMTP_PASS');
  if (!config.email.from) missingFields.push('EMAIL_FROM');

  return {
    configured: missingFields.length === 0,
    missingFields,
  };
}

export function isEmailConfigured() {
  return getEmailConfigStatus().configured;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createSmtpTransporter() {
  if (customTransporter) {
    return customTransporter;
  }

  const status = getEmailConfigStatus();
  if (!status.configured) {
    const err = new Error(
      `Email delivery is not configured on the server. Missing environment variables: ${status.missingFields.join(', ')}. Configure SMTP credentials in backend/.env before sending verification OTPs.`
    );
    err.code = 'EMAIL_NOT_CONFIGURED';
    err.missingFields = status.missingFields;
    throw err;
  }

  return nodemailer.createTransport({
    host: config.email.smtpHost,
    port: config.email.smtpPort,
    secure: config.email.smtpSecure,
    auth: {
      user: config.email.smtpUser,
      pass: config.email.smtpPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

/**
 * Sends a university registrar email verification OTP via SMTP.
 * Never logs or returns the OTP value.
 */
export async function sendOtpEmail({ to, otp, expiresInMinutes, universityName }) {
  const transporter = createSmtpTransporter();
  const fromAddress = config.email.from || 'no-reply@zk-trust.local';
  const safeUniName = universityName ? escapeHtml(universityName) : 'your institution';
  const plainUniName = universityName || 'your institution';

  const subject = 'ZK-Trust Institutional Email Verification Code';
  const text = [
    `Hello Registrar,`,
    ``,
    `You requested to accredit ${plainUniName} on the ZK-Trust Digital Identity Platform.`,
    ``,
    `Your verification OTP is: ${otp}`,
    ``,
    `This code expires in ${expiresInMinutes === 1 ? '60 seconds' : `${expiresInMinutes} minutes`} and can only be used once.`,
    `If you did not initiate this request, you can safely ignore this email.`,
    ``,
    `— ZK-Trust Security Team`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#070b14; color:#e2e8f0; padding:32px; border-radius:12px; max-width:520px; margin:0 auto; border:1px solid #1e293b;">
      <div style="margin-bottom:20px;">
        <span style="display:inline-block; padding:4px 10px; border-radius:999px; background:rgba(16,185,129,0.15); color:#34d399; font-size:11px; font-weight:700; border:1px solid rgba(16,185,129,0.3);">
          ZK-TRUST ACCREDITATION
        </span>
      </div>
      <h2 style="margin:0 0 12px; color:#ffffff; font-size:20px;">Verify Your Institutional Email</h2>
      <p style="margin:0 0 20px; color:#94a3b8; font-size:14px; line-height:1.5;">
        Use the one-time verification code below to confirm registrar ownership for <strong style="color:#f8fafc;">${safeUniName}</strong>.
      </p>
      <div style="background:#0f172a; border:1px solid #334155; border-radius:10px; padding:18px; text-align:center; margin:0 0 20px;">
        <span style="font-family:monospace; font-size:32px; font-weight:800; letter-spacing:8px; color:#34d399;">${escapeHtml(otp)}</span>
      </div>
      <p style="margin:0 0 10px; color:#cbd5e1; font-size:13px;">
        This code expires in <strong>${expiresInMinutes} minutes</strong> and can only be used once.
      </p>
      <p style="margin:0; color:#64748b; font-size:12px; line-height:1.5;">
        Do not share this code with anyone. If you did not request university accreditation on ZK-Trust, please ignore this message.
      </p>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });
    return {
      accepted: true,
      messageId: info?.messageId || null,
    };
  } catch (err) {
    const deliveryErr = new Error(
      `Failed to deliver verification email via SMTP: ${err.message}`
    );
    deliveryErr.code = 'EMAIL_DELIVERY_FAILED';
    throw deliveryErr;
  }
}

/**
 * Sends a branded ZK-Trust email verification status notification (VERIFIED / FAILED / REJECTED)
 * to the currently authenticated user's registered email address.
 * Never includes OTPs, passwords, tokens, or sensitive authentication data.
 * Never throws: returns { sent: false, code, error } on SMTP unavailability or failure.
 */
export async function sendVerificationStatusEmail({
  to,
  status, // 'VERIFIED' | 'FAILED' | 'REJECTED'
  universityName,
  registrarEmail,
  timestamp,
  reason = '',
}) {
  if (!to || typeof to !== 'string') {
    return { sent: false, skipped: true, code: 'NO_RECIPIENT', error: 'No authenticated recipient email available.' };
  }

  let transporter;
  try {
    transporter = createSmtpTransporter();
  } catch (err) {
    return {
      sent: false,
      code: err.code || 'EMAIL_NOT_CONFIGURED',
      error: err.message,
    };
  }

  const normalizedStatus = String(status || 'FAILED').toUpperCase();
  const isSuccess = normalizedStatus === 'VERIFIED';
  const fromAddress = config.email.from || 'no-reply@zk-trust.local';

  const plainUniName = universityName ? String(universityName).trim() : 'University Institution';
  const safeUniName = escapeHtml(plainUniName);
  const safeRegistrar = escapeHtml(registrarEmail || 'N/A');
  const displayTime = timestamp ? new Date(timestamp).toUTCString() : new Date().toUTCString();
  const safeTime = escapeHtml(displayTime);
  const plainReason = reason || (isSuccess ? 'OTP verified successfully.' : 'OTP verification could not be completed.');
  const safeReason = escapeHtml(plainReason);

  const subject = isSuccess
    ? 'ZK-Trust - Email Verification Successful'
    : 'ZK-Trust - Email Verification Failed';

  const text = isSuccess
    ? [
        `ZK-Trust - Email Verification Successful`,
        ``,
        `Your university registrar email verification has been completed successfully.`,
        ``,
        `University / College: ${plainUniName}`,
        `Verified Registrar Email: ${registrarEmail || 'N/A'}`,
        `Verification Status: VERIFIED`,
        `Verification Date & Time: ${displayTime}`,
        ``,
        `You may now complete university registration inside the ZK-Trust portal.`,
        ``,
        `— ZK-Trust Security Team`,
      ].join('\n')
    : [
        `ZK-Trust - Email Verification Failed`,
        ``,
        `Your university registrar email verification was not completed.`,
        ``,
        `University / College: ${plainUniName}`,
        `Registrar Email: ${registrarEmail || 'N/A'}`,
        `Verification Status: ${normalizedStatus}`,
        `Date & Time: ${displayTime}`,
        `Reason: ${plainReason}`,
        ``,
        `Please return to the ZK-Trust Accrediting New University modal to request a new OTP and retry verification.`,
        ``,
        `— ZK-Trust Security Team`,
      ].join('\n');

  const accent = isSuccess ? '#10b981' : '#f43f5e';
  const badgeBg = isSuccess ? 'rgba(16,185,129,0.16)' : 'rgba(244,63,94,0.16)';
  const badgeBorder = isSuccess ? 'rgba(16,185,129,0.4)' : 'rgba(244,63,94,0.4)';
  const heading = isSuccess ? 'Email Verification Successful' : 'Email Verification Failed';
  const intro = isSuccess
    ? `Registrar email ownership has been verified successfully for <strong style="color:#f8fafc;">${safeUniName}</strong>.`
    : `Registrar email verification for <strong style="color:#f8fafc;">${safeUniName}</strong> ended with status <strong style="color:${accent};">${escapeHtml(normalizedStatus)}</strong>.`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#070b14; color:#e2e8f0; padding:32px; border-radius:14px; max-width:560px; margin:0 auto; border:1px solid #1e293b;">
      <div style="margin-bottom:20px;">
        <span style="display:inline-block; padding:5px 12px; border-radius:999px; background:${badgeBg}; color:${accent}; font-size:11px; font-weight:700; letter-spacing:0.5px; border:1px solid ${badgeBorder};">
          ${isSuccess ? '✓ VERIFIED' : `✕ ${escapeHtml(normalizedStatus)}`} • ZK-TRUST
        </span>
      </div>
      <h2 style="margin:0 0 12px; color:#ffffff; font-size:22px; font-weight:800;">${heading}</h2>
      <p style="margin:0 0 20px; color:#cbd5e1; font-size:14px; line-height:1.55;">
        ${intro}
      </p>
      <div style="background:#0f172a; border:1px solid #334155; border-left:4px solid ${accent}; border-radius:10px; padding:16px 18px; margin:0 0 20px;">
        <table style="width:100%; border-collapse:collapse; font-size:13px;">
          <tr>
            <td style="padding:5px 0; color:#94a3b8; width:44%;">University / College</td>
            <td style="padding:5px 0; color:#f8fafc; font-weight:600;">${safeUniName}</td>
          </tr>
          <tr>
            <td style="padding:5px 0; color:#94a3b8;">Registrar Email</td>
            <td style="padding:5px 0; color:#38bdf8; font-family:monospace;">${safeRegistrar}</td>
          </tr>
          <tr>
            <td style="padding:5px 0; color:#94a3b8;">Verification Status</td>
            <td style="padding:5px 0; color:${accent}; font-weight:700;">${escapeHtml(normalizedStatus)}</td>
          </tr>
          <tr>
            <td style="padding:5px 0; color:#94a3b8;">Date &amp; Time (UTC)</td>
            <td style="padding:5px 0; color:#e2e8f0;">${safeTime}</td>
          </tr>
          ${
            !isSuccess
              ? `<tr>
                  <td style="padding:5px 0; color:#94a3b8; vertical-align:top;">Reason</td>
                  <td style="padding:5px 0; color:#fda4af;">${safeReason}</td>
                </tr>`
              : ''
          }
        </table>
      </div>
      <p style="margin:0; color:#94a3b8; font-size:12px; line-height:1.55;">
        ${
          isSuccess
            ? 'You can now return to ZK-Trust and complete the university accreditation step.'
            : 'Please return to the Accredit New University modal in ZK-Trust to request a fresh OTP and retry verification. If you did not initiate this request, contact your administrator.'
        }
      </p>
      <hr style="border:none; border-top:1px solid #1e293b; margin:22px 0 14px;" />
      <p style="margin:0; color:#64748b; font-size:11px;">
        For your security, this notification never contains OTP codes, passwords, or private cryptographic keys.
      </p>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });
    return {
      sent: true,
      recipient: to,
      messageId: info?.messageId || null,
    };
  } catch (err) {
    return {
      sent: false,
      recipient: to,
      code: 'EMAIL_DELIVERY_FAILED',
      error: `Failed to deliver status notification email via SMTP: ${err.message}`,
    };
  }
}

/**
 * Sends a 6-digit password recovery OTP via SMTP (for ADMIN, ISSUER, HOLDER, VERIFIER).
 * Never logs or returns the OTP value.
 */
export async function sendPasswordResetOtpEmail({ to, otp, expiresInMinutes = 5, username = '' }) {
  const transporter = createSmtpTransporter();
  const fromAddress = config.email.from || 'no-reply@zk-trust.local';
  const safeName = username ? escapeHtml(username) : 'ZK-Trust User';
  const plainName = username || 'ZK-Trust User';

  const subject = 'ZK-Trust - Password Reset Verification Code';
  const text = [
    `Hello ${plainName},`,
    ``,
    `We received a request to reset your ZK-Trust account password.`,
    ``,
    `Your password reset OTP is: ${otp}`,
    ``,
    `This code expires in ${expiresInMinutes === 1 ? '60 seconds' : `${expiresInMinutes} minutes`} and can only be used once.`,
    `If you did not request a password reset, please ignore this email.`,
    ``,
    `— ZK-Trust Security Team`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#070b14; color:#e2e8f0; padding:32px; border-radius:14px; max-width:540px; margin:0 auto; border:1px solid #1e293b;">
      <div style="margin-bottom:18px;">
        <span style="display:inline-block; padding:4px 12px; border-radius:999px; background:rgba(6,182,212,0.16); color:#22d3ee; font-size:11px; font-weight:700; border:1px solid rgba(6,182,212,0.35);">
          ZK-TRUST PASSWORD RECOVERY
        </span>
      </div>
      <h2 style="margin:0 0 10px; color:#ffffff; font-size:20px;">Reset Your Password</h2>
      <p style="margin:0 0 18px; color:#94a3b8; font-size:14px; line-height:1.5;">
        Hello <strong style="color:#f8fafc;">${safeName}</strong>, use the 6-digit verification code below to continue resetting your ZK-Trust password.
      </p>
      <div style="background:#0f172a; border:1px solid #334155; border-radius:10px; padding:18px; text-align:center; margin:0 0 18px;">
        <span style="font-family:monospace; font-size:32px; font-weight:800; letter-spacing:8px; color:#22d3ee;">${escapeHtml(otp)}</span>
      </div>
      <p style="margin:0 0 10px; color:#cbd5e1; font-size:13px;">
        This code expires in <strong>${expiresInMinutes === 1 ? '60 seconds' : `${expiresInMinutes} minutes`}</strong> and can only be used once.
      </p>
      <p style="margin:0; color:#64748b; font-size:12px;">
        If you did not request a password reset, you can safely ignore this message. Your password will remain unchanged.
      </p>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, messageId: info?.messageId || null };
  } catch (err) {
    const deliveryErr = new Error(`Failed to deliver password reset OTP email: ${err.message}`);
    deliveryErr.code = 'EMAIL_DELIVERY_FAILED';
    throw deliveryErr;
  }
}

/**
 * Sends automatic digital credential expiration reminder emails:
 * - 'REMINDER_7_DAYS'
 * - 'REMINDER_2_DAYS'
 * - 'EXPIRED'
 */
export async function sendCredentialReminderEmail({
  to,
  reminderType,
  credentialName,
  credentialId,
  issuedAt,
  expiresAt,
  appUrl = process.env.FRONTEND_URL || 'http://localhost:5173',
}) {
  const transporter = createSmtpTransporter();
  const fromAddress = config.email.from || 'no-reply@zk-trust.local';
  const issuedDisplay = issuedAt ? new Date(issuedAt).toUTCString().slice(0, 16) : 'N/A';
  const expiresDisplay = expiresAt ? new Date(expiresAt).toUTCString().slice(0, 16) : 'N/A';
  const loginLink = `${appUrl.replace(/\/$/, '')}/login`;

  let subject;
  let accent;
  let heading;
  let text;

  if (reminderType === 'REMINDER_7_DAYS') {
    subject = 'Your ZK-Trust Digital Credential Expires in 7 Days';
    accent = '#f59e0b';
    heading = 'Credential Expires in 7 Days';
    text = [
      'Hello,',
      '',
      'Your digital credential on ZK-Trust will expire in 7 days.',
      '',
      'Credential Details:',
      `Credential Name: ${credentialName}`,
      `Credential ID: ${credentialId}`,
      `Issued Date: ${issuedDisplay}`,
      `Expiration Date: ${expiresDisplay}`,
      '',
      'To maintain uninterrupted verification access, please log in to your ZK-Trust account and request credential renewal.',
      '',
      `Open ZK-Trust: ${loginLink}`,
      '',
      'Thank you,',
      'ZK-Trust Team',
    ].join('\n');
  } else if (reminderType === 'REMINDER_2_DAYS') {
    subject = 'Important: Your ZK-Trust Credential Expires in 2 Days';
    accent = '#f97316';
    heading = 'Important: Expires in 2 Days';
    text = [
      'Hello,',
      '',
      'This is a reminder that your digital credential will expire in 2 days.',
      '',
      'Please log in to your ZK-Trust account and request a renewed credential from the authorized issuer.',
      '',
      'Credential Details:',
      `Credential Name: ${credentialName}`,
      `Credential ID: ${credentialId}`,
      `Expiration Date: ${expiresDisplay}`,
      '',
      `Open ZK-Trust: ${loginLink}`,
      '',
      'Thank you,',
      'ZK-Trust Team',
    ].join('\n');
  } else {
    subject = 'Your ZK-Trust Digital Credential Has Expired';
    accent = '#f43f5e';
    heading = 'Your Digital Credential Has Expired';
    text = [
      'Hello,',
      '',
      'Your digital credential has reached its expiration date and is no longer valid for verification.',
      '',
      'Credential Details:',
      `Credential Name: ${credentialName}`,
      `Credential ID: ${credentialId}`,
      `Expiration Date: ${expiresDisplay}`,
      'Status: EXPIRED',
      '',
      'Please log in to your ZK-Trust account and contact the authorized issuer to request a new credential.',
      '',
      `Open ZK-Trust: ${loginLink}`,
      '',
      'Thank you,',
      'ZK-Trust Team',
    ].join('\n');
  }

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#070b14;color:#e2e8f0;padding:30px;border-radius:14px;max-width:560px;margin:0 auto;border:1px solid #1e293b;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.06);color:${accent};font-size:11px;font-weight:700;border:1px solid ${accent};">
        ZK-TRUST • ${escapeHtml(reminderType)}
      </span>
      <h2 style="margin:14px 0 10px;color:#ffffff;font-size:20px;">${escapeHtml(heading)}</h2>
      <div style="background:#0f172a;border:1px solid #334155;border-left:4px solid ${accent};border-radius:10px;padding:16px;margin:16px 0;font-size:13px;">
        <div><strong>Credential Name:</strong> ${escapeHtml(credentialName)}</div>
        <div><strong>Credential ID:</strong> <span style="font-family:monospace;color:#38bdf8;">${escapeHtml(credentialId)}</span></div>
        ${reminderType === 'REMINDER_7_DAYS' ? `<div><strong>Issued Date:</strong> ${escapeHtml(issuedDisplay)}</div>` : ''}
        <div><strong>Expiration Date:</strong> ${escapeHtml(expiresDisplay)}</div>
        ${reminderType === 'EXPIRED' ? `<div style="color:${accent};font-weight:700;"><strong>Status:</strong> EXPIRED</div>` : ''}
      </div>
      <a href="${escapeHtml(loginLink)}" style="display:inline-block;padding:10px 18px;background:#06b6d4;color:#000000;text-decoration:none;font-weight:700;font-size:13px;border-radius:8px;">
        Open ZK-Trust
      </a>
      <p style="margin:18px 0 0;color:#64748b;font-size:11px;">Thank you, ZK-Trust Team</p>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, messageId: info?.messageId || null };
  } catch (err) {
    return { sent: false, code: 'EMAIL_DELIVERY_FAILED', error: err.message };
  }
}
