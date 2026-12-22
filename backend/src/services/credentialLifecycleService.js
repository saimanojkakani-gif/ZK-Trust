import { query } from '../db/index.js';

const CREDENTIAL_NAME_MAP = Object.freeze({
  AGE: 'Age Eligibility Credential',
  STUDENT: 'Student Enrollment Credential',
  KYC: 'Privacy-Preserving KYC Credential',
  HUMAN: 'Proof of Human Credential',
});

export function getCredentialDisplayName(credentialType) {
  return CREDENTIAL_NAME_MAP[String(credentialType || 'AGE').toUpperCase()] || 'Digital Identity Credential';
}

/**
 * Adds exactly one calendar month in UTC, clamping end-of-month overflow safely.
 * Example: 2026-12-20T10:00:00Z -> 2027-01-20T10:00:00Z
 * Example: 2027-01-31T10:00:00Z -> 2027-02-28T10:00:00Z
 */
export function calculateOneMonthExpiry(issuedDateInput = new Date()) {
  const issued = issuedDateInput instanceof Date ? new Date(issuedDateInput.getTime()) : new Date(issuedDateInput);
  const year = issued.getUTCFullYear();
  const month = issued.getUTCMonth();
  const day = issued.getUTCDate();

  const targetMonthIndex = month + 1;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;

  // Last day of targetMonth in UTC
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);

  const expiry = new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      issued.getUTCHours(),
      issued.getUTCMinutes(),
      issued.getUTCSeconds(),
      issued.getUTCMilliseconds()
    )
  );
  return expiry.toISOString();
}

/**
 * Checks whether a credential expiration timestamp has passed using server-side UTC time.
 */
export function isCredentialExpired(expiresAt, now = new Date()) {
  if (!expiresAt) return true;
  return new Date(expiresAt).getTime() <= now.getTime();
}

/**
 * Returns whole calendar days remaining (UTC date difference). Negative if already expired.
 */
export function getUtcDaysRemaining(expiresAt, now = new Date()) {
  const exp = new Date(expiresAt);
  const expDay = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  const nowDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((expDay - nowDay) / (24 * 60 * 60 * 1000));
}

/**
 * Automatically transitions ACTIVE credentials past their expiration date to EXPIRED.
 * NEVER modifies REVOKED credentials.
 */
export async function syncExpiredCredentials(now = new Date()) {
  try {
    const res = await query(
      `UPDATE credentials
       SET status = 'EXPIRED'
       WHERE status = 'ACTIVE' AND expires_at <= $1
       RETURNING credential_id`,
      [now.toISOString()]
    );
    return res.rows.length;
  } catch (err) {
    console.error('Failed to sync expired credentials:', err.message);
    return 0;
  }
}
