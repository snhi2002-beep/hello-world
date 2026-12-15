import type { Request, Response } from "express";
import { createCsrfToken } from "../../../shared/security/csrf.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { env } from "../../../config/env.js";
import type { AuthService } from "../application/auth.service.js";
import {
  clearAuthCookies,
  setAuthCookies,
  setCsrfCookie,
  setOAuthBindingCookie
} from "./auth.cookies.js";

export class AuthController {
  constructor(private readonly auth: AuthService) {}

  csrf = (_req: Request, res: Response): void => {
    const token = createCsrfToken(env.CSRF_SECRET);
    setCsrfCookie(res, token);
    res.status(200).json({
      success: true,
      data: { csrfToken: token },
      meta: { requestId: res.locals.requestId }
    });
  };

  startGoogle = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.auth.beginGoogleSignIn();
    setOAuthBindingCookie(res, result.browserBinding);
    res.redirect(302, result.authorizationUrl);
  };

  googleCallback = async (req: Request, res: Response): Promise<void> => {
    const browserBinding = req.cookies?.oauth_tx;
    const state = typeof req.query.state === "string" ? req.query.state : undefined;

    if (req.query.error || !state || typeof browserBinding !== "string") {
      clearAuthCookies(res);
      throw new AppError(401, "GOOGLE_CALLBACK_INVALID", "Google sign-in was cancelled or could not be verified.");
    }

    const callbackUrl = new URL(req.originalUrl, env.GOOGLE_CALLBACK_URL);
    const result = await this.auth.completeGoogleSignIn({
      callbackUrl,
      state,
      browserBinding,
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 512) ?? null
    });

    setAuthCookies(res, result.tokens);
    setCsrfCookie(res, createCsrfToken(env.CSRF_SECRET));
    res.clearCookie("oauth_tx", {
      secure: env.COOKIE_SECURE,
      httpOnly: true,
      sameSite: "lax",
      path: "/api/v1/auth/google/callback"
    });
    res.redirect(302, env.FRONTEND_AUTH_SUCCESS_REDIRECT_URL);
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const refreshToken = req.cookies?.refresh_token;
    if (typeof refreshToken !== "string") {
      clearAuthCookies(res);
      throw new AppError(401, "REFRESH_TOKEN_MISSING", "The refresh session has expired. Sign in again.");
    }

    const tokens = await this.auth.refresh(refreshToken);
    setAuthCookies(res, tokens);
    res.status(200).json({
      success: true,
      data: { refreshed: true },
      meta: { requestId: res.locals.requestId }
    });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const refreshToken = req.cookies?.refresh_token;
    await this.auth.logout(typeof refreshToken === "string" ? refreshToken : undefined);
    clearAuthCookies(res);
    res.status(200).json({
      success: true,
      data: { loggedOut: true },
      meta: { requestId: res.locals.requestId }
    });
  };

  logoutAll = async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;
    if (!userId) throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required.");
    const revokedSessions = await this.auth.logoutAll(userId);
    clearAuthCookies(res);
    res.status(200).json({
      success: true,
      data: { loggedOut: true, revokedSessions },
      meta: { requestId: res.locals.requestId }
    });
  };

  me = async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;
    if (!userId) throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required.");
    const user = await this.auth.getCurrentUser(userId);
    res.status(200).json({
      success: true,
      data: { user },
      meta: { requestId: res.locals.requestId }
    });
  };

  sessions = async (req: Request, res: Response): Promise<void> => {
    const auth = req.auth;
    if (!auth) throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required.");
    const sessions = await this.auth.listSessions(auth.userId);
    res.status(200).json({
      success: true,
      data: {
        sessions: sessions.map((session) => ({
          ...session,
          isCurrent: session.id === auth.sessionId
        }))
      },
      meta: { requestId: res.locals.requestId }
    });
  };

  revokeSession = async (req: Request, res: Response): Promise<void> => {
    const auth = req.auth;
    if (!auth) throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in is required.");
    const sessionId = req.params.sessionId;
    if (typeof sessionId !== "string") {
      throw new AppError(400, "INVALID_SESSION_ID", "A valid session ID is required.");
    }

    await this.auth.revokeSession(sessionId, auth.userId);
    if (sessionId === auth.sessionId) clearAuthCookies(res);
    res.status(200).json({
      success: true,
      data: { revoked: true },
      meta: { requestId: res.locals.requestId }
    });
  };
}