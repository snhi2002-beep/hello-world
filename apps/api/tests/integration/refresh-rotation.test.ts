import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { PrismaAuthRepository } from "../../src/modules/auth/infrastructure/prisma-auth.repository.js";

const enabled = process.env.RUN_INTEGRATION_TESTS === "true";

test("PostgreSQL refresh rotation rejects reuse and revokes the whole session", {
  skip: !enabled
}, async () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl, "DATABASE_URL is required for integration tests.");

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });
  const repository = new PrismaAuthRepository(prisma);
  const userId = randomUUID();
  const sessionId = randomUUID();
  const now = new Date();
  const absoluteExpiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const refreshExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  try {
    await prisma.user.create({
      data: {
        id: userId,
        googleSubject: "integration-" + userId,
        email: userId + "@example.test",
        emailVerified: true
      }
    });

    await repository.createSession({
      id: sessionId,
      userId,
      ipAddress: "127.0.0.1",
      userAgent: "integration-test",
      idleExpiresAt: refreshExpiresAt,
      absoluteExpiresAt,
      refreshTokenHash: "old-hash-" + sessionId,
      refreshTokenExpiresAt: refreshExpiresAt
    });

    const token = await repository.findRefreshTokenByHash("old-hash-" + sessionId);
    assert.ok(token);

    const first = await repository.rotateRefreshToken({
      currentTokenId: token.id,
      newTokenHash: "new-hash-" + sessionId,
      newTokenExpiresAt: refreshExpiresAt,
      newIdleExpiresAt: refreshExpiresAt
    });
    assert.equal(first, "rotated");

    const replay = await repository.rotateRefreshToken({
      currentTokenId: token.id,
      newTokenHash: "replay-hash-" + sessionId,
      newTokenExpiresAt: refreshExpiresAt,
      newIdleExpiresAt: refreshExpiresAt
    });
    assert.equal(replay, "reused");

    const session = await prisma.session.findUnique({ where: { id: sessionId } });
    assert.equal(session?.revocationReason, "TOKEN_REUSE");
    assert.ok(session?.revokedAt);
    assert.equal(await repository.isSessionActive(sessionId, userId), false);
  } finally {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
});