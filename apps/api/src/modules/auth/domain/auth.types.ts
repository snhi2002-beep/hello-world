export interface GoogleIdentity {
  subject: string;
  email: string;
  emailVerified: true;
  displayName: string | null;
  pictureUrl: string | null;
}

export interface UserRecord {
  id: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
  pictureUrl: string | null;
  createdAt: Date;
}

export interface OAuthTransactionRecord {
  id: string;
  nonce: string;
  encryptedCodeVerifier: string;
  redirectUri: string;
  expiresAt: Date;
}

export interface SessionSummary {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastActivityAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export interface AuthenticatedSession {
  userId: string;
  sessionId: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface CreateSessionInput {
  id: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  refreshTokenHash: string;
  refreshTokenExpiresAt: Date;
}

export interface RefreshTokenRecord {
  id: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenHash: string | null;
  session: {
    id: string;
    userId: string;
    revokedAt: Date | null;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
  };
}

export interface GoogleOidcPort {
  createAuthorizationUrl(input: {
    state: string;
    nonce: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<string>;
  verifyCallback(
    callbackUrl: URL,
    input: { state: string; nonce: string; codeVerifier: string }
  ): Promise<GoogleIdentity>;
}