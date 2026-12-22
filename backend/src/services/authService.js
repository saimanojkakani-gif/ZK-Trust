import crypto from 'crypto';
import { query } from '../db/index.js';
import { config } from '../config/index.js';

export const ROLES = Object.freeze({
  ISSUER: 'ISSUER',
  HOLDER: 'HOLDER',
  VERIFIER: 'VERIFIER',
  ADMIN: 'ADMIN',
});

export const VALID_ROLES = Object.freeze(Object.values(ROLES));

// Sensitive field names stripped from audit log details and error responses
const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'accesstoken',
  'access_token',
  'authorization',
  'privatekey',
  'private_key',
  'secret',
  'apikey',
  'api_key',
  'rawcredential',
  'raw_credential',
  'privatedata',
  'dateofbirth',
  'dob',
  'studentid',
  'student_id',
  'otp',
]);

// Runtime CSPRNG fallback secret if AUTH_JWT_SECRET is unset (never a hardcoded weak string)
let runtimeJwtSecret = null;

function getJwtSecret() {
  if (config.auth.jwtSecret) return config.auth.jwtSecret;
  if (process.env.AUTH_JWT_SECRET) return process.env.AUTH_JWT_SECRET.trim();
  if (!runtimeJwtSecret) {
    runtimeJwtSecret = crypto.randomBytes(48).toString('hex');
  }
  return runtimeJwtSecret;
}

/**
 * Removes sensitive keys recursively before writing details to audit logs.
 */
export function sanitizeDetails(input) {
  if (input === null || input === undefined) return '';
  if (typeof input === 'string') {
    return input
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_KEY]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .slice(0, 500);
  }
  if (typeof input === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        clean[k] = '[REDACTED]';
      } else if (v && typeof v === 'object') {
        clean[k] = Array.isArray(v) ? '[ARRAY]' : sanitizeDetails(v);
      } else {
        clean[k] = v;
      }
    }
    return JSON.stringify(clean).slice(0, 500);
  }
  return String(input).slice(0, 500);
}

/**
 * Hashes a plaintext password using OWASP-recommended memory-hard scrypt with per-user random salt.
 * Output format: scrypt$<N>$<r>$<p>$<saltHex>$<derivedKeyHex>
 */
export function hashPassword(password) {
  const N = 16384;
  const r = 8;
  const p = 1;
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Timing-safe password verification against stored scrypt hash.
 */
export function verifyPassword(password, storedHash) {
  try {
    if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = parseInt(parts[1], 10);
    const r = parseInt(parts[2], 10);
    const p = parseInt(parts[3], 10);
    const salt = Buffer.from(parts[4], 'hex');
    const expected = Buffer.from(parts[5], 'hex');
    if (!salt.length || !expected.length) return false;

    const computed = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

function base64UrlEncode(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

/**
 * Issues an HMAC-SHA256 signed JWT bearer token.
 */
export function signAuthToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = config.auth.tokenTtlSeconds || 3600;
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: String(user.id),
    username: user.username,
    email: user.email,
    role: user.role,
    tv: Number(user.token_version ?? user.tokenVersion ?? 0),
    iat: nowSec,
    exp: nowSec + ttlSec,
    jti: crypto.randomUUID(),
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${base64UrlEncode(signature)}`,
    expiresIn: ttlSec,
    expiresAt: new Date((nowSec + ttlSec) * 1000).toISOString(),
  };
}

/**
 * Verifies an HMAC-SHA256 signed JWT token with timing-safe signature comparison.
 */
export function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing authentication token.' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'Malformed authentication token.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(signingInput).digest()
  );

  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'Invalid authentication token signature.' };
  }

  try {
    const header = JSON.parse(base64UrlDecode(headerB64));
    if (header.alg !== 'HS256') {
      return { valid: false, error: 'Unsupported token algorithm.' };
    }
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || nowSec >= payload.exp) {
      return { valid: false, error: 'Authentication token has expired.' };
    }
    if (!payload.sub || !VALID_ROLES.includes(payload.role)) {
      return { valid: false, error: 'Invalid token claims.' };
    }
    return { valid: true, user: payload };
  } catch {
    return { valid: false, error: 'Invalid token payload.' };
  }
}

/**
 * Records a critical platform security/admin action in admin_audit_logs.
 * Never stores passwords, tokens, private keys, or raw credentials.
 */
export async function logAdminAction({
  userId = null,
  userRole = 'ANONYMOUS',
  action,
  resource = null,
  status = 'SUCCESS',
  details = '',
}) {
  try {
    await query(
      `INSERT INTO admin_audit_logs (user_id, user_role, action, resource, status, details, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)`,
      [
        userId ? String(userId) : null,
        String(userRole || 'ANONYMOUS').toUpperCase(),
        String(action || 'UNKNOWN_ACTION').slice(0, 128),
        resource ? String(resource).slice(0, 128) : null,
        String(status || 'SUCCESS').toUpperCase(),
        sanitizeDetails(details),
      ]
    );
  } catch (err) {
    console.error('Failed to record admin audit log:', err.message);
  }
}

/**
 * Seeds the 4 default RBAC demo accounts with scrypt-hashed passwords.
 * Passwords can be overridden via environment variables; never stored in plaintext.
 */
export async function initDefaultUsers() {
  const defaults = [
    {
      username: 'demo_issuer',
      email: 'issuer@zktrust.local',
      password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@ZK2026!',
      role: ROLES.ISSUER,
    },
    {
      username: 'demo_holder',
      email: 'holder@zktrust.local',
      password: process.env.DEMO_HOLDER_PASSWORD || 'Holder@ZK2026!',
      role: ROLES.HOLDER,
    },
    {
      username: 'demo_verifier',
      email: 'verifier@zktrust.local',
      password: process.env.DEMO_VERIFIER_PASSWORD || 'Verifier@ZK2026!',
      role: ROLES.VERIFIER,
    },
    {
      username: 'demo_admin',
      email: 'admin@zktrust.local',
      password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@ZK2026!',
      role: ROLES.ADMIN,
    },
  ];

  for (const acc of defaults) {
    const existing = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [acc.email]);
    if (existing.rows.length === 0) {
      const passwordHash = hashPassword(acc.password);
      await query(
        `INSERT INTO users (username, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, true)`,
        [acc.username, acc.email.toLowerCase(), passwordHash, acc.role]
      );
    }
  }
  console.log('R4 RBAC default user accounts ready (4 roles seeded with scrypt hashes).');
}
