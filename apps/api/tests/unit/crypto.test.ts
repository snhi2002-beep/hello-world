import test from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, randomToken, sha256 } from "../../src/shared/security/crypto.js";

const key = Buffer.alloc(32, 9).toString("base64");

test("sha256 returns a stable hex digest", () => {
  assert.equal(
    sha256("hello"),
    "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
  );
});

test("randomToken returns URL-safe tokens with requested entropy length", () => {
  const token = randomToken(48);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(token, "base64url").length, 48);
});

test("AES-GCM protects and recovers OAuth secrets", () => {
  const encrypted = encryptSecret("pkce-verifier", key);
  assert.notEqual(encrypted, "pkce-verifier");
  assert.equal(decryptSecret(encrypted, key), "pkce-verifier");
});

test("AES-GCM rejects tampered ciphertext", () => {
  const encrypted = encryptSecret("pkce-verifier", key);
  const pieces = encrypted.split(".");
  const ciphertext = Buffer.from(pieces[2]!, "base64url");
  ciphertext[0] = ciphertext[0]! ^ 0x01;
  const damaged = [pieces[0], pieces[1], ciphertext.toString("base64url")].join(".");
  assert.throws(() => decryptSecret(damaged, key));
});

test("AES-GCM rejects keys with an invalid length", () => {
  assert.throws(() => encryptSecret("value", Buffer.alloc(8).toString("base64")));
});