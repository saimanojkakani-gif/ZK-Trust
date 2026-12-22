import crypto from 'crypto';
import dns from 'dns/promises';
import { query } from '../db/index.js';

export const DUPLICATE_EMAIL_MESSAGE =
  'This email address is already registered. Please use another institutional email address or contact the administrator.';

let customDnsMxResolver = null;

/**
 * Internal hook used only by automated test suites to test DNS/MX scenarios deterministically.
 * Never exposed via HTTP.
 */
export function setDnsResolverForTest(resolverFn) {
  customDnsMxResolver = resolverFn;
}

export function resetDnsResolver() {
  customDnsMxResolver = null;
}

/**
 * Normalizes an email address by trimming outer whitespace and lowercasing.
 */
export function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== 'string') return '';
  return rawEmail.trim().toLowerCase();
}

/**
 * Normalizes an institutional domain (strips protocol, path, leading www., trailing dot, and lowercases).
 */
export function normalizeDomain(rawDomain) {
  if (typeof rawDomain !== 'string') return '';
  let domain = rawDomain.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, '');
  domain = domain.split('/')[0].split('?')[0].split('#')[0];
  domain = domain.replace(/\.+$/, '');
  domain = domain.replace(/^www\./, '');
  return domain;
}

/**
 * Strictly validates DNS domain syntax (hostname format, labels, and TLD).
 */
export function validateDomainFormat(rawDomain) {
  const domain = normalizeDomain(rawDomain);

  if (!domain) {
    return { valid: false, domain: '', error: 'Domain name is required.' };
  }

  if (/\s/.test(rawDomain.trim())) {
    return { valid: false, domain, error: 'Domain must not contain spaces.' };
  }

  if (domain.includes('@') || domain.includes(':')) {
    return { valid: false, domain, error: 'Enter only the institutional domain name (e.g. cmu.edu).' };
  }

  if (domain.length > 253) {
    return { valid: false, domain, error: 'Domain name exceeds maximum allowed length (253 characters).' };
  }

  if (domain.includes('..') || domain.startsWith('.') || domain.endsWith('.')) {
    return { valid: false, domain, error: 'Domain format is invalid.' };
  }

  const labels = domain.split('.');
  if (labels.length < 2) {
    return {
      valid: false,
      domain,
      error: 'Domain must include a valid top-level domain (e.g. cmu.edu).',
    };
  }

  const labelRegex = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  for (const label of labels) {
    if (!labelRegex.test(label)) {
      return {
        valid: false,
        domain,
        error: `Domain label "${label}" contains invalid characters or formatting.`,
      };
    }
  }

  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld)) {
    return {
      valid: false,
      domain,
      error: 'Domain must end with a valid alphabetic top-level domain (at least 2 letters).',
    };
  }

  return { valid: true, domain, error: null };
}

/**
 * Strictly validates email syntax.
 * Note: Correct syntax alone does not prove mailbox existence.
 */
export function validateEmailFormat(rawEmail) {
  if (typeof rawEmail !== 'string' || rawEmail.length === 0) {
    return {
      valid: false,
      normalizedEmail: '',
      localPart: '',
      domain: '',
      error: 'Registrar email address is required.',
    };
  }

  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedEmail: '',
      localPart: '',
      domain: '',
      error: 'Registrar email address is required.',
    };
  }

  // Reject any internal whitespace or control characters
  if (/[\s\x00-\x1F\x7F]/.test(trimmed)) {
    return {
      valid: false,
      normalizedEmail: '',
      localPart: '',
      domain: '',
      error: 'Email address must not contain spaces or control characters.',
    };
  }

  const normalizedEmail = trimmed.toLowerCase();

  if (normalizedEmail.length > 254) {
    return {
      valid: false,
      normalizedEmail,
      localPart: '',
      domain: '',
      error: 'Email address exceeds maximum allowed length (254 characters).',
    };
  }

  const atParts = normalizedEmail.split('@');
  if (atParts.length !== 2) {
    return {
      valid: false,
      normalizedEmail,
      localPart: '',
      domain: '',
      error: 'Invalid email format. Address must contain exactly one "@" symbol (e.g. registrar@cmu.edu).',
    };
  }

  const [localPart, domainPart] = atParts;

  if (!localPart || !domainPart) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: 'Incomplete email address. Both local name and domain are required (e.g. registrar@cmu.edu).',
    };
  }

  if (localPart.length > 64) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: 'Email username part exceeds maximum allowed length (64 characters).',
    };
  }

  if (localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: 'Email username cannot start/end with a dot or contain consecutive dots.',
    };
  }

  // RFC-safe local-part character allowlist (disallows quotes, angle brackets, commas, semicolons, etc.)
  const localPartRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
  if (!localPartRegex.test(localPart)) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: 'Email address contains invalid characters before "@".',
    };
  }

  // Reject raw domain formats containing protocols/slashes/ports in email domain
  if (/[/:?#]/.test(domainPart)) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: 'Email domain contains invalid characters.',
    };
  }

  const domainCheck = validateDomainFormat(domainPart);
  if (!domainCheck.valid) {
    return {
      valid: false,
      normalizedEmail,
      localPart,
      domain: domainPart,
      error: `Invalid email domain: ${domainCheck.error}`,
    };
  }

  return {
    valid: true,
    normalizedEmail,
    localPart,
    domain: domainCheck.domain,
    error: null,
  };
}

/**
 * Extracts normalized domain from an email string.
 */
export function extractDomainFromEmail(rawEmail) {
  const normalized = normalizeEmail(rawEmail);
  const parts = normalized.split('@');
  return parts.length === 2 ? parts[1] : '';
}

/**
 * Verifies that the registrar email domain matches the official institutional domain
 * (exact match or valid subdomain match).
 */
export function checkInstitutionalDomainMatch(emailDomain, officialDomain) {
  const normEmailDomain = normalizeDomain(emailDomain);
  const normOfficial = normalizeDomain(officialDomain);

  if (!normOfficial) {
    return {
      matched: false,
      matchType: 'MISSING_OFFICIAL_DOMAIN',
      warning: 'Official institutional domain is required to verify domain consistency.',
    };
  }

  if (normEmailDomain === normOfficial) {
    return {
      matched: true,
      matchType: 'EXACT',
      warning: null,
    };
  }

  if (normEmailDomain.endsWith(`.${normOfficial}`)) {
    return {
      matched: true,
      matchType: 'SUBDOMAIN',
      warning: null,
    };
  }

  return {
    matched: false,
    matchType: 'MISMATCH',
    warning: `Domain mismatch: Registrar email domain "${normEmailDomain}" does not match the official institutional domain "${normOfficial}". Institutional accreditation requires a registrar email belonging to @${normOfficial} (or an official subdomain).`,
  };
}

/**
 * Checks whether a registrar email is already registered in the database (case-insensitive).
 */
export async function checkDuplicateRegistrarEmail(email) {
  const normalized = normalizeEmail(email);
  const result = await query(
    `SELECT org_id, org_type
     FROM organizations
     WHERE LOWER(registrar_email) = LOWER($1)
        OR LOWER(contact_email) = LOWER($1)
     LIMIT 1`,
    [normalized]
  );

  if (result.rows.length > 0) {
    return {
      isDuplicate: true,
      message: DUPLICATE_EMAIL_MESSAGE,
    };
  }

  return {
    isDuplicate: false,
    message: null,
  };
}

function withTimeout(promise, ms, timeoutMessage) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(timeoutMessage);
      err.code = 'ETIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Validates that a domain exists in DNS and has valid MX records configured to receive email.
 * Rejects null MX records (RFC 7505) and non-existent domains.
 *
 * Note: MX record validation verifies domain mail routing only — it does NOT prove
 * that a specific mailbox exists. OTP verification is required for mailbox ownership.
 */
export async function validateDomainDns(rawDomain, timeoutMs = 5000) {
  const domainCheck = validateDomainFormat(rawDomain);
  if (!domainCheck.valid) {
    return {
      valid: false,
      transientError: false,
      domain: domainCheck.domain,
      mxRecordCount: 0,
      error: domainCheck.error,
    };
  }

  const domain = domainCheck.domain;
  const resolver = customDnsMxResolver || ((d) => dns.resolveMx(d));

  try {
    const records = await withTimeout(
      resolver(domain),
      timeoutMs,
      `DNS lookup timed out for domain "${domain}".`
    );

    if (!Array.isArray(records) || records.length === 0) {
      return {
        valid: false,
        transientError: false,
        domain,
        mxRecordCount: 0,
        error: `Domain "${domain}" does not have any mail exchange (MX) records configured and cannot receive email.`,
      };
    }

    // Filter out RFC 7505 Null MX records (exchange is "." or empty)
    const usableMx = records.filter(
      (r) => r && typeof r.exchange === 'string' && r.exchange.trim() !== '' && r.exchange.trim() !== '.'
    );

    if (usableMx.length === 0) {
      return {
        valid: false,
        transientError: false,
        domain,
        mxRecordCount: 0,
        error: `Domain "${domain}" explicitly declares that it does not accept email (Null MX record).`,
      };
    }

    return {
      valid: true,
      transientError: false,
      domain,
      mxRecordCount: usableMx.length,
      error: null,
    };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN') {
      return {
        valid: false,
        transientError: false,
        domain,
        mxRecordCount: 0,
        error: `Domain "${domain}" could not be verified as mail-capable (no valid DNS/MX records found). Please check the email domain.`,
      };
    }

    if (code === 'ETIMEOUT' || code === 'ESERVFAIL' || code === 'EAI_AGAIN' || code === 'ECONNREFUSED') {
      return {
        valid: false,
        transientError: true,
        domain,
        mxRecordCount: 0,
        error: `Unable to verify DNS/MX records for "${domain}" right now (${code}). Please ensure DNS resolution is available and try again.`,
      };
    }

    return {
      valid: false,
      transientError: false,
      domain,
      mxRecordCount: 0,
      error: `DNS/MX verification failed for "${domain}": ${err.message}`,
    };
  }
}

/**
 * Generates a cryptographically secure random numeric OTP string.
 */
export function generateOtp(length = 6) {
  let otp = '';
  for (let i = 0; i < length; i++) {
    otp += crypto.randomInt(0, 10).toString();
  }
  return otp;
}

/**
 * Generates a random hex salt for OTP hashing.
 */
export function generateOtpSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Hashes an OTP with scrypt and a per-OTP salt so plaintext OTPs are never stored.
 */
export function hashOtp(otp, salt) {
  return crypto.scryptSync(String(otp), String(salt), 32).toString('hex');
}

/**
 * Timing-safe OTP hash verification.
 */
export function verifyOtpHash(otp, salt, expectedHash) {
  try {
    if (!otp || !salt || !expectedHash) return false;
    const computed = Buffer.from(hashOtp(otp, salt), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

/**
 * Generates a cryptographically random single-use email verification token.
 */
export function generateVerificationToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Returns SHA-256 hash of a verification token for storage.
 */
export function hashVerificationToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
