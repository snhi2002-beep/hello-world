import test from "node:test";
import assert from "node:assert/strict";
import { createCsrfToken, isValidCsrfToken } from "../../src/shared/security/csrf.js";

const secret = "csrf-test-secret-that-is-at-least-32-bytes-long";

test("CSRF token validates with its signing secret", () => {
  const token = createCsrfToken(secret);
  assert.equal(isValidCsrfToken(token, secret), true);
});

test("CSRF token rejects a different signing secret", () => {
  const token = createCsrfToken(secret);
  assert.equal(isValidCsrfToken(token, "different-secret-that-is-at-least-32-bytes"), false);
});

test("CSRF token rejects tampering and malformed values", () => {
  const token = createCsrfToken(secret);
  const damaged = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
  assert.equal(isValidCsrfToken(damaged, secret), false);
  assert.equal(isValidCsrfToken("invalid", secret), false);
  assert.equal(isValidCsrfToken("", secret), false);
});