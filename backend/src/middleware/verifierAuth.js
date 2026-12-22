import crypto from 'crypto';
import { config } from '../config/index.js';

/**
 * Optional API-key authentication middleware for external verifier integrations.
 *
 * - If VERIFIER_API_KEY is NOT configured in env, requests pass through normally
 *   so local development, demo UI, and existing R1/R2 tests remain unaffected.
 * - If VERIFIER_API_KEY IS configured, requests must supply a matching
 *   `x-verifier-api-key` header (or `Authorization: Bearer <key>`).
 */
export function requireVerifierAuth(req, res, next) {
  const configuredKey = config.verification.verifierApiKey || process.env.VERIFIER_API_KEY || '';
  if (!configuredKey) {
    return next();
  }

  const headerKey =
    req.headers?.['x-verifier-api-key'] ||
    (typeof req.headers?.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  if (!headerKey) {
    return res.status(401).json({
      verified: false,
      code: 'UNAUTHORIZED_VERIFIER',
      reasonCode: 'UNAUTHORIZED_VERIFIER',
      error: 'Missing verifier API key. Provide x-verifier-api-key or Bearer token.',
    });
  }

  const expectedBuf = Buffer.from(configuredKey, 'utf8');
  const providedBuf = Buffer.from(String(headerKey), 'utf8');
  const valid =
    expectedBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!valid) {
    return res.status(401).json({
      verified: false,
      code: 'UNAUTHORIZED_VERIFIER',
      reasonCode: 'UNAUTHORIZED_VERIFIER',
      error: 'Invalid verifier API key.',
    });
  }

  return next();
}
