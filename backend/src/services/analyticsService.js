import { query, isUsingInMemoryDb } from '../db/index.js';
import { getBlockchainStatus } from './blockchainService.js';

let healthIntervalHandle = null;

/**
 * Computes statistical helpers over a numeric array. Returns null when empty (never fabricates 0).
 */
export function calcAverage(values) {
  if (!values || values.length === 0) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 100) / 100;
}

export function calcMedian(values) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(val * 100) / 100;
}

export function calcP95(values) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[Math.max(0, idx)] * 100) / 100;
}

/**
 * Builds parameterized SQL time range bounds from query params.
 * Supported ranges: '24h', '7d', '30d', 'all', or explicit startDate / endDate.
 */
export function parseTimeRange({ range = 'all', startDate = null, endDate = null } = {}) {
  const now = new Date();
  let start = null;
  let end = null;

  if (startDate || endDate) {
    if (startDate) {
      const parsed = new Date(startDate);
      if (!isNaN(parsed.getTime())) start = parsed;
    }
    if (endDate) {
      const parsed = new Date(endDate);
      if (!isNaN(parsed.getTime())) {
        // Include entire end day if date-only string provided
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate))) {
          parsed.setHours(23, 59, 59, 999);
        }
        end = parsed;
      }
    }
    return { start, end, label: 'custom' };
  }

  const normalized = String(range || 'all').toLowerCase();
  if (normalized === '24h') start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  else if (normalized === '7d') start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  else if (normalized === '30d') start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  return { start, end, label: ['24h', '7d', '30d'].includes(normalized) ? normalized : 'all' };
}

function appendTimeFilters(params, column, { start, end }) {
  let clause = '';
  if (start) {
    params.push(start.toISOString());
    clause += ` AND ${column} >= $${params.length}`;
  }
  if (end) {
    params.push(end.toISOString());
    clause += ` AND ${column} <= $${params.length}`;
  }
  return clause;
}

function formatDayBucket(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return 'unknown';
  return d.toISOString().slice(0, 10);
}

/**
 * Non-blocking metric recorder. Fails silently so telemetry NEVER breaks crypto or API operations.
 */
export async function recordPerformanceMetric({
  metricType,
  metricValue,
  operationId = null,
  outcome = 'OK',
  credentialType = null,
  dataSource = 'PRODUCTION',
}) {
  try {
    const num = Number(metricValue);
    if (!Number.isFinite(num) || num < 0 || num > 600000) return;

    const safeSource = String(dataSource || 'PRODUCTION').toUpperCase() === 'BENCHMARK' ? 'BENCHMARK' : 'PRODUCTION';
    const safeCredType = credentialType ? String(credentialType).toUpperCase().slice(0, 32) : null;

    await query(
      `INSERT INTO performance_metrics (metric_type, metric_value, operation_id, outcome, credential_type, data_source, timestamp)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)`,
      [
        String(metricType || 'UNKNOWN').slice(0, 64),
        Math.round(num * 100) / 100,
        operationId ? String(operationId).slice(0, 128) : null,
        String(outcome || 'OK').toUpperCase().slice(0, 32),
        safeCredType,
        safeSource,
      ]
    );
  } catch (err) {
    // Never interrupt caller
  }
}

/**
 * Non-blocking authentication event recorder (ZERO passwords, tokens, or emails).
 */
export async function recordAuthEvent({
  userId = null,
  eventType = 'LOGIN',
  status = 'SUCCESS',
  failureCategory = 'NONE',
}) {
  try {
    await query(
      `INSERT INTO authentication_events (user_id, event_type, status, failure_category, timestamp)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
      [
        userId ? String(userId).slice(0, 64) : null,
        String(eventType || 'LOGIN').toUpperCase().slice(0, 32),
        String(status || 'FAILURE').toUpperCase().slice(0, 32),
        String(failureCategory || 'NONE').toUpperCase().slice(0, 64),
      ]
    );
  } catch {
    // Never interrupt login flow
  }
}

/**
 * Executes a real lightweight probe against Database, API core, and Blockchain registry
 * and records results in system_health_logs.
 */
export async function recordHealthCheckProbe() {
  const results = [];
  // 1. Database probe
  const dbStart = process.hrtime.bigint();
  let dbUp = true;
  try {
    await query('SELECT 1 AS ok');
  } catch {
    dbUp = false;
  }
  const dbMs = Math.round(Number(process.hrtime.bigint() - dbStart) / 1e6 * 100) / 100;
  results.push({ service: 'DATABASE', status: dbUp ? 'UP' : 'DOWN', ms: dbMs });

  // 2. API Core probe
  results.push({ service: 'API_CORE', status: dbUp ? 'UP' : 'DEGRADED', ms: dbMs });

  // 3. Blockchain registry probe
  const bcStart = process.hrtime.bigint();
  let bcStatus = 'UP';
  try {
    const bc = await getBlockchainStatus();
    if (!bc || bc.mode === 'UNAVAILABLE') bcStatus = 'DEGRADED';
  } catch {
    bcStatus = 'DEGRADED';
  }
  const bcMs = Math.round(Number(process.hrtime.bigint() - bcStart) / 1e6 * 100) / 100;
  results.push({ service: 'BLOCKCHAIN_REGISTRY', status: bcStatus, ms: bcMs });

  for (const r of results) {
    try {
      await query(
        `INSERT INTO system_health_logs (service_name, status, response_time_ms, timestamp)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
        [r.service, r.status, r.ms]
      );
    } catch {
      // Ignore write failures during degraded DB state
    }
  }
  return results;
}

/**
 * Starts periodic health monitoring (default 60s). Uses .unref() so test processes exit cleanly.
 */
export function startHealthMonitor(intervalMs = 60000) {
  if (healthIntervalHandle) return;
  recordHealthCheckProbe().catch(() => {});
  healthIntervalHandle = setInterval(() => {
    recordHealthCheckProbe().catch(() => {});
  }, intervalMs);
  if (typeof healthIntervalHandle.unref === 'function') {
    healthIntervalHandle.unref();
  }
}

export function stopHealthMonitor() {
  if (healthIntervalHandle) {
    clearInterval(healthIntervalHandle);
    healthIntervalHandle = null;
  }
}

/**
 * Aggregates Proof Generation vs Verification times & API response times.
 */
export async function getPerformanceMetricsData(filters = {}) {
  const timeRange = parseTimeRange(filters);
  const credentialType = filters.credentialType ? String(filters.credentialType).toUpperCase() : '';
  const dataSource = filters.source ? String(filters.source).toUpperCase() : 'ALL';

  const params = [];
  let sql = `SELECT id, metric_type, metric_value, operation_id, outcome, credential_type, data_source, timestamp
             FROM performance_metrics WHERE 1=1`;
  sql += appendTimeFilters(params, 'timestamp', timeRange);
  if (credentialType && credentialType !== 'ALL') {
    params.push(credentialType);
    sql += ` AND credential_type = $${params.length}`;
  }
  if (dataSource === 'PRODUCTION' || dataSource === 'BENCHMARK') {
    params.push(dataSource);
    sql += ` AND data_source = $${params.length}`;
  }
  sql += ' ORDER BY timestamp ASC';

  const res = await query(sql, params);
  const rows = res.rows;

  const proofGenVals = [];
  const proofVerifyVals = [];
  const apiVals = [];
  const byCredType = {};
  const apiBuckets = new Map();

  for (const r of rows) {
    const val = Number(r.metric_value);
    if (!Number.isFinite(val)) continue;

    if (r.metric_type === 'PROOF_GEN_MS') {
      proofGenVals.push(val);
      const ct = r.credential_type || 'AGE';
      if (!byCredType[ct]) byCredType[ct] = { credentialType: ct, gen: [], verify: [] };
      byCredType[ct].gen.push(val);
    } else if (r.metric_type === 'PROOF_VERIFY_MS') {
      proofVerifyVals.push(val);
      const ct = r.credential_type || 'AGE';
      if (!byCredType[ct]) byCredType[ct] = { credentialType: ct, gen: [], verify: [] };
      byCredType[ct].verify.push(val);
    } else if (r.metric_type === 'API_RESPONSE_MS') {
      apiVals.push(val);
      const d = new Date(r.timestamp);
      const key =
        timeRange.label === '24h'
          ? d.toISOString().slice(0, 13) + ':00'
          : d.toISOString().slice(0, 10);
      if (!apiBuckets.has(key)) apiBuckets.set(key, []);
      apiBuckets.get(key).push(val);
    }
  }

  const byCredentialType = Object.values(byCredType).map((entry) => ({
    credentialType: entry.credentialType,
    avgGenMs: calcAverage(entry.gen),
    medianGenMs: calcMedian(entry.gen),
    avgVerifyMs: calcAverage(entry.verify),
    medianVerifyMs: calcMedian(entry.verify),
    genSamples: entry.gen.length,
    verifySamples: entry.verify.length,
  }));

  const apiTrend = Array.from(apiBuckets.entries()).map(([bucket, vals]) => ({
    bucket,
    avgMs: calcAverage(vals),
    medianMs: calcMedian(vals),
    p95Ms: calcP95(vals),
    samples: vals.length,
  }));

  const recentEvents = [...rows]
    .reverse()
    .slice(0, 50)
    .map((r) => ({
      id: r.id,
      eventType: r.metric_type,
      timestamp: r.timestamp,
      status: r.outcome,
      durationMs: Number(r.metric_value),
      credentialType: r.credential_type || null,
      dataSource: r.data_source || 'PRODUCTION',
      operationId: r.operation_id || null,
    }));

  return {
    range: timeRange.label,
    proofGeneration: {
      avgMs: calcAverage(proofGenVals),
      medianMs: calcMedian(proofGenVals),
      samples: proofGenVals.length,
    },
    proofVerification: {
      avgMs: calcAverage(proofVerifyVals),
      medianMs: calcMedian(proofVerifyVals),
      samples: proofVerifyVals.length,
    },
    byCredentialType,
    apiResponseTime: {
      avgMs: calcAverage(apiVals),
      medianMs: calcMedian(apiVals),
      p95Ms: calcP95(apiVals),
      samples: apiVals.length,
      trend: apiTrend,
    },
    recentEvents,
  };
}

/**
 * Aggregates Authentication Success Rate separating invalid credentials from server errors & disabled accounts.
 */
export async function getAuthenticationMetricsData(filters = {}) {
  const timeRange = parseTimeRange(filters);
  const params = [];
  let sql = `SELECT id, user_id, event_type, status, failure_category, timestamp
             FROM authentication_events WHERE event_type = 'LOGIN'`;
  sql += appendTimeFilters(params, 'timestamp', timeRange);
  sql += ' ORDER BY timestamp DESC';

  const res = await query(sql, params);
  const rows = res.rows;

  let successfulLogins = 0;
  let invalidCredentialFailures = 0;
  let disabledAccountDenials = 0;
  let serverErrors = 0;

  for (const r of rows) {
    if (r.status === 'SUCCESS') successfulLogins++;
    else if (r.failure_category === 'SERVER_ERROR' || r.status === 'ERROR') serverErrors++;
    else if (r.failure_category === 'ACCOUNT_DISABLED') disabledAccountDenials++;
    else invalidCredentialFailures++;
  }

  // Only valid login attempts (exclude server errors from auth success denominator)
  const validLoginAttempts = successfulLogins + invalidCredentialFailures + disabledAccountDenials;
  const successRatePct =
    validLoginAttempts > 0 ? Math.round((successfulLogins / validLoginAttempts) * 10000) / 100 : null;

  return {
    range: timeRange.label,
    successfulLogins,
    failedLogins: invalidCredentialFailures + disabledAccountDenials,
    invalidCredentialFailures,
    disabledAccountDenials,
    serverErrors,
    totalValidLoginAttempts: validLoginAttempts,
    totalEvents: rows.length,
    successRatePct,
    recentEvents: rows.slice(0, 20).map((r) => ({
      id: r.id,
      eventType: `AUTH_${r.event_type}`,
      status: r.status,
      failureCategory: r.failure_category,
      timestamp: r.timestamp,
    })),
  };
}

/**
 * Aggregates Credentials Issued vs Revoked with date-wise trends & credential type distribution.
 */
export async function getCredentialMetricsData(filters = {}) {
  const timeRange = parseTimeRange(filters);
  const credentialType = filters.credentialType ? String(filters.credentialType).toUpperCase() : '';

  const cParams = [];
  let cSql = `SELECT credential_id, credential_type, status, issued_at, expires_at
              FROM credentials WHERE 1=1`;
  cSql += appendTimeFilters(cParams, 'issued_at', timeRange);
  if (credentialType && credentialType !== 'ALL') {
    cParams.push(credentialType);
    cSql += ` AND credential_type = $${cParams.length}`;
  }

  const rParams = [];
  let rSql = `SELECT cr.id, cr.credential_id, cr.revoked_at, c.credential_type
              FROM credential_revocations cr
              LEFT JOIN credentials c ON c.credential_id = cr.credential_id
              WHERE 1=1`;
  rSql += appendTimeFilters(rParams, 'cr.revoked_at', timeRange);
  if (credentialType && credentialType !== 'ALL') {
    rParams.push(credentialType);
    rSql += ` AND c.credential_type = $${rParams.length}`;
  }

  const [credRes, revRes] = await Promise.all([query(cSql, cParams), query(rSql, rParams)]);
  const creds = credRes.rows;
  const revs = revRes.rows;

  const revokedIdSet = new Set(revs.map((r) => r.credential_id));
  let activeCount = 0;
  let revokedCount = 0;
  let expiredCount = 0;
  const byType = {};
  const trendMap = new Map();

  for (const c of creds) {
    const t = c.credential_type || 'AGE';
    const isRevoked = c.status === 'REVOKED' || revokedIdSet.has(c.credential_id);
    const isExpired = !isRevoked && c.expires_at && new Date(c.expires_at) < new Date();

    if (!byType[t]) byType[t] = { credentialType: t, issued: 0, active: 0, revoked: 0, expired: 0 };
    byType[t].issued++;

    if (isRevoked) {
      revokedCount++;
      byType[t].revoked++;
    } else if (isExpired) {
      expiredCount++;
      byType[t].expired++;
    } else {
      activeCount++;
      byType[t].active++;
    }

    const day = formatDayBucket(c.issued_at);
    if (!trendMap.has(day)) trendMap.set(day, { date: day, issued: 0, revoked: 0 });
    trendMap.get(day).issued++;
  }

  for (const r of revs) {
    const day = formatDayBucket(r.revoked_at);
    if (!trendMap.has(day)) trendMap.set(day, { date: day, issued: 0, revoked: 0 });
    trendMap.get(day).revoked++;
  }

  const trends = Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  return {
    range: timeRange.label,
    totalIssued: creds.length,
    totalRevoked: revokedCount,
    totalActive: activeCount,
    totalExpired: expiredCount,
    byType: Object.values(byType),
    trends,
  };
}

/**
 * Aggregates Verification Analytics & Invalid Proof Rejection Rate cleanly separating
 * replays, revocations, expired challenges, and malformed requests from cryptographic proof validity.
 */
export async function getVerificationAnalyticsData(filters = {}) {
  const timeRange = parseTimeRange(filters);
  const credentialType = filters.credentialType ? String(filters.credentialType).toUpperCase() : '';
  const dataSource = filters.source ? String(filters.source).toUpperCase() : 'ALL';

  const vParams = [];
  let vSql = `SELECT id, request_id, credential_type, requested_claim, result, nonce_status, reason_code, verified_at
              FROM verification_logs WHERE 1=1`;
  vSql += appendTimeFilters(vParams, 'verified_at', timeRange);
  if (credentialType && credentialType !== 'ALL') {
    vParams.push(credentialType);
    vSql += ` AND credential_type = $${vParams.length}`;
  }

  const ipParams = [];
  let ipSql = `SELECT id, outcome, credential_type, data_source, timestamp
               FROM performance_metrics WHERE metric_type = 'INVALID_PROOF_CHECK'`;
  ipSql += appendTimeFilters(ipParams, 'timestamp', timeRange);
  if (credentialType && credentialType !== 'ALL') {
    ipParams.push(credentialType);
    ipSql += ` AND credential_type = $${ipParams.length}`;
  }
  if (dataSource === 'PRODUCTION' || dataSource === 'BENCHMARK') {
    ipParams.push(dataSource);
    ipSql += ` AND data_source = $${ipParams.length}`;
  }

  const [vRes, ipRes] = await Promise.all([query(vSql, vParams), query(ipSql, ipParams)]);
  const logs = vRes.rows;

  let successfulVerifications = 0;
  let failedCryptoVerifications = 0;
  let replayAttempts = 0;
  let revokedCredentialAttempts = 0;
  let expiredChallengeAttempts = 0;
  let malformedRequestAttempts = 0;
  let otherRejections = 0;

  for (const l of logs) {
    const rc = l.reason_code || '';
    if (l.result === 'VALID') {
      successfulVerifications++;
    } else if (rc === 'REPLAY_DETECTED' || l.nonce_status === 'ALREADY_CONSUMED') {
      replayAttempts++;
    } else if (rc === 'CREDENTIAL_REVOKED') {
      revokedCredentialAttempts++;
    } else if (rc === 'EXPIRED_NONCE' || rc === 'CREDENTIAL_EXPIRED' || l.nonce_status === 'EXPIRED') {
      expiredChallengeAttempts++;
    } else if (rc === 'MISSING_PARAMETERS' || rc === 'MALFORMED_SIGNALS' || rc === 'MISSING_NONCE') {
      malformedRequestAttempts++;
    } else if (rc === 'INVALID_PROOF' || rc === 'COMMITMENT_MISMATCH' || rc === 'INVALID_SIGNATURE') {
      failedCryptoVerifications++;
    } else {
      otherRejections++;
    }
  }

  // Completed proof verification operations (excluding replays/revoked/expired/malformed)
  const completedProofAttempts = successfulVerifications + failedCryptoVerifications;
  const successRatePct =
    completedProofAttempts > 0
      ? Math.round((successfulVerifications / completedProofAttempts) * 10000) / 100
      : null;

  // Known-invalid proof rejection rate from real INVALID_PROOF_CHECK telemetry
  const invalidChecks = ipRes.rows;
  const invalidRejected = invalidChecks.filter((r) => r.outcome === 'REJECTED' || r.outcome === 'INVALID').length;
  const invalidAccepted = invalidChecks.filter((r) => r.outcome === 'ACCEPTED' || r.outcome === 'VALID').length;
  const totalInvalidSubmitted = invalidRejected + invalidAccepted;
  const invalidRejectionRatePct =
    totalInvalidSubmitted > 0
      ? Math.round((invalidRejected / totalInvalidSubmitted) * 10000) / 100
      : null;

  return {
    range: timeRange.label,
    completedVerifications: {
      total: completedProofAttempts,
      successful: successfulVerifications,
      failed: failedCryptoVerifications,
      successRatePct,
    },
    excludedCategories: {
      replayAttempts,
      revokedCredentials: revokedCredentialAttempts,
      expiredChallenges: expiredChallengeAttempts,
      malformedRequests: malformedRequestAttempts,
      otherRejections,
    },
    invalidProofRejection: {
      submitted: totalInvalidSubmitted,
      correctlyRejected: invalidRejected,
      incorrectlyAccepted: invalidAccepted,
      rejectionRatePct: invalidRejectionRatePct,
    },
    totalLogsInspected: logs.length,
    recentEvents: logs.slice(0, 20).map((l) => ({
      id: l.id,
      eventType: `VERIFY_${l.result}`,
      timestamp: l.verified_at,
      status: l.reason_code || l.result,
      credentialType: l.credential_type || 'AGE',
      operationId: l.request_id,
    })),
  };
}

/**
 * Computes true system availability over the selected reporting period using periodic health logs.
 */
export async function getSystemAvailabilityData(filters = {}) {
  const timeRange = parseTimeRange(filters);
  const params = [];
  let sql = `SELECT id, service_name, status, response_time_ms, timestamp
             FROM system_health_logs WHERE service_name = 'DATABASE'`;
  sql += appendTimeFilters(params, 'timestamp', timeRange);
  sql += ' ORDER BY timestamp ASC';

  const res = await query(sql, params);
  const probes = res.rows;
  const totalProbes = probes.length;
  const healthyProbes = probes.filter((p) => p.status === 'UP').length;
  const downProbes = totalProbes - healthyProbes;

  // Approximate availability across recorded periodic probe intervals
  const availabilityPct =
    totalProbes > 0 ? Math.round(((totalProbes - downProbes) / totalProbes) * 10000) / 100 : null;

  const dbStart = Date.now();
  let dbStatus = 'CONNECTED';
  try {
    await query('SELECT 1 AS ok');
  } catch {
    dbStatus = 'DISCONNECTED';
  }
  const dbLatencyMs = Date.now() - dbStart;
  const mem = process.memoryUsage();
  const blockchain = await getBlockchainStatus().catch(() => ({ mode: 'UNAVAILABLE' }));

  return {
    status: dbStatus === 'CONNECTED' ? 'HEALTHY' : 'DEGRADED',
    service: 'ZK-Trust Backend Core',
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      status: dbStatus,
      mode: isUsingInMemoryDb() ? 'Embedded pg-mem' : 'PostgreSQL',
      latencyMs: dbLatencyMs,
    },
    memory: {
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    },
    blockchain,
    availability: {
      range: timeRange.label,
      totalProbes,
      healthyProbes,
      downProbes,
      availabilityPct,
      note:
        totalProbes < 2
          ? 'Periodic monitoring initialized; more probes accumulate over time (every 60s).'
          : 'Calculated across recorded periodic health-check probes.',
    },
    recentHealthLogs: [...probes].reverse().slice(0, 20),
    timestamp: new Date().toISOString(),
  };
}
