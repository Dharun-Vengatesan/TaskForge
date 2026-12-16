import type { NextFunction, Request, Response } from "express";
import type { ApiConfig } from "@taskforge/config";
import type { AuthenticatedRequest } from "./auth.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Bounded fixed-window rate limiter keyed by authenticated user/API key or client IP.
 */
export function createRateLimitMiddleware(config: ApiConfig) {
  const buckets = new Map<string, RateBucket>();
  const MAX_BUCKETS = 10_000;
  let lastSweepAt = Date.now();

  const sweepExpired = (now: number) => {
    for (const [bucketKey, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(bucketKey);
      }
    }
    while (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
    lastSweepAt = now;
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastSweepAt >= config.API_RATE_LIMIT_WINDOW_MS || buckets.size >= MAX_BUCKETS) {
      sweepExpired(now);
    }

    const authReq = req as AuthenticatedRequest;
    const key = authReq.auth?.userId ?? req.ip ?? "anonymous";

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + config.API_RATE_LIMIT_WINDOW_MS };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, config.API_RATE_LIMIT_MAX - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);

    res.setHeader("X-RateLimit-Limit", String(config.API_RATE_LIMIT_MAX));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(resetSeconds));

    if (bucket.count > config.API_RATE_LIMIT_MAX) {
      res.setHeader("Retry-After", String(Math.max(1, resetSeconds)));
      return res.status(429).json({
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests; please retry shortly",
          requestId: authReq.id,
        },
      });
    }

    return next();
  };
}
