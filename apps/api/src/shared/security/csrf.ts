import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";

function sign(nonce: string, secret: string): string {
  return createHmac("sha256", secret).update(nonce).digest("base64url");
}

export function createCsrfToken(secret: string): string {
  const nonce = randomBytes(32).toString("base64url");
  return nonce + "." + sign(nonce, secret);
}

export function isValidCsrfToken(token: string, secret: string): boolean {
  const [nonce, signature] = token.split(".");
  if (!nonce || !signature) return false;
  const expected = Buffer.from(sign(nonce, secret));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function csrfProtection(
  secret: string,
  allowedOrigins: string[]
): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get("origin");
    const referer = req.get("referer");
    let sourceOrigin: string | undefined = origin;

    if (!sourceOrigin && referer) {
      try {
        sourceOrigin = new URL(referer).origin;
      } catch {
        sourceOrigin = undefined;
      }
    }

    if (!sourceOrigin || !allowedOrigins.includes(sourceOrigin)) {
      next(new AppError(403, "ORIGIN_REJECTED", "The request origin is not allowed."));
      return;
    }

    if (req.get("sec-fetch-site") === "cross-site") {
      next(new AppError(403, "CROSS_SITE_REQUEST_REJECTED", "Cross-site requests are not allowed."));
      return;
    }

    const cookieToken = req.cookies?.csrf_token;
    const headerToken = req.get("x-csrf-token");

    if (
      typeof cookieToken !== "string" ||
      typeof headerToken !== "string" ||
      cookieToken !== headerToken ||
      !isValidCsrfToken(headerToken, secret)
    ) {
      next(new AppError(403, "CSRF_VALIDATION_FAILED", "The CSRF token is missing or invalid."));
      return;
    }

    next();
  };
}