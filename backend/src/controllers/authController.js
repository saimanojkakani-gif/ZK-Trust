import { query, isUsingInMemoryDb } from '../db/index.js';
import {
  hashPassword,
  verifyPassword,
  signAuthToken,
  logAdminAction,
  VALID_ROLES,
} from '../services/authService.js';
import { getBlockchainStatus } from '../services/blockchainService.js';
import { recordAuthEvent } from '../services/analyticsService.js';

/**
 * Strips any secret fields from a user DB row before returning over HTTP.
 */
function toSafeUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

/**
 * POST /api/auth/register
 * Registers a new HOLDER, ISSUER, or VERIFIER account with scrypt-hashed password.
 * Self-registration as ADMIN is strictly blocked by validateRegisterInput.
 */
export async function registerUser(req, res) {
  try {
    const { username, email, password, role = 'HOLDER' } = req.body;

    const existing = await query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2) LIMIT 1',
      [email, username]
    );
    if (existing.rows.length > 0) {
      await logAdminAction({
        userRole: 'ANONYMOUS',
        action: 'USER_REGISTER',
        resource: 'POST /api/auth/register',
        status: 'FAILURE',
        details: { email, reason: 'Duplicate email or username' },
      });
      return res.status(409).json({
        code: 'USER_EXISTS',
        error: 'An account with this email or username already exists.',
      });
    }

    const passwordHash = hashPassword(password);
    const inserted = await query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id, username, email, role, is_active, created_at`,
      [username, email.toLowerCase(), passwordHash, role]
    );

    const safeUser = toSafeUser(inserted.rows[0]);
    const tokenInfo = signAuthToken(safeUser);

    await logAdminAction({
      userId: safeUser.id,
      userRole: safeUser.role,
      action: 'USER_REGISTER',
      resource: 'POST /api/auth/register',
      status: 'SUCCESS',
      details: { username: safeUser.username, role: safeUser.role },
    });

    return res.status(201).json({
      message: 'Account registered successfully.',
      user: safeUser,
      token: tokenInfo.token,
      expiresAt: tokenInfo.expiresAt,
      expiresIn: tokenInfo.expiresIn,
    });
  } catch (err) {
    console.error('Register user error:', err.message);
    return res.status(500).json({ error: 'Registration failed due to a server error.' });
  }
}

/**
 * POST /api/auth/login
 * Authenticates a user via timing-safe scrypt verification and issues a signed JWT.
 * Never exposes password hashes, salts, or secrets in responses or logs.
 */
export async function loginUser(req, res) {
  try {
    const { email, username, password } = req.body;
    const identifier = String(email || username || '').trim().toLowerCase();

    const result = await query(
      `SELECT id, username, email, password_hash, role, is_active, token_version, created_at
       FROM users
       WHERE LOWER(email) = $1 OR LOWER(username) = $1
       LIMIT 1`,
      [identifier]
    );

    if (result.rows.length === 0) {
      await recordAuthEvent({
        eventType: 'LOGIN',
        status: 'FAILURE',
        failureCategory: 'INVALID_CREDENTIALS',
      });
      await logAdminAction({
        userRole: 'UNAUTHENTICATED',
        action: 'USER_LOGIN',
        resource: 'POST /api/auth/login',
        status: 'FAILURE',
        details: { identifier, reason: 'Account not found' },
      });
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email/username or password.',
      });
    }

    const row = result.rows[0];
    if (!row.is_active) {
      await recordAuthEvent({
        userId: row.id,
        eventType: 'LOGIN',
        status: 'FAILURE',
        failureCategory: 'ACCOUNT_DISABLED',
      });
      await logAdminAction({
        userId: row.id,
        userRole: row.role,
        action: 'USER_LOGIN',
        resource: 'POST /api/auth/login',
        status: 'DENIED',
        details: 'Attempted login to deactivated account',
      });
      return res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        error: 'This account has been deactivated.',
      });
    }

    const isPasswordValid = verifyPassword(password, row.password_hash);
    if (!isPasswordValid) {
      await recordAuthEvent({
        userId: row.id,
        eventType: 'LOGIN',
        status: 'FAILURE',
        failureCategory: 'INVALID_CREDENTIALS',
      });
      await logAdminAction({
        userId: row.id,
        userRole: row.role,
        action: 'USER_LOGIN',
        resource: 'POST /api/auth/login',
        status: 'FAILURE',
        details: 'Incorrect password',
      });
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email/username or password.',
      });
    }

    const safeUser = toSafeUser(row);
    const tokenInfo = signAuthToken({ ...safeUser, token_version: row.token_version ?? 0 });

    await recordAuthEvent({
      userId: safeUser.id,
      eventType: 'LOGIN',
      status: 'SUCCESS',
      failureCategory: 'NONE',
    });
    await logAdminAction({
      userId: safeUser.id,
      userRole: safeUser.role,
      action: 'USER_LOGIN',
      resource: 'POST /api/auth/login',
      status: 'SUCCESS',
      details: { username: safeUser.username, role: safeUser.role },
    });

    return res.json({
      message: `Signed in successfully as ${safeUser.role}.`,
      user: safeUser,
      token: tokenInfo.token,
      expiresAt: tokenInfo.expiresAt,
      expiresIn: tokenInfo.expiresIn,
    });
  } catch (err) {
    await recordAuthEvent({
      eventType: 'LOGIN',
      status: 'ERROR',
      failureCategory: 'SERVER_ERROR',
    });
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Login failed due to a server error.' });
  }
}

/**
 * POST /api/auth/logout
 * Authenticated logout event logged to admin_audit_logs.
 */
export async function logoutUser(req, res) {
  await logAdminAction({
    userId: req.user?.id,
    userRole: req.user?.role,
    action: 'USER_LOGOUT',
    resource: 'POST /api/auth/logout',
    status: 'SUCCESS',
    details: { username: req.user?.username },
  });
  return res.json({ message: 'Signed out successfully.' });
}

/**
 * GET /api/auth/me
 * Returns current authenticated user profile (zero sensitive fields).
 */
export async function getCurrentUser(req, res) {
  try {
    const result = await query(
      `SELECT id, username, email, role, is_active, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [parseInt(req.user.id, 10)]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User account not found.' });
    }
    return res.json({ user: toSafeUser(result.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load user profile.' });
  }
}

/**
 * GET /api/admin/audit-logs (ADMIN role ONLY)
 * Returns critical security and administrative audit records with zero secrets/PII payloads.
 */
export async function getAdminAuditLogs(req, res) {
  try {
    const { role, action, status, userId, limit = 50, offset = 0 } = req.query || {};

    let sql = `
      SELECT id, user_id, user_role, action, resource, status, details, created_at
      FROM admin_audit_logs
      WHERE 1=1
    `;
    const params = [];

    if (role) {
      params.push(String(role).toUpperCase());
      sql += ` AND user_role = $${params.length}`;
    }
    if (action) {
      params.push(`%${String(action)}%`);
      sql += ` AND action ILIKE $${params.length}`;
    }
    if (status) {
      params.push(String(status).toUpperCase());
      sql += ` AND status = $${params.length}`;
    }
    if (userId) {
      params.push(String(userId));
      sql += ` AND user_id = $${params.length}`;
    }

    sql += ' ORDER BY created_at DESC, id DESC';

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);

    params.push(parsedLimit);
    sql += ` LIMIT $${params.length}`;
    params.push(parsedOffset);
    sql += ` OFFSET $${params.length}`;

    const result = await query(sql, params);

    await logAdminAction({
      userId: req.user?.id,
      userRole: req.user?.role,
      action: 'VIEW_ADMIN_AUDIT_LOGS',
      resource: 'GET /api/admin/audit-logs',
      status: 'SUCCESS',
      details: { returned: result.rows.length },
    });

    return res.json({
      logs: result.rows,
      count: result.rows.length,
      limit: parsedLimit,
      offset: parsedOffset,
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch admin audit logs: ${err.message}` });
  }
}

/**
 * GET /api/admin/users (ADMIN role ONLY)
 * Returns safe user directory — NEVER returns password_hash or secrets.
 */
export async function getAdminUsers(req, res) {
  try {
    const result = await query(
      `SELECT id, username, email, role, is_active, created_at
       FROM users
       ORDER BY created_at ASC`
    );
    return res.json({ users: result.rows.map(toSafeUser) });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch users: ${err.message}` });
  }
}

/**
 * PATCH /api/admin/users/:id/status (ADMIN role ONLY)
 * Activates or deactivates a user account. Prevents admin self-deactivation.
 */
export async function updateUserStatus(req, res) {
  try {
    const targetId = parseInt(req.params.id, 10);
    const { isActive } = req.body || {};
    if (!Number.isInteger(targetId) || targetId <= 0 || typeof isActive !== 'boolean') {
      return res.status(400).json({
        code: 'INVALID_INPUT',
        error: 'Valid numeric user ID and boolean isActive field are required.',
      });
    }

    if (String(targetId) === String(req.user?.id) && isActive === false) {
      return res.status(400).json({
        code: 'SELF_DEACTIVATE_BLOCKED',
        error: 'Administrators cannot deactivate their own active account.',
      });
    }

    const updated = await query(
      `UPDATE users SET is_active = $1 WHERE id = $2
       RETURNING id, username, email, role, is_active, created_at`,
      [isActive, targetId]
    );
    if (updated.rows.length === 0) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User account not found.' });
    }

    const safeUser = toSafeUser(updated.rows[0]);
    await logAdminAction({
      userId: req.user?.id,
      userRole: req.user?.role,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      resource: `PATCH /api/admin/users/${targetId}/status`,
      status: 'SUCCESS',
      details: { targetUserId: targetId, targetRole: safeUser.role, isActive },
    });

    return res.json({
      message: `Account ${isActive ? 'activated' : 'deactivated'} successfully.`,
      user: safeUser,
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to update user status: ${err.message}` });
  }
}

/**
 * PATCH /api/admin/users/:id/role (ADMIN role ONLY)
 * Assigns a role to a user with strict audit logging.
 * Prevents self-demoting the last remaining ADMIN account.
 */
export async function updateUserRole(req, res) {
  try {
    const targetId = parseInt(req.params.id, 10);
    const nextRole = String(req.body?.role || '').trim().toUpperCase();

    if (!Number.isInteger(targetId) || targetId <= 0 || !VALID_ROLES.includes(nextRole)) {
      return res.status(400).json({
        code: 'INVALID_INPUT',
        error: `Valid user ID and role (${VALID_ROLES.join(', ')}) are required.`,
      });
    }

    const existingRes = await query(
      'SELECT id, username, email, role, is_active, created_at FROM users WHERE id = $1 LIMIT 1',
      [targetId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User account not found.' });
    }

    const previousRole = existingRes.rows[0].role;
    if (previousRole === 'ADMIN' && nextRole !== 'ADMIN') {
      const adminsRes = await query(`SELECT id FROM users WHERE role = 'ADMIN' AND is_active = true`);
      if (adminsRes.rows.length <= 1) {
        return res.status(400).json({
          code: 'LAST_ADMIN_PROTECTED',
          error: 'Cannot demote the last active ADMIN account.',
        });
      }
    }

    const updated = await query(
      `UPDATE users SET role = $1 WHERE id = $2
       RETURNING id, username, email, role, is_active, created_at`,
      [nextRole, targetId]
    );
    const safeUser = toSafeUser(updated.rows[0]);

    await logAdminAction({
      userId: req.user?.id,
      userRole: req.user?.role,
      action: 'USER_ROLE_CHANGED',
      resource: `PATCH /api/admin/users/${targetId}/role`,
      status: 'SUCCESS',
      details: { targetUserId: targetId, previousRole, newRole: nextRole },
    });

    return res.json({
      message: `User role updated from ${previousRole} to ${nextRole}.`,
      user: safeUser,
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to update user role: ${err.message}` });
  }
}

/**
 * GET /api/admin/overview (ADMIN role ONLY)
 * Computes live platform-wide statistics without ever exposing private witness data.
 */
export async function getAdminOverview(req, res) {
  try {
    const [usersRes, issuersRes, credsRes, revRes, verReqRes, logsRes, secLogsRes, blockchain] =
      await Promise.all([
        query('SELECT id, role, is_active FROM users'),
        query('SELECT issuer_id, name, issuer_type, is_active, onchain_address, created_at FROM issuers'),
        query('SELECT credential_id, issuer_id, credential_type, status, issued_at, expires_at FROM credentials'),
        query('SELECT id, credential_id, issuer_id, revoked_at FROM credential_revocations'),
        query('SELECT request_id, status FROM verification_requests'),
        query('SELECT id, verifier_id, verifier_name, credential_type, result, reason_code, nonce_status, verified_at FROM verification_logs ORDER BY verified_at DESC'),
        query('SELECT id, user_id, user_role, action, resource, status, details, created_at FROM admin_audit_logs ORDER BY created_at DESC, id DESC LIMIT 10'),
        getBlockchainStatus().catch(() => null),
      ]);

    const users = usersRes.rows;
    const roleCounts = { ISSUER: 0, HOLDER: 0, VERIFIER: 0, ADMIN: 0 };
    let activeUsers = 0;
    let inactiveUsers = 0;
    for (const u of users) {
      if (roleCounts[u.role] !== undefined) roleCounts[u.role]++;
      if (u.is_active) activeUsers++;
      else inactiveUsers++;
    }

    const creds = credsRes.rows;
    const credByType = { AGE: 0, STUDENT: 0, KYC: 0, HUMAN: 0 };
    const credByStatus = { ACTIVE: 0, REVOKED: 0, EXPIRED: 0 };
    for (const c of creds) {
      const t = c.credential_type || 'AGE';
      credByType[t] = (credByType[t] || 0) + 1;
      const st = c.status || 'ACTIVE';
      credByStatus[st] = (credByStatus[st] || 0) + 1;
    }

    const logs = logsRes.rows;
    let validVerifications = 0;
    let rejectedVerifications = 0;
    let replayAttempts = 0;
    for (const l of logs) {
      if (l.result === 'VALID') validVerifications++;
      else rejectedVerifications++;
      if (l.reason_code === 'REPLAY_DETECTED' || l.nonce_status === 'ALREADY_CONSUMED') {
        replayAttempts++;
      }
    }

    return res.json({
      stats: {
        users: {
          total: users.length,
          active: activeUsers,
          inactive: inactiveUsers,
          byRole: roleCounts,
        },
        issuers: {
          total: issuersRes.rows.length,
          active: issuersRes.rows.filter((i) => i.is_active).length,
          onChain: issuersRes.rows.filter((i) => Boolean(i.onchain_address)).length,
        },
        credentials: {
          total: creds.length,
          byType: credByType,
          byStatus: credByStatus,
          revocations: revRes.rows.length,
        },
        verifications: {
          totalRequests: verReqRes.rows.length,
          totalAttempts: logs.length,
          valid: validVerifications,
          rejected: rejectedVerifications,
          replayAttempts,
        },
      },
      issuers: issuersRes.rows,
      recentSecurityEvents: secLogsRes.rows,
      recentVerifications: logs.slice(0, 8),
      blockchain,
      system: {
        databaseMode: isUsingInMemoryDb() ? 'pg-mem (embedded)' : 'PostgreSQL',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to compute admin overview: ${err.message}` });
  }
}

/**
 * GET /api/admin/verifiers (ADMIN role ONLY)
 * Returns verifier accounts and aggregate verification activity from verification_logs.
 */
export async function getAdminVerifiers(req, res) {
  try {
    const [usersRes, logsRes] = await Promise.all([
      query(`SELECT id, username, email, role, is_active, created_at FROM users WHERE role = 'VERIFIER' ORDER BY created_at ASC`),
      query('SELECT verifier_id, verifier_name, result, reason_code, verified_at FROM verification_logs'),
    ]);

    const activityMap = new Map();
    for (const l of logsRes.rows) {
      const key = l.verifier_id || 'unknown';
      const entry = activityMap.get(key) || {
        verifierId: key,
        verifierName: l.verifier_name || key,
        total: 0,
        valid: 0,
        rejected: 0,
        replayAttempts: 0,
        lastVerifiedAt: null,
      };
      entry.total++;
      if (l.result === 'VALID') entry.valid++;
      else entry.rejected++;
      if (l.reason_code === 'REPLAY_DETECTED') entry.replayAttempts++;
      if (!entry.lastVerifiedAt || new Date(l.verified_at) > new Date(entry.lastVerifiedAt)) {
        entry.lastVerifiedAt = l.verified_at;
      }
      activityMap.set(key, entry);
    }

    return res.json({
      accounts: usersRes.rows.map(toSafeUser),
      verifierActivity: Array.from(activityMap.values()),
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch verifier activity: ${err.message}` });
  }
}

/**
 * GET /api/admin/system-health (ADMIN role ONLY)
 * Returns live backend, database latency, memory, and blockchain registry telemetry.
 */
export async function getSystemHealth(req, res) {
  try {
    const dbStart = Date.now();
    await query('SELECT 1 AS ok');
    const dbLatencyMs = Date.now() - dbStart;
    const mem = process.memoryUsage();
    const blockchain = await getBlockchainStatus().catch(() => ({ mode: 'UNAVAILABLE' }));

    return res.json({
      status: 'HEALTHY',
      service: 'ZK-Trust Backend Core',
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      database: {
        status: 'CONNECTED',
        mode: isUsingInMemoryDb() ? 'Embedded pg-mem' : 'PostgreSQL',
        latencyMs: dbLatencyMs,
      },
      memory: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
      },
      blockchain,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ status: 'DEGRADED', error: err.message });
  }
}

/**
 * Lightweight role-gate verification endpoints for RBAC verification & UI checks.
 */
export function getRoleGateResponse(requiredLabel) {
  return (req, res) => {
    return res.json({
      authorized: true,
      requiredRole: requiredLabel,
      user: {
        id: req.user.id,
        username: req.user.username,
        role: req.user.role,
      },
      timestamp: new Date().toISOString(),
    });
  };
}
