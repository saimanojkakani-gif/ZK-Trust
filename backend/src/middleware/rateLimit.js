const activeStores = [];

/**
 * Creates an in-memory sliding-window rate limiter middleware.
 */
export function createRateLimiter({
  windowMs = 60 * 1000,
  max = 10,
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
  message = 'Too many requests. Please wait before trying again.',
} = {}) {
  const hits = new Map();
  activeStores.push(hits);

  // Periodic cleanup of expired buckets (.unref prevents holding process open)
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const valid = timestamps.filter((t) => t > cutoff);
      if (valid.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, valid);
      }
    }
  }, Math.max(windowMs, 60000));

  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = keyGenerator(req);

    const prev = hits.get(key) || [];
    const recent = prev.filter((t) => t > cutoff);

    if (recent.length >= max) {
      const oldestInWindow = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      if (typeof res.set === 'function') {
        res.set('Retry-After', String(retryAfterSeconds));
      }
      return res.status(429).json({
        error: `${message} Try again in ${retryAfterSeconds}s.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      });
    }

    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}

/**
 * Clears all rate limiter buckets (for automated test isolation).
 */
export function resetRateLimiters() {
  for (const store of activeStores) {
    store.clear();
  }
}
