import { Router } from "express";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { env } from "../../../config/env.js";
import { databaseRateLimit } from "../../../shared/middleware/database-rate-limit.js";
import { csrfProtection } from "../../../shared/security/csrf.js";
import type { AuthService } from "../application/auth.service.js";
import { AuthController } from "./auth.controller.js";
import { requireAuthentication } from "./auth.middleware.js";

export function createAuthRouter(auth: AuthService, prisma: PrismaClient): Router {
  const router = Router();
  const controller = new AuthController(auth);
  const authenticate = requireAuthentication(auth);
  const csrf = csrfProtection(env.CSRF_SECRET, env.CORS_ORIGINS);

  router.get("/csrf", controller.csrf);
  router.get(
    "/google",
    databaseRateLimit(prisma, {
      namespace: "google-start",
      limit: env.AUTH_RATE_LIMIT,
      windowSeconds: 15 * 60
    }),
    controller.startGoogle
  );
  router.get(
    "/google/callback",
    databaseRateLimit(prisma, {
      namespace: "google-callback",
      limit: env.AUTH_RATE_LIMIT * 3,
      windowSeconds: 15 * 60
    }),
    controller.googleCallback
  );
  router.post(
    "/refresh",
    databaseRateLimit(prisma, {
      namespace: "refresh",
      limit: 30,
      windowSeconds: 15 * 60
    }),
    csrf,
    controller.refresh
  );
  router.post("/logout", csrf, controller.logout);
  router.post("/logout-all", authenticate, csrf, controller.logoutAll);
  router.get("/me", authenticate, controller.me);
  router.get("/sessions", authenticate, controller.sessions);
  router.delete("/sessions/:sessionId", authenticate, csrf, controller.revokeSession);

  return router;
}