import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import swaggerUi from "swagger-ui-express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { env } from "./config/env.js";
import { prisma as defaultPrisma } from "./infrastructure/database/prisma.js";
import { logger } from "./shared/logging/logger.js";
import { AppError } from "./shared/errors/app-error.js";
import { errorHandler, notFoundHandler } from "./shared/errors/error-handler.js";
import { requestContextMiddleware } from "./shared/http/request-context.middleware.js";
import { databaseRateLimit } from "./shared/middleware/database-rate-limit.js";
import { AuthService } from "./modules/auth/application/auth.service.js";
import { TokenService } from "./modules/auth/application/token.service.js";
import { GoogleOidcClient } from "./modules/auth/infrastructure/google-oidc.client.js";
import { PrismaAuthRepository } from "./modules/auth/infrastructure/prisma-auth.repository.js";
import { createAuthRouter } from "./modules/auth/presentation/auth.routes.js";
import { createHealthRouter } from "./modules/health/health.routes.js";
import { openApiDocument } from "./openapi/openapi.js";

export function createApp(prismaClient: PrismaClient = defaultPrisma) {
  const app = express();
  const allowedOrigins = env.CORS_ORIGINS;

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(requestContextMiddleware);
  app.use(helmet({
    contentSecurityPolicy: env.ENABLE_API_DOCS
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            frameAncestors: ["'none'"]
          }
        }
      : undefined
  }));
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token"],
    maxAge: 600
  }));
  app.use(express.json({ limit: "16kb", strict: true }));
  app.use(cookieParser());

  app.get("/", (_req, res) => {
    res.status(200).json({ service: "hello-world-api", status: "ok" });
  });

  app.use("/health", createHealthRouter(prismaClient));
  app.use(
    "/api/v1",
    databaseRateLimit(prismaClient, {
      namespace: "global",
      limit: env.GLOBAL_RATE_LIMIT,
      windowSeconds: 60
    })
  );

  const repository = new PrismaAuthRepository(prismaClient);
  const google = new GoogleOidcClient();
  const tokens = new TokenService(
    env.JWT_SECRET,
    "hello-world-api",
    "hello-world-web",
    15 * 60,
    7 * 24 * 60 * 60
  );
  const authService = new AuthService(
    repository,
    google,
    tokens,
    env.OAUTH_TRANSACTION_ENCRYPTION_KEY,
    env.GOOGLE_CALLBACK_URL
  );

  app.use("/api/v1/auth", createAuthRouter(authService, prismaClient));

  if (env.ENABLE_API_DOCS) {
    app.get("/api/docs/openapi.json", (_req, res) => res.json(openApiDocument));
    app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  app.on("error", (error) => {
    logger.error({ err: error }, "Express application error");
  });

  return app;
}