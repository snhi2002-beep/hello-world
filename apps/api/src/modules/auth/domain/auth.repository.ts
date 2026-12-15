import type {
  CreateSessionInput,
  GoogleIdentity,
  OAuthTransactionRecord,
  RefreshTokenRecord,
  SessionSummary,
  UserRecord
} from "./auth.types.js";

export interface AuthRepository {
  createOAuthTransaction(input: {
    stateHash: string;
    nonce: string;
    encryptedCodeVerifier: string;
    browserBindingHash: string;
    expiresAt: Date;
  }): Promise<void>;
  consumeOAuthTransaction(
    stateHash: string,
    browserBindingHash: string
  ): Promise<OAuthTransactionRecord | null>;
  findOrCreateGoogleUser(identity: GoogleIdentity): Promise<UserRecord>;
  createSession(input: CreateSessionInput): Promise<void>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  rotateRefreshToken(input: {
    currentTokenId: string;
    newTokenHash: string;
    newTokenExpiresAt: Date;
    newIdleExpiresAt: Date;
  }): Promise<"rotated" | "reused" | "invalid">;
  revokeRefreshFamily(sessionId: string, reason: string): Promise<void>;
  revokeSessionByRefreshHash(tokenHash: string): Promise<void>;
  revokeAllSessions(userId: string): Promise<number>;
  isSessionActive(sessionId: string, userId: string): Promise<boolean>;
  touchSession(sessionId: string, userId: string): Promise<boolean>;
  getUserById(userId: string): Promise<UserRecord | null>;
  listActiveSessions(userId: string): Promise<SessionSummary[]>;
  revokeSessionById(sessionId: string, userId: string): Promise<boolean>;
}