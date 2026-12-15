import { PrismaClient } from "../../../generated/prisma/client.js";
import { AppError } from "../../../shared/errors/app-error.js";
import type { AuthRepository } from "../domain/auth.repository.js";
import type {
  CreateSessionInput,
  GoogleIdentity,
  OAuthTransactionRecord,
  RefreshTokenRecord,
  SessionSummary,
  UserRecord
} from "../domain/auth.types.js";

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createOAuthTransaction(input: {
    stateHash: string;
    nonce: string;
    encryptedCodeVerifier: string;
    browserBindingHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.prisma.oauthTransaction.create({ data: input });
  }

  async consumeOAuthTransaction(
    stateHash: string,
    browserBindingHash: string
  ): Promise<OAuthTransactionRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      const candidate = await tx.oauthTransaction.findFirst({
        where: {
          stateHash,
          browserBindingHash,
          consumedAt: null,
          expiresAt: { gt: new Date() }
        }
      });

      if (!candidate) return null;

      const consumed = await tx.oauthTransaction.updateMany({
        where: { id: candidate.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() }
      });

      if (consumed.count !== 1) return null;

      return {
        id: candidate.id,
        nonce: candidate.nonce,
        encryptedCodeVerifier: candidate.encryptedCodeVerifier,
        expiresAt: candidate.expiresAt
      };
    });
  }

  async findOrCreateGoogleUser(identity: GoogleIdentity): Promise<UserRecord> {
    const existingBySubject = await this.prisma.user.findUnique({
      where: { googleSubject: identity.subject }
    });

    if (existingBySubject) {
      try {
        return await this.prisma.user.update({
          where: { id: existingBySubject.id },
          data: {
            email: identity.email,
            emailVerified: true,
            displayName: identity.displayName,
            pictureUrl: identity.pictureUrl
          },
          select: {
            id: true,
            email: true,
            emailVerified: true,
            displayName: true,
            pictureUrl: true,
            createdAt: true
          }
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new AppError(409, "ACCOUNT_CONFLICT", "The verified Google email is already used by another account.");
        }
        throw error;
      }
    }

    const existingByEmail = await this.prisma.user.findUnique({
      where: { email: identity.email },
      select: { id: true }
    });
    if (existingByEmail) {
      throw new AppError(409, "ACCOUNT_LINK_REQUIRED", "This email is already associated with another account.");
    }

    try {
      return await this.prisma.user.create({
        data: {
          googleSubject: identity.subject,
          email: identity.email,
          emailVerified: identity.emailVerified,
          displayName: identity.displayName,
          pictureUrl: identity.pictureUrl
        },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          displayName: true,
          pictureUrl: true,
          createdAt: true
        }
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const racedUser = await this.prisma.user.findUnique({
          where: { googleSubject: identity.subject },
          select: {
            id: true,
            email: true,
            emailVerified: true,
            displayName: true,
            pictureUrl: true,
            createdAt: true
          }
        });
        if (racedUser) return racedUser;
        throw new AppError(409, "ACCOUNT_CONFLICT", "The Google account could not be linked to this email.");
      }
      throw error;
    }
  }

  async createSession(input: CreateSessionInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.session.create({
        data: {
          id: input.id,
          userId: input.userId,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          idleExpiresAt: input.idleExpiresAt,
          absoluteExpiresAt: input.absoluteExpiresAt
        }
      });
      await tx.refreshToken.create({
        data: {
          sessionId: input.id,
          tokenHash: input.refreshTokenHash,
          expiresAt: input.refreshTokenExpiresAt
        }
      });
    });
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          select: {
            id: true,
            userId: true,
            revokedAt: true,
            idleExpiresAt: true,
            absoluteExpiresAt: true
          }
        }
      }
    });
  }

  async rotateRefreshToken(input: {
    currentTokenId: string;
    newTokenHash: string;
    newTokenExpiresAt: Date;
    newIdleExpiresAt: Date;
  }): Promise<"rotated" | "reused" | "invalid"> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const current = await tx.refreshToken.findUnique({
          where: { id: input.currentTokenId },
          include: { session: true }
        });
        if (!current) return "invalid";

        if (current.revokedAt) {
          if (current.replacedByTokenHash && !current.session.revokedAt) {
            await tx.session.updateMany({
              where: { id: current.sessionId, revokedAt: null },
              data: { revokedAt: now, revocationReason: "TOKEN_REUSE" }
            });
            await tx.refreshToken.updateMany({
              where: { sessionId: current.sessionId, revokedAt: null },
              data: { revokedAt: now }
            });
            return "reused";
          }
          return "invalid";
        }

        const sessionExpired =
          current.session.revokedAt !== null ||
          current.session.idleExpiresAt <= now ||
          current.session.absoluteExpiresAt <= now ||
          current.expiresAt <= now;

        if (sessionExpired) {
          await tx.session.updateMany({
            where: { id: current.sessionId, revokedAt: null },
            data: { revokedAt: now, revocationReason: "EXPIRED" }
          });
          await tx.refreshToken.updateMany({
            where: { sessionId: current.sessionId, revokedAt: null },
            data: { revokedAt: now }
          });
          return "invalid";
        }

        const claimed = await tx.refreshToken.updateMany({
          where: { id: current.id, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now, replacedByTokenHash: input.newTokenHash }
        });

        if (claimed.count !== 1) {
          const latest = await tx.refreshToken.findUnique({ where: { id: current.id } });
          if (latest?.replacedByTokenHash) {
            await tx.session.updateMany({
              where: { id: current.sessionId, revokedAt: null },
              data: { revokedAt: now, revocationReason: "TOKEN_REUSE" }
            });
            await tx.refreshToken.updateMany({
              where: { sessionId: current.sessionId, revokedAt: null },
              data: { revokedAt: now }
            });
            return "reused";
          }
          return "invalid";
        }

        await tx.refreshToken.create({
          data: {
            sessionId: current.sessionId,
            tokenHash: input.newTokenHash,
            expiresAt: input.newTokenExpiresAt
          }
        });
        await tx.session.update({
          where: { id: current.sessionId },
          data: { lastActivityAt: now, idleExpiresAt: input.newIdleExpiresAt }
        });
        return "rotated";
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!isSerializationFailure(error)) throw error;
      const token = await this.prisma.refreshToken.findUnique({
        where: { id: input.currentTokenId },
        select: { sessionId: true }
      });
      if (!token) return "invalid";
      await this.revokeRefreshFamily(token.sessionId, "TOKEN_REUSE");
      return "reused";
    }
  }

  async revokeRefreshFamily(sessionId: string, reason: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.session.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: now, revocationReason: reason }
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: now }
      })
    ]);
  }

  async revokeSessionByRefreshHash(tokenHash: string): Promise<void> {
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (token) await this.revokeRefreshFamily(token.sessionId, "USER_LOGOUT");
  }

  async revokeAllSessions(userId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const sessions = await tx.session.findMany({
        where: { userId, revokedAt: null },
        select: { id: true }
      });
      const ids = sessions.map((session) => session.id);
      if (ids.length === 0) return 0;

      const now = new Date();
      await tx.session.updateMany({
        where: { id: { in: ids }, revokedAt: null },
        data: { revokedAt: now, revocationReason: "LOGOUT_ALL" }
      });
      await tx.refreshToken.updateMany({
        where: { sessionId: { in: ids }, revokedAt: null },
        data: { revokedAt: now }
      });
      return ids.length;
    });
  }

  async isSessionActive(sessionId: string, userId: string): Promise<boolean> {
    const now = new Date();
    const session = await this.prisma.session.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now }
      },
      select: { id: true }
    });
    return session !== null;
  }

  async touchSession(sessionId: string, userId: string): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.session.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now }
      },
      data: { lastActivityAt: now }
    });
    return result.count === 1;
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        displayName: true,
        pictureUrl: true,
        createdAt: true
      }
    });
  }

  async listActiveSessions(userId: string): Promise<SessionSummary[]> {
    const now = new Date();
    return this.prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now }
      },
      orderBy: { lastActivityAt: "desc" },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastActivityAt: true,
        idleExpiresAt: true,
        absoluteExpiresAt: true
      }
    });
  }

  async revokeSessionById(sessionId: string, userId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const result = await tx.session.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "USER_REVOKED" }
      });

      if (result.count === 1) {
        await tx.refreshToken.updateMany({
          where: { sessionId, revokedAt: null },
          data: { revokedAt: now }
        });
        return true;
      }
      return false;
    });
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function isSerializationFailure(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2034";
}