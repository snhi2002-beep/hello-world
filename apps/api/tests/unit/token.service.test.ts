import test from "node:test";
import assert from "node:assert/strict";
import { TokenService } from "../../src/modules/auth/application/token.service.js";

const service = new TokenService(
  "unit-test-jwt-secret-that-is-longer-than-thirty-two-bytes",
  "unit-test-issuer",
  "unit-test-audience"
);

test("access JWT includes and verifies expected subject and session", async () => {
  const token = await service.createAccessToken("user-1", "session-1");
  const claims = await service.verifyAccessToken(token);
  assert.equal(claims.userId, "user-1");
  assert.equal(claims.sessionId, "session-1");
  assert.ok(claims.tokenId);
});

test("refresh JWT is not accepted as an access JWT", async () => {
  const token = await service.createRefreshToken(
    "user-1",
    "session-1",
    new Date(Date.now() + 60_000)
  );
  await assert.rejects(() => service.verifyAccessToken(token), { code: "INVALID_TOKEN" });
});

test("access JWT is not accepted as a refresh JWT", async () => {
  const token = await service.createAccessToken("user-1", "session-1");
  await assert.rejects(() => service.verifyRefreshToken(token), { code: "INVALID_TOKEN" });
});

test("expired refresh JWT cannot be issued", async () => {
  await assert.rejects(
    () => service.createRefreshToken("user-1", "session-1", new Date(Date.now() - 1)),
    { code: "SESSION_EXPIRED" }
  );
});

test("weak JWT signing secrets are rejected", () => {
  assert.throws(() => new TokenService("weak", "issuer", "audience"));
});