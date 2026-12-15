import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { AppError } from "../../../shared/errors/app-error.js";
import type { AuthenticatedSession } from "../domain/auth.types.js";

export interface VerifiedToken extends AuthenticatedSession {
  tokenId: string;
  expiresAt: number;
}

export class TokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    private readonly issuer: string,
    private readonly audience: string,
    private readonly accessTtlSeconds = 15 * 60,
    private readonly refreshTtlSeconds = 7 * 24 * 60 * 60
  ) {
    if (Buffer.byteLength(secret, "utf8") < 32) {
      throw new Error("JWT_SECRET must contain at least 32 bytes.");
    }
    this.key = new TextEncoder().encode(secret);
  }

  async createAccessToken(userId: string, sessionId: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: sessionId, token_use: "access" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setSubject(userId)
      .setIssuedAt(now)
      .setJti(randomUUID())
      .setExpirationTime(now + this.accessTtlSeconds)
      .sign(this.key);
  }

  async createRefreshToken(
    userId: string,
    sessionId: string,
    expiresAt: Date
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const exp = Math.floor(expiresAt.getTime() / 1000);
    if (exp <= now) throw new AppError(401, "SESSION_EXPIRED", "The session has expired.");

    return new SignJWT({ sid: sessionId, token_use: "refresh" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setSubject(userId)
      .setIssuedAt(now)
      .setJti(randomUUID())
      .setExpirationTime(exp)
      .sign(this.key);
  }

  async verifyAccessToken(token: string): Promise<VerifiedToken> {
    return this.verify(token, "access");
  }

  async verifyRefreshToken(token: string): Promise<VerifiedToken> {
    return this.verify(token, "refresh");
  }

  private async verify(token: string, expectedUse: "access" | "refresh"): Promise<VerifiedToken> {
    try {
      const result = await jwtVerify(token, this.key, {
        algorithms: ["HS256"],
        issuer: this.issuer,
        audience: this.audience,
        clockTolerance: 5
      });
      const payload = result.payload;

      if (
        payload.token_use !== expectedUse ||
        typeof payload.sub !== "string" ||
        typeof payload.sid !== "string" ||
        typeof payload.jti !== "string" ||
        typeof payload.exp !== "number"
      ) {
        throw new Error("Unexpected JWT claims.");
      }

      return {
        userId: payload.sub,
        sessionId: payload.sid,
        tokenId: payload.jti,
        expiresAt: payload.exp
      };
    } catch {
      throw new AppError(401, "INVALID_TOKEN", "The authentication token is invalid or expired.");
    }
  }
}