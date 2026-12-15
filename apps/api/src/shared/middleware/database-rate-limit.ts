import { createHash } from "node:crypto";
import type { RequestHandler } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";

interface RateLimitOptions {
  namespace: string;
  limit: number;
  windowSeconds: number;
}

interface RateLimitRow {
  count: number;
  expires_at: Date;
}

export function databaseRateLimit(
  prisma: PrismaClient,
  options: RateLimitOptions
): RequestHandler {
  return async (req, res, next) => {
    const source = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const fingerprint = createHash("sha256").update(source).digest("hex");
    const key = options.namespace + ":" + fingerprint;

    try {
      const rows = await prisma.$queryRawUnsafe<RateLimitRow[]>(
        'INSERT INTO "rate_limit_buckets" ("key", "count", "expires_at", "updated_at") ' +
        "VALUES ($1, 1, NOW() + ($2 * INTERVAL '1 second'), NOW()) " +
        'ON CONFLICT ("key") DO UPDATE SET ' +
        '"count" = CASE WHEN "rate_limit_buckets"."expires_at" <= NOW() THEN 1 ELSE "rate_limit_buckets"."count" + 1 END, ' +
        '"expires_at" = CASE WHEN "rate_limit_buckets"."expires_at" <= NOW() ' +
        "THEN NOW() + ($2 * INTERVAL '1 second') ELSE " +
        '"rate_limit_buckets"."expires_at" END, "updated_at" = NOW() ' +
        'RETURNING "count", "expires_at"',
        key,
        options.windowSeconds
      );

      const bucket = rows[0];
      if (!bucket) throw new Error("Rate-limit store returned no row.");

      if (bucket.count > options.limit) {
        const retryAfter = Math.max(1, Math.ceil((bucket.expires_at.getTime() - Date.now()) / 1000));
        res.setHeader("Retry-After", String(retryAfter));
        res.status(429).json({
          success: false,
          error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests. Try again later." },
          meta: { requestId: res.locals.requestId }
        });
        return;
      }

      next();
    } catch (error) {
      // Fail closed: authentication traffic is not served without abuse protection.
      next(new AppError(503, "RATE_LIMIT_STORE_UNAVAILABLE", "Request protection is temporarily unavailable.", false));
    }
  };
}