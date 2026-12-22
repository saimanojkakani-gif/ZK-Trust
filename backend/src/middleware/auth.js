import { verifyAuthToken, logAdminAction } from '../services/authService.js';
import { query } from '../db/index.js';
import { config } from '../config/index.js';

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

/**
 * Populates req.user if a valid Bearer JWT is present without blocking anonymous requests.
 * Never trusts any user identity field from req.body.
 */
export function attachAuthIfPresent(req, res, next) {
  const token = extractBearerToken(req);
  if (token) {
    const verified = verifyAuthToken(token);
    if (verified.valid) {
      req.user = {
        id: verified.user.sub,
        username: verified.user.username,
        email: verified.user.email,
        role: verified.user.role,
      };
    }
  }
  return next();
}

/**
 * Strictly requires a valid authenticated Bearer JWT token (HTTP 401 otherwise).
 */
export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    logAdminAction({
      userId: null,
      userRole: 'UNAUTHENTICATED',
      action: 'AUTH_REQUIRED',
      resource: `${req.method} ${req.originalUrl || req.path || ''}`,
      status: 'DENIED',
      details: 'Missing Authorization Bearer token',
    });
    return res.status(401).json({
      code: 'UNAUTHENTICATED',
      error: 'Authentication required. Please sign in to obtain a Bearer token.',
    });
  }

  const verified = verifyAuthToken(token);
  if (!verified.valid) {
    logAdminAction({
      userId: null,
      userRole: 'UNAUTHENTICATED',
      action: 'INVALID_TOKEN',
      resource: `${req.method} ${req.originalUrl || req.path || ''}`,
      status: 'DENIED',
      details: verified.error,
    });
    return res.status(401).json({
      code: 'INVALID_TOKEN',
      error: verified.error,
    });
  }

  // Enforce session invalidation after password reset via token_version check
  try {
    const userRes = await query(
      'SELECT is_active, token_version FROM users WHERE id = $1 LIMIT 1',
      [parseInt(verified.user.sub, 10)]
    );
    if (userRes.rows.length > 0) {
      const dbUser = userRes.rows[0];
      if (!dbUser.is_active) {
        return res.status(401).json({
          code: 'ACCOUNT_DISABLED',
          error: 'This account has been deactivated.',
        });
      }
      const dbTv = Number(dbUser.token_version ?? 0);
      const tokenTv = Number(verified.user.tv ?? 0);
      if (tokenTv !== dbTv) {
        logAdminAction({
          userId: verified.user.sub,
          userRole: verified.user.role,
          action: 'REVOKED_TOKEN_USED',
          resource: `${req.method} ${req.originalUrl || req.path || ''}`,
          status: 'DENIED',
          details: 'Session invalidated after password change',
        });
        return res.status(401).json({
          code: 'TOKEN_REVOKED',
          error: 'Your session was invalidated because your password was changed. Please sign in again.',
        });
      }
    }
  } catch {
    // Do not crash if transient lookup fails
  }

  req.user = {
    id: verified.user.sub,
    username: verified.user.username,
    email: verified.user.email,
    role: verified.user.role,
  };
  return next();
}

/**
 * Strictly requires the authenticated user to hold one of the allowed roles (HTTP 403 otherwise).
 */
export function requireRole(...allowedRoles) {
  const normalized = allowedRoles.map((r) => String(r).toUpperCase());

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        code: 'UNAUTHENTICATED',
        error: 'Authentication required.',
      });
    }

    if (!normalized.includes(String(req.user.role).toUpperCase())) {
      logAdminAction({
        userId: req.user.id,
        userRole: req.user.role,
        action: 'FORBIDDEN_ACCESS',
        resource: `${req.method} ${req.originalUrl || req.path || ''}`,
        status: 'DENIED',
        details: `Role ${req.user.role} attempted action requiring [${normalized.join(', ')}]`,
      });
      return res.status(403).json({
        code: 'FORBIDDEN',
        error: `Access denied. Role '${req.user.role}' is not authorized for this resource. Required: ${normalized.join(' or ')}.`,
      });
    }

    return next();
  };
}

/**
 * Backward-compatible RBAC guard for existing R1/R2/R3 routes:
 * - Always validates Bearer token and role when a token IS provided (returns 401/403).
 * - Always requires authentication and role when ENFORCE_RBAC=true.
 * - Passes through unchanged when ENFORCE_RBAC is false and no token is sent, preserving R1/R2/R3 compatibility.
 */
export function optionalRbac(...allowedRoles) {
  const roleCheck = requireRole(...allowedRoles);

  return (req, res, next) => {
    const token = extractBearerToken(req);
    const enforce = config.auth.enforceRbac || process.env.ENFORCE_RBAC === 'true';

    if (!token && !enforce) {
      return next();
    }

    return requireAuth(req, res, (err) => {
      if (err) return next(err);
      return roleCheck(req, res, next);
    });
  };
}
