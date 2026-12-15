import { z } from "zod";

const isTest = process.env.NODE_ENV === "test";
const testKey = "test-only-secret-value-that-is-at-least-32-bytes-long";
const testEncryptionKey = Buffer.alloc(32, 7).toString("base64");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1).default(isTest
    ? "postgresql://test:test@127.0.0.1:5432/test?schema=public"
    : ""),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  JWT_SECRET: z.string().min(32).default(isTest ? testKey : ""),
  CSRF_SECRET: z.string().min(32).default(isTest ? testKey + "-csrf" : ""),
  OAUTH_TRANSACTION_ENCRYPTION_KEY: z.string().default(isTest ? testEncryptionKey : ""),
  GOOGLE_CLIENT_ID: z.string().default(isTest ? "test-client-id" : ""),
  GOOGLE_CLIENT_SECRET: z.string().default(isTest ? "test-client-secret" : ""),
  GOOGLE_CALLBACK_URL: z.url().default("http://localhost:3001/api/v1/auth/google/callback"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  FRONTEND_AUTH_SUCCESS_REDIRECT_URL: z.url().default("http://localhost:3000/auth/callback"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  ENABLE_API_DOCS: z.enum(["true", "false"])
    .default(isTest || process.env.NODE_ENV !== "production" ? "true" : "false")
    .transform((value) => value === "true"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  GLOBAL_RATE_LIMIT: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT: z.coerce.number().int().min(1).default(10)
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(
    "Invalid environment configuration: " +
    parsed.error.issues.map((issue) => issue.path.join(".") + " " + issue.message).join("; ")
  );
}

const value = parsed.data;

if (!value.DATABASE_URL.startsWith("postgresql://") && !value.DATABASE_URL.startsWith("postgres://")) {
  throw new Error("DATABASE_URL must be a PostgreSQL connection string.");
}

if (Buffer.from(value.OAUTH_TRANSACTION_ENCRYPTION_KEY, "base64").length !== 32) {
  throw new Error("OAUTH_TRANSACTION_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
}

if (value.NODE_ENV !== "test" && (!value.GOOGLE_CLIENT_ID || !value.GOOGLE_CLIENT_SECRET)) {
  throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required.");
}

if (value.NODE_ENV !== "test" && (!value.JWT_SECRET || !value.CSRF_SECRET)) {
  throw new Error("JWT_SECRET and CSRF_SECRET are required.");
}

export const env = {
  ...value,
  CORS_ORIGINS: value.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
  COOKIE_SECURE: value.NODE_ENV === "production"
};