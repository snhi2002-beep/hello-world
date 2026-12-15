import { prisma } from "./prisma.js";
import { logger } from "../../shared/logging/logger.js";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const SESSION_RETENTION = 30 * 24 * 60 * 60 * 1000;

export async function cleanupExpiredData(): Promise<void> {
  const now = new Date();
  const revokedRetentionDate = new Date(now.getTime() - SESSION_RETENTION);

  const [oauthTransactions, rateLimitBuckets, sessions] = await prisma.$transaction([
    prisma.oauthTransaction.deleteMany({
      where: { expiresAt: { lt: now } }
    }),
    prisma.rateLimitBucket.deleteMany({
      where: { expiresAt: { lt: now } }
    }),
    prisma.session.deleteMany({
      where: {
        OR: [
          { absoluteExpiresAt: { lt: now } },
          { revokedAt: { lt: revokedRetentionDate } }
        ]
      }
    })
  ]);

  logger.info({
    oauthTransactions: oauthTransactions.count,
    rateLimitBuckets: rateLimitBuckets.count,
    sessions: sessions.count
  }, "Expired authentication data cleaned up");
}

export function startMaintenance(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void cleanupExpiredData().catch((error: unknown) => {
      logger.error({ err: error }, "Periodic data cleanup failed");
    });
  }, FIFTEEN_MINUTES);

  timer.unref();
  return timer;
}