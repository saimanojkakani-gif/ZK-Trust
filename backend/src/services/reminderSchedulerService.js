import { query } from '../db/index.js';
import {
  getCredentialDisplayName,
  getUtcDaysRemaining,
  syncExpiredCredentials,
} from './credentialLifecycleService.js';
import { sendCredentialReminderEmail, getEmailConfigStatus } from './emailService.js';

const MAX_DELIVERY_ATTEMPTS = 3;
let schedulerInterval = null;

/**
 * Evaluates all non-revoked credentials against an injectable UTC clock (`now`)
 * and dispatches due reminders (7 days, 2 days, expired) with strict deduplication.
 * Safe to restart repeatedly without sending duplicate emails.
 */
export async function runCredentialExpirationReminderJob(now = new Date()) {
  // 1. Auto-expire ACTIVE credentials past expiration date (never touches REVOKED)
  const newlyExpiredCount = await syncExpiredCredentials(now);

  const summary = {
    evaluatedAt: now.toISOString(),
    newlyExpiredCount,
    sent: 0,
    failed: 0,
    skippedDuplicates: 0,
    skippedNoEmail: 0,
    skippedRevoked: 0,
  };

  // Skip outbound SMTP sends cleanly if SMTP is unconfigured
  const emailCfg = getEmailConfigStatus();
  if (!emailCfg.configured) {
    return { ...summary, emailConfigured: false };
  }

  const credsRes = await query(
    `SELECT credential_id, credential_type, holder_email, issued_at, expires_at, status
     FROM credentials`
  );

  const todayStr = now.toISOString().slice(0, 10);

  for (const cred of credsRes.rows) {
    // STRICTLY never send expiration reminders for revoked credentials
    if (cred.status === 'REVOKED') {
      summary.skippedRevoked++;
      continue;
    }

    if (!cred.holder_email) {
      summary.skippedNoEmail++;
      continue;
    }

    const daysLeft = getUtcDaysRemaining(cred.expires_at, now);
    let reminderType = null;
    if (daysLeft === 7) reminderType = 'REMINDER_7_DAYS';
    else if (daysLeft === 2) reminderType = 'REMINDER_2_DAYS';
    else if (daysLeft <= 0 || cred.status === 'EXPIRED') reminderType = 'EXPIRED';

    if (!reminderType) continue;

    // Check existing tracking row for deduplication & safe retry
    const existingRes = await query(
      `SELECT id, delivery_status, attempts
       FROM credential_email_reminders
       WHERE credential_id = $1 AND reminder_type = $2
       LIMIT 1`,
      [cred.credential_id, reminderType]
    );

    if (existingRes.rows.length > 0) {
      const existing = existingRes.rows[0];
      if (existing.delivery_status === 'SENT' || existing.attempts >= MAX_DELIVERY_ATTEMPTS) {
        summary.skippedDuplicates++;
        continue;
      }
    }

    const delivery = await sendCredentialReminderEmail({
      to: cred.holder_email,
      reminderType,
      credentialName: getCredentialDisplayName(cred.credential_type),
      credentialId: cred.credential_id,
      issuedAt: cred.issued_at,
      expiresAt: cred.expires_at,
    });

    if (delivery.sent) {
      summary.sent++;
      if (existingRes.rows.length > 0) {
        await query(
          `UPDATE credential_email_reminders
           SET delivery_status = 'SENT', sent_at = $1, attempts = attempts + 1, last_error = NULL
           WHERE id = $2`,
          [now.toISOString(), existingRes.rows[0].id]
        );
      } else {
        await query(
          `INSERT INTO credential_email_reminders
            (credential_id, reminder_type, recipient_email, scheduled_date, sent_at, delivery_status, attempts)
           VALUES ($1, $2, $3, $4, $5, 'SENT', 1)`,
          [cred.credential_id, reminderType, cred.holder_email, todayStr, now.toISOString()]
        );
      }
    } else {
      summary.failed++;
      const errText = String(delivery.error || delivery.code || 'SMTP error').slice(0, 250);
      if (existingRes.rows.length > 0) {
        await query(
          `UPDATE credential_email_reminders
           SET delivery_status = 'FAILED', attempts = attempts + 1, last_error = $1
           WHERE id = $2`,
          [errText, existingRes.rows[0].id]
        );
      } else {
        await query(
          `INSERT INTO credential_email_reminders
            (credential_id, reminder_type, recipient_email, scheduled_date, delivery_status, attempts, last_error)
           VALUES ($1, $2, $3, $4, 'FAILED', 1, $5)`,
          [cred.credential_id, reminderType, cred.holder_email, todayStr, errText]
        );
      }
    }
  }

  return { ...summary, emailConfigured: true };
}

/**
 * Starts the daily automatic credential expiration reminder scheduler.
 * Default interval: 24 hours (runs once safely at startup too). Uses .unref() so test runners exit cleanly.
 */
export function startReminderScheduler(intervalMs = 24 * 60 * 60 * 1000) {
  if (schedulerInterval) return;
  runCredentialExpirationReminderJob().catch(() => {});
  schedulerInterval = setInterval(() => {
    runCredentialExpirationReminderJob().catch(() => {});
  }, intervalMs);
  if (typeof schedulerInterval.unref === 'function') {
    schedulerInterval.unref();
  }
}

export function stopReminderScheduler() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}
