import crypto from 'crypto';
import { query } from '../db/index.js';
import { logAdminAction } from '../services/authService.js';
import { syncExpiredCredentials } from '../services/credentialLifecycleService.js';

/**
 * POST /api/credentials/renewal-request
 * Holder submits a credential renewal request for issuer authorization.
 * Revoked credentials cannot be renewed to prevent bypassing revocation.
 */
export async function requestRenewal(req, res) {
  try {
    const { credentialId, reason = 'Credential approaching expiration or expired' } = req.body || {};

    if (!credentialId || typeof credentialId !== 'string' || !credentialId.trim()) {
      return res.status(400).json({ error: 'credentialId is required to request renewal.' });
    }

    const cleanCredId = credentialId.trim();
    await syncExpiredCredentials();

    const credRes = await query(
      `SELECT c.credential_id, c.issuer_id, c.credential_type, c.status, c.expires_at,
              c.holder_user_id, c.holder_email, r.reason AS revocation_reason
       FROM credentials c
       LEFT JOIN credential_revocations r ON c.credential_id = r.credential_id
       WHERE c.credential_id = $1
       LIMIT 1`,
      [cleanCredId]
    );

    if (credRes.rows.length === 0) {
      return res.status(404).json({ error: `Credential '${cleanCredId}' was not found.` });
    }

    const cred = credRes.rows[0];
    if (cred.status === 'REVOKED' || cred.revocation_reason) {
      return res.status(400).json({
        code: 'CREDENTIAL_REVOKED',
        error: 'Revoked credentials cannot be renewed. Please contact the authorized issuer for a new assessment.',
      });
    }

    // Prevent duplicate pending renewal requests for the same credential
    const existingRes = await query(
      `SELECT request_id, status, created_at
       FROM credential_renewal_requests
       WHERE credential_id = $1 AND status = 'PENDING'
       LIMIT 1`,
      [cleanCredId]
    );
    if (existingRes.rows.length > 0) {
      return res.status(409).json({
        code: 'RENEWAL_ALREADY_PENDING',
        error: 'A renewal request for this credential is already pending issuer review.',
        request: existingRes.rows[0],
      });
    }

    const holderUserId = req.user?.id ? parseInt(req.user.id, 10) : cred.holder_user_id || null;
    const holderEmail = (
      req.user?.email ||
      cred.holder_email ||
      (typeof req.body?.holderEmail === 'string' ? req.body.holderEmail.trim().toLowerCase() : '')
    ) || null;

    const requestId = 'ren_' + crypto.randomUUID();
    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : 'Renewal requested';

    await query(
      `INSERT INTO credential_renewal_requests
        (request_id, credential_id, holder_user_id, holder_email, issuer_id, credential_type, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')`,
      [requestId, cleanCredId, holderUserId, holderEmail, cred.issuer_id, cred.credential_type, cleanReason]
    );

    await logAdminAction({
      userId: req.user?.id || null,
      userRole: req.user?.role || 'HOLDER',
      action: 'CREDENTIAL_RENEWAL_REQUESTED',
      resource: 'POST /api/credentials/renewal-request',
      status: 'SUCCESS',
      details: { requestId, credentialId: cleanCredId, issuerId: cred.issuer_id },
    });

    return res.status(201).json({
      message: 'Credential renewal request submitted and awaiting issuer authorization.',
      renewalRequest: {
        requestId,
        credentialId: cleanCredId,
        issuerId: cred.issuer_id,
        credentialType: cred.credential_type,
        status: 'PENDING',
        reason: cleanReason,
      },
    });
  } catch (err) {
    console.error('Renewal request error:', err.message);
    return res.status(500).json({ error: `Failed to submit renewal request: ${err.message}` });
  }
}

/**
 * GET /api/credentials/renewal-requests
 * Lists renewal requests (optionally filtered by issuerId or status).
 */
export async function listRenewalRequests(req, res) {
  try {
    const { issuerId, status } = req.query;
    let sql = `
      SELECT rr.request_id, rr.credential_id, rr.holder_user_id, rr.holder_email,
             rr.issuer_id, rr.credential_type, rr.reason, rr.status,
             rr.replacement_credential_id, rr.resolution_note,
             rr.created_at AS requested_at, rr.resolved_at, rr.updated_at,
             c.status AS credential_status, c.issued_at AS credential_issued_at,
             c.expires_at AS credential_expires_at,
             i.name AS issuer_name
      FROM credential_renewal_requests rr
      LEFT JOIN credentials c ON rr.credential_id = c.credential_id
      LEFT JOIN issuers i ON rr.issuer_id = i.issuer_id
      WHERE 1=1
    `;
    const params = [];

    if (issuerId) {
      params.push(String(issuerId));
      sql += ` AND rr.issuer_id = $${params.length}`;
    }
    if (status) {
      params.push(String(status).toUpperCase());
      sql += ` AND rr.status = $${params.length}`;
    }

    sql += ` ORDER BY rr.created_at DESC LIMIT 100`;

    const result = await query(sql, params);
    return res.json({ renewalRequests: result.rows });
  } catch (err) {
    return res.status(500).json({ error: `Failed to list renewal requests: ${err.message}` });
  }
}

/**
 * POST /api/credentials/renewal-requests/:requestId/resolve
 * Authorized issuer (or admin) approves, fulfills with a replacement credential, or rejects a renewal request.
 * Never mutates the original credential's expiration date or audit history.
 */
export async function resolveRenewalRequest(req, res) {
  try {
    const { requestId } = req.params;
    const { action, resolutionNote = '', replacementCredentialId = null } = req.body || {};

    const normalizedAction = String(action || '').toUpperCase();
    if (!['APPROVED', 'REJECTED', 'FULFILLED'].includes(normalizedAction)) {
      return res.status(400).json({
        error: "Invalid action. Must be 'APPROVED', 'REJECTED', or 'FULFILLED'.",
      });
    }

    const rrRes = await query(
      `SELECT rr.request_id, rr.credential_id, rr.issuer_id, rr.status,
              c.status AS credential_status
       FROM credential_renewal_requests rr
       LEFT JOIN credentials c ON rr.credential_id = c.credential_id
       WHERE rr.request_id = $1
       LIMIT 1`,
      [requestId]
    );

    if (rrRes.rows.length === 0) {
      return res.status(404).json({ error: `Renewal request '${requestId}' not found.` });
    }

    const existing = rrRes.rows[0];
    if (existing.status === 'REJECTED' || existing.status === 'FULFILLED') {
      return res.status(400).json({
        error: `Renewal request '${requestId}' is already finalized (${existing.status}).`,
      });
    }

    if (
      (normalizedAction === 'APPROVED' || normalizedAction === 'FULFILLED') &&
      existing.credential_status === 'REVOKED'
    ) {
      return res.status(400).json({
        code: 'CREDENTIAL_REVOKED',
        error: 'Cannot approve or fulfill renewal for a revoked credential.',
      });
    }

    if (replacementCredentialId) {
      const repRes = await query(
        'SELECT credential_id, status FROM credentials WHERE credential_id = $1 LIMIT 1',
        [String(replacementCredentialId).trim()]
      );
      if (repRes.rows.length === 0) {
        return res.status(400).json({
          error: `Replacement credential '${replacementCredentialId}' does not exist.`,
        });
      }
      if (repRes.rows[0].status === 'REVOKED') {
        return res.status(400).json({
          error: 'Replacement credential cannot be revoked.',
        });
      }
    }

    const resolvedBy = req.user?.id ? parseInt(req.user.id, 10) : null;
    const cleanNote = typeof resolutionNote === 'string' ? resolutionNote.trim().slice(0, 500) : '';
    const cleanReplacementId = replacementCredentialId ? String(replacementCredentialId).trim() : null;
    const resolvedAt = new Date().toISOString();

    await query(
      `UPDATE credential_renewal_requests
       SET status = $1,
           resolution_note = $2,
           replacement_credential_id = COALESCE($3, replacement_credential_id),
           resolved_by = $4,
           resolved_at = $5,
           updated_at = $5
       WHERE request_id = $6`,
      [normalizedAction, cleanNote, cleanReplacementId, resolvedBy, resolvedAt, requestId]
    );

    await logAdminAction({
      userId: req.user?.id || null,
      userRole: req.user?.role || 'ISSUER',
      action: `CREDENTIAL_RENEWAL_${normalizedAction}`,
      resource: `POST /api/credentials/renewal-requests/${requestId}/resolve`,
      status: 'SUCCESS',
      details: {
        requestId,
        credentialId: existing.credential_id,
        replacementCredentialId: cleanReplacementId,
      },
    });

    return res.json({
      message: `Renewal request marked as ${normalizedAction}.`,
      renewalRequest: {
        requestId,
        credentialId: existing.credential_id,
        status: normalizedAction,
        replacementCredentialId: cleanReplacementId,
        resolutionNote: cleanNote,
        resolvedAt,
      },
    });
  } catch (err) {
    console.error('Resolve renewal error:', err.message);
    return res.status(500).json({ error: `Failed to resolve renewal request: ${err.message}` });
  }
}

/**
 * GET /api/admin/expiration-reminder-stats
 * Strictly ADMIN-only summary of credential expiration lifecycle, email reminder deliveries, and renewals.
 */
export async function getExpirationReminderStats(req, res) {
  try {
    await syncExpiredCredentials();
    const soonThreshold = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const credStatsRes = await query(
      `SELECT
        COUNT(*) AS total,
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active,
        COUNT(CASE WHEN status = 'ACTIVE' AND expires_at <= $1 THEN 1 END) AS expiring_soon,
        COUNT(CASE WHEN status = 'EXPIRED' THEN 1 END) AS expired,
        COUNT(CASE WHEN status = 'REVOKED' THEN 1 END) AS revoked
       FROM credentials`,
      [soonThreshold]
    );

    const reminderStatsRes = await query(
      `SELECT
        COUNT(CASE WHEN delivery_status = 'SENT' THEN 1 END) AS sent,
        COUNT(CASE WHEN delivery_status = 'FAILED' THEN 1 END) AS failed,
        COUNT(CASE WHEN reminder_type = 'REMINDER_7_DAYS' AND delivery_status = 'SENT' THEN 1 END) AS sent_7_days,
        COUNT(CASE WHEN reminder_type = 'REMINDER_2_DAYS' AND delivery_status = 'SENT' THEN 1 END) AS sent_2_days,
        COUNT(CASE WHEN reminder_type = 'EXPIRED' AND delivery_status = 'SENT' THEN 1 END) AS sent_expired
       FROM credential_email_reminders`
    );

    const renewalStatsRes = await query(
      `SELECT
        COUNT(*) AS total,
        COUNT(CASE WHEN status = 'PENDING' THEN 1 END) AS pending,
        COUNT(CASE WHEN status = 'APPROVED' THEN 1 END) AS approved,
        COUNT(CASE WHEN status = 'FULFILLED' THEN 1 END) AS fulfilled,
        COUNT(CASE WHEN status = 'REJECTED' THEN 1 END) AS rejected
       FROM credential_renewal_requests`
    );

    const c = credStatsRes.rows[0] || {};
    const r = reminderStatsRes.rows[0] || {};
    const n = renewalStatsRes.rows[0] || {};

    return res.json({
      credentials: {
        total: Number(c.total || 0),
        active: Number(c.active || 0),
        expiringSoon: Number(c.expiring_soon || 0),
        expired: Number(c.expired || 0),
        revoked: Number(c.revoked || 0),
      },
      reminders: {
        sent: Number(r.sent || 0),
        failed: Number(r.failed || 0),
        byType: {
          REMINDER_7_DAYS: Number(r.sent_7_days || 0),
          REMINDER_2_DAYS: Number(r.sent_2_days || 0),
          EXPIRED: Number(r.sent_expired || 0),
        },
      },
      renewals: {
        total: Number(n.total || 0),
        pending: Number(n.pending || 0),
        approved: Number(n.approved || 0),
        fulfilled: Number(n.fulfilled || 0),
        rejected: Number(n.rejected || 0),
      },
    });
  } catch (err) {
    console.error('Expiration stats error:', err.message);
    return res.status(500).json({ error: `Failed to fetch expiration and reminder statistics: ${err.message}` });
  }
}
