process.env.NODE_ENV = "test";

await import("./unit/crypto.test.js");
await import("./unit/csrf.test.js");
await import("./unit/token.service.test.js");
await import("./unit/auth.service.test.js");
await import("./api/health.test.js");
await import("./integration/refresh-rotation.test.js");