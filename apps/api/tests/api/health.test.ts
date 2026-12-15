import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { createApp } from "../../src/app.js";

function createFakePrisma(): PrismaClient {
  return {
    $queryRawUnsafe: async () => [{ count: 1, expires_at: new Date(Date.now() + 60_000) }]
  } as unknown as PrismaClient;
}

test("liveness endpoint returns 200 without database dependency", async () => {
  const app = createApp(createFakePrisma());
  const response = await request(app).get("/health/live").expect(200);
  assert.equal(response.body.status, "ok");
});

test("readiness endpoint checks database availability", async () => {
  const app = createApp(createFakePrisma());
  const response = await request(app).get("/health/ready").expect(200);
  assert.equal(response.body.status, "ready");
});

test("CSRF endpoint issues a signed double-submit cookie and token", async () => {
  const app = createApp(createFakePrisma());
  const response = await request(app)
    .get("/api/v1/auth/csrf")
    .set("Origin", "http://localhost:3000")
    .expect(200);

  assert.equal(typeof response.body.data.csrfToken, "string");
  assert.ok(response.headers["set-cookie"].some((cookie: string) => cookie.startsWith("csrf_token=")));
});

test("logout requires an allowed origin and valid CSRF cookie/header pair", async () => {
  const app = createApp(createFakePrisma());
  const csrfResponse = await request(app)
    .get("/api/v1/auth/csrf")
    .set("Origin", "http://localhost:3000")
    .expect(200);

  const token = csrfResponse.body.data.csrfToken as string;
  const cookies = csrfResponse.headers["set-cookie"] as string[];
  const csrfCookie = cookies.find((cookie) => cookie.startsWith("csrf_token="))?.split(";")[0];

  assert.ok(csrfCookie);

  await request(app)
    .post("/api/v1/auth/logout")
    .set("Origin", "http://localhost:3000")
    .set("Cookie", csrfCookie!)
    .set("X-CSRF-Token", token)
    .expect(200);

  await request(app)
    .post("/api/v1/auth/logout")
    .set("Origin", "https://attacker.example")
    .set("Cookie", csrfCookie!)
    .set("X-CSRF-Token", token)
    .expect(403);
});