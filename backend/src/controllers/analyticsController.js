import {
  getPerformanceMetricsData,
  getAuthenticationMetricsData,
  getCredentialMetricsData,
  getVerificationAnalyticsData,
  getSystemAvailabilityData,
  recordPerformanceMetric,
} from '../services/analyticsService.js';

/**
 * GET /api/admin/performance-metrics (ADMIN ONLY)
 */
export async function getPerformanceMetrics(req, res) {
  try {
    const data = await getPerformanceMetricsData(req.query || {});
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: `Failed to compute performance metrics: ${err.message}` });
  }
}

/**
 * GET /api/admin/authentication-metrics (ADMIN ONLY)
 */
export async function getAuthenticationMetrics(req, res) {
  try {
    const data = await getAuthenticationMetricsData(req.query || {});
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: `Failed to compute authentication metrics: ${err.message}` });
  }
}

/**
 * GET /api/admin/credential-metrics (ADMIN ONLY)
 */
export async function getCredentialMetrics(req, res) {
  try {
    const data = await getCredentialMetricsData(req.query || {});
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: `Failed to compute credential metrics: ${err.message}` });
  }
}

/**
 * GET /api/admin/verification-analytics (ADMIN ONLY)
 */
export async function getVerificationAnalytics(req, res) {
  try {
    const data = await getVerificationAnalyticsData(req.query || {});
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: `Failed to compute verification analytics: ${err.message}` });
  }
}

/**
 * GET /api/admin/system-health (ADMIN ONLY)
 */
export async function getEnhancedSystemHealth(req, res) {
  try {
    const data = await getSystemAvailabilityData(req.query || {});
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ status: 'DEGRADED', error: err.message });
  }
}

/**
 * POST /api/admin/performance-metrics/client (ADMIN or internal benchmark utility)
 * Records bounded proof-generation timing (ms) — strictly numeric, zero witness/PII.
 */
export async function recordClientTiming(req, res) {
  const { metricType, durationMs, credentialType = 'AGE', outcome = 'OK', dataSource = 'BENCHMARK' } = req.body || {};
  const allowed = ['PROOF_GEN_MS', 'PROOF_VERIFY_MS', 'INVALID_PROOF_CHECK'];
  if (!allowed.includes(metricType) || typeof Number(durationMs) !== 'number' || !Number.isFinite(Number(durationMs))) {
    return res.status(400).json({ code: 'INVALID_INPUT', error: 'Valid metricType and numeric durationMs required.' });
  }
  await recordPerformanceMetric({
    metricType,
    metricValue: Number(durationMs),
    credentialType,
    outcome,
    dataSource,
  });
  return res.status(201).json({ recorded: true });
}
