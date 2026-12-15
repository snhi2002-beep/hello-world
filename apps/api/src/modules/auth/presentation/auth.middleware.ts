import type { RequestHandler } from "express";
import type { AuthService } from "../application/auth.service.js";
import type { AuthenticatedSession } from "../domain/auth.types.js";
import { AppError } from "../../../shared/errors/app-error.js";

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedSession;
    }
  }
}

export function requireAuthentication(authService: AuthService): RequestHandler {
  return async (req, _res, next) => {
    try {
      req.auth = await authService.authenticateAccessToken(req.cookies?.access_token);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requireSessionContext: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required."));
    return;
  }
  next();
};