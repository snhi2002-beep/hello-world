import type { Response } from "express";
import { env } from "../../../config/env.js";
import type { TokenPair } from "../domain/auth.types.js";

const common = {
  secure: env.COOKIE_SECURE,
  sameSite: "lax" as const
};

export function setAuthCookies(res: Response, tokens: TokenPair): void {
  res.cookie("access_token", tokens.accessToken, {
    ...common,
    httpOnly: true,
    path: "/api/v1",
    maxAge: 15 * 60 * 1000
  });

  res.cookie("refresh_token", tokens.refreshToken, {
    ...common,
    httpOnly: true,
    path: "/api/v1/auth",
    maxAge: Math.max(0, tokens.refreshExpiresAt.getTime() - Date.now())
  });
}

export function setOAuthBindingCookie(res: Response, binding: string): void {
  res.cookie("oauth_tx", binding, {
    ...common,
    httpOnly: true,
    path: "/api/v1/auth/google/callback",
    maxAge: 10 * 60 * 1000
  });
}

export function setCsrfCookie(res: Response, token: string): void {
  res.cookie("csrf_token", token, {
    ...common,
    httpOnly: false,
    path: "/api/v1",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie("access_token", { ...common, httpOnly: true, path: "/api/v1" });
  res.clearCookie("refresh_token", { ...common, httpOnly: true, path: "/api/v1/auth" });
  res.clearCookie("csrf_token", { ...common, httpOnly: false, path: "/api/v1" });
  res.clearCookie("oauth_tx", { ...common, httpOnly: true, path: "/api/v1/auth/google/callback" });
}