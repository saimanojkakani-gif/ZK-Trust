import { recordPerformanceMetric } from '../services/analyticsService.js';

const EXCLUDED_PREFIXES = [
  '/api/health',
  '/api/admin/performance-metrics',
  '/api/admin/authentication-metrics',
  '/api/admin/credential-metrics',
  '/api/admin/verification-analytics',
  '/api/admin/system-health',
];

/**
 * Express middleware measuring actual API response duration in milliseconds.
 * Excludes health-check and analytics polling endpoints to prevent self-skewing data.
 */
export function apiResponseTimer(req, res, next) {
  const pathUrl = req.originalUrl || req.url || '';
  if (!pathUrl.startsWith('/api/') || EXCLUDED_PREFIXES.some((p) => pathUrl.startsWith(p))) {
    return next();
  }

  const startNs = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    const cleanRoute = pathUrl.split('?')[0].slice(0, 100);
    recordPerformanceMetric({
      metricType: 'API_RESPONSE_MS',
      metricValue: durationMs,
      operationId: `${req.method} ${cleanRoute}`,
      outcome: res.statusCode < 400 ? 'OK' : 'ERROR',
      credentialType: null,
      dataSource: 'PRODUCTION',
    });
  });

  return next();
}
