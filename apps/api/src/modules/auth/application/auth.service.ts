import { randomUUID } from "node:crypto";
import { AppError } from "../../../shared/errors/app-error.js";
import { decryptSecret, encryptSecret, randomToken, sha256 } from "../../../shared/security/crypto.js";
import type { AuthRepository } from "../domain/auth.repository.js";
import type {
  AuthenticatedSession,
  GoogleOidcPort,
  TokenPair,
  UserRecord
} from "../domain/auth.types.js";
import { TokenService } from "./token.service.js";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const OAUTH_TRANSACTION_TTL = 10 * MINUTE;
const IDLE_SESSION_TTL = 7 * DAY;
const ABSOLUTE_SESSION_TTL = 30 * DAY;

export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly google: GoogleOidcPort,
    private readonly tokens: TokenService,
    private readonly oauthEncryptionKey: string,
    private readonly googleCallbackUrl: string
  ) {}

  async beginGoogleSignIn(): Promise<{ authorizationUrl: string; browserBinding: string }> {
    const state = randomToken();
    const nonce = randomToken();
    const browserBinding = randomToken();
    const codeVerifier = randomToken(48);
    const now = new Date();

    await this.repository.createOAuthTransaction({
      stateHash: sha256(state),
      nonce,
      encryptedCodeVerifier: encryptSecret(codeVerifier, this.oauthEncryptionKey),
      browserBindingHash: sha256(browserBinding),
      expiresAt: new Date(now.getTime() + OAUTH_TRANSACTION_TTL)
    });

    const authorizationUrl = await this.google.createAuthorizationUrl({
      state,
      nonce,
      codeVerifier,
      redirectUri: this.googleCallbackUrl
    });

    return { authorizationUrl, browserBinding };
  }

  async completeGoogleSignIn(input: {
    callbackUrl: URL;
    state: string;
    browserBinding: string;
    ipAddress: string | null;
    userAgent: string | null;
  }): Promise<{ user: UserRecord; sessionId: string; tokens: TokenPair }> {
    const transaction = await this.repository.consumeOAuthTransaction(
      sha256(input.state),
      sha256(input.browserBinding)
    );

    if (!transaction) {
      throw new AppError(401, "OAUTH_TRANSACTION_INVALID", "The Google sign-in transaction is invalid or expired.");
    }

    const codeVerifier = decryptSecret(transaction.encryptedCodeVerifier, this.oauthEncryptionKey);
    const identity = await this.google.verifyCallback(input.callbackUrl, {
      state: input.state,
      nonce: transaction.nonce,
      codeVerifier
    });

    if (!identity.emailVerified) {
      throw new AppError(403, "GOOGLE_EMAIL_NOT_VERIFIED", "A verified Google email address is required.");
    }

    const user = await this.repository.findOrCreateGoogleUser(identity);
    const now = new Date();
    const sessionId = randomUUID();
    const absoluteExpiresAt = new Date(now.getTime() + ABSOLUTE_SESSION_TTL);
    const refreshExpiresAt = new Date(Math.min(
      now.getTime() + IDLE_SESSION_TTL,
      absoluteExpiresAt.getTime()
    ));

    const refreshToken = await this.tokens.createRefreshToken(user.id, sessionId, refreshExpiresAt);

    await this.repository.createSession({
      id: sessionId,
      userId: user.id,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      idleExpiresAt: refreshExpiresAt,
      absoluteExpiresAt,
      refreshTokenHash: sha256(refreshToken),
      refreshTokenExpiresAt: refreshExpiresAt
    });

    const accessToken = await this.tokens.createAccessToken(user.id, sessionId);
    return {
      user,
      sessionId,
      tokens: { accessToken, refreshToken, refreshExpiresAt }
    };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const claims = await this.tokens.verifyRefreshToken(refreshToken);
    const stored = await this.repository.findRefreshTokenByHash(sha256(refreshToken));

    if (!stored || stored.session.id !== claims.sessionId || stored.session.userId !== claims.userId) {
      throw new AppError(401, "REFRESH_TOKEN_INVALID", "The refresh token is invalid or expired.");
    }

    if (stored.revokedAt) {
      if (stored.replacedByTokenHash) {
        await this.repository.revokeRefreshFamily(stored.session.id, "TOKEN_REUSE");
        throw new AppError(401, "REFRESH_TOKEN_REUSE", "Refresh-token reuse was detected. Sign in again.");
      }
      throw new AppError(401, "REFRESH_TOKEN_REVOKED", "The session has been revoked.");
    }

    const now = new Date();
    if (
      stored.expiresAt <= now ||
      stored.session.revokedAt ||
      stored.session.idleExpiresAt <= now ||
      stored.session.absoluteExpiresAt <= now
    ) {
      await this.repository.revokeRefreshFamily(stored.session.id, "EXPIRED");
      throw new AppError(401, "SESSION_EXPIRED", "The session has expired. Sign in again.");
    }

    const nextExpiry = new Date(Math.min(
      now.getTime() + IDLE_SESSION_TTL,
      stored.session.absoluteExpiresAt.getTime()
    ));
    const nextRefreshToken = await this.tokens.createRefreshToken(claims.userId, claims.sessionId, nextExpiry);

    const rotation = await this.repository.rotateRefreshToken({
      currentTokenId: stored.id,
      newTokenHash: sha256(nextRefreshToken),
      newTokenExpiresAt: nextExpiry,
      newIdleExpiresAt: nextExpiry
    });

    if (rotation === "reused") {
      throw new AppError(401, "REFRESH_TOKEN_REUSE", "Refresh-token reuse was detected. Sign in again.");
    }
    if (rotation !== "rotated") {
      throw new AppError(401, "REFRESH_TOKEN_INVALID", "The refresh token is invalid or expired.");
    }

    const accessToken = await this.tokens.createAccessToken(claims.userId, claims.sessionId);
    return {
      accessToken,
      refreshToken: nextRefreshToken,
      refreshExpiresAt: nextExpiry
    };
  }

  async authenticateAccessToken(accessToken: string | undefined): Promise<AuthenticatedSession> {
    if (!accessToken) {
      throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required.");
    }

    const claims = await this.tokens.verifyAccessToken(accessToken);
    const active = await this.repository.isSessionActive(claims.sessionId, claims.userId);
    if (!active) {
      throw new AppError(401, "SESSION_REVOKED", "The session is no longer active.");
    }

    const touched = await this.repository.touchSession(claims.sessionId, claims.userId);
    if (!touched) {
      throw new AppError(401, "SESSION_REVOKED", "The session is no longer active.");
    }

    return { userId: claims.userId, sessionId: claims.sessionId };
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.repository.revokeSessionByRefreshHash(sha256(refreshToken));
  }

  async logoutAll(userId: string): Promise<number> {
    return this.repository.revokeAllSessions(userId);
  }

  async getCurrentUser(userId: string): Promise<UserRecord> {
    const user = await this.repository.getUserById(userId);
    if (!user) throw new AppError(404, "USER_NOT_FOUND", "The user account was not found.");
    return user;
  }

  listSessions(userId: string) {
    return this.repository.listActiveSessions(userId);
  }

  async revokeSession(sessionId: string, userId: string): Promise<void> {
    const revoked = await this.repository.revokeSessionById(sessionId, userId);
    if (!revoked) {
      throw new AppError(404, "SESSION_NOT_FOUND", "The active session was not found.");
    }
  }
}