import test from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../../src/modules/auth/application/auth.service.js";
import { TokenService } from "../../src/modules/auth/application/token.service.js";
import type { AuthRepository } from "../../src/modules/auth/domain/auth.repository.js";
import type { GoogleOidcPort } from "../../src/modules/auth/domain/auth.types.js";

const encryptionKey = Buffer.alloc(32, 3).toString("base64");

test("Google sign-in persists a single-use transaction and creates a hashed refresh session", async () => {
  let savedTransaction: {
    stateHash: string;
    nonce: string;
    encryptedCodeVerifier: string;
    browserBindingHash: string;
    expiresAt: Date;
  } | undefined;
  let capturedOAuth: { state: string; nonce: string; codeVerifier: string } | undefined;
  let createdSession: {
    id: string;
    userId: string;
    ipAddress: string | null;
    userAgent: string | null;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
    refreshTokenHash: string;
    refreshTokenExpiresAt: Date;
  } | undefined;

  const user = {
    id: "user-123",
    email: "person@example.com",
    emailVerified: true,
    displayName: "Test Person",
    pictureUrl: null,
    createdAt: new Date()
  };

  const repository = {
    createOAuthTransaction: async (input: typeof savedTransaction) => { savedTransaction = input; },
    consumeOAuthTransaction: async (stateHash: string, browserBindingHash: string) => {
      if (
        !savedTransaction ||
        savedTransaction.stateHash !== stateHash ||
        savedTransaction.browserBindingHash !== browserBindingHash
      ) return null;
      return {
        id: "transaction-1",
        nonce: savedTransaction.nonce,
        encryptedCodeVerifier: savedTransaction.encryptedCodeVerifier,
        expiresAt: savedTransaction.expiresAt
      };
    },
    findOrCreateGoogleUser: async () => user,
    createSession: async (input: typeof createdSession) => { createdSession = input; }
  } as unknown as AuthRepository;

  const google = {
    createAuthorizationUrl: async (input: {
      state: string;
      nonce: string;
      codeVerifier: string;
    }) => {
      capturedOAuth = input;
      return "https://accounts.google.com/o/oauth2/v2/auth?state=" + input.state;
    },
    verifyCallback: async (_url: URL, input: {
      state: string;
      nonce: string;
      codeVerifier: string;
    }) => {
      assert.equal(input.state, capturedOAuth?.state);
      assert.equal(input.nonce, capturedOAuth?.nonce);
      assert.equal(input.codeVerifier, capturedOAuth?.codeVerifier);
      return {
        subject: "google-sub-1",
        email: "person@example.com",
        emailVerified: true as const,
        displayName: "Test Person",
        pictureUrl: null
      };
    }
  } as GoogleOidcPort;

  const service = new AuthService(
    repository,
    google,
    new TokenService(
      "test-jwt-secret-value-longer-than-thirty-two-bytes",
      "issuer",
      "audience"
    ),
    encryptionKey,
    "http://localhost:3001/api/v1/auth/google/callback"
  );

  const start = await service.beginGoogleSignIn();
  assert.ok(start.authorizationUrl.startsWith("https://accounts.google.com/"));
  assert.ok(savedTransaction);
  assert.ok(savedTransaction.stateHash);
  assert.notEqual(savedTransaction.stateHash, capturedOAuth?.state);
  assert.notEqual(savedTransaction.encryptedCodeVerifier, capturedOAuth?.codeVerifier);

  const result = await service.completeGoogleSignIn({
    callbackUrl: new URL("http://localhost:3001/api/v1/auth/google/callback?state=" + capturedOAuth!.state),
    state: capturedOAuth!.state,
    browserBinding: start.browserBinding,
    ipAddress: "127.0.0.1",
    userAgent: "test-agent"
  });

  assert.equal(result.user.id, "user-123");
  assert.ok(result.tokens.accessToken);
  assert.ok(result.tokens.refreshToken);
  assert.equal(createdSession?.userId, user.id);
  assert.equal(createdSession?.refreshTokenHash.length, 64);
  assert.notEqual(createdSession?.refreshTokenHash, result.tokens.refreshToken);
  assert.ok(createdSession?.absoluteExpiresAt.getTime() - createdSession.idleExpiresAt.getTime() >= 0);
});