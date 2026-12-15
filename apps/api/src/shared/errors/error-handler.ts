import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "./app-error.js";
import { logger } from "../logging/logger.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "ROUTE_NOT_FOUND", message: "The requested route was not found." },
    meta: { requestId: res.locals.requestId }
  });
};

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (res.headersSent) return;

  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "The request was not valid." },
      meta: { requestId: res.locals.requestId }
    });
    return;
  }

  const appError = error instanceof AppError
    ? error
    : new AppError(500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred.", false);

  if (appError.statusCode >= 500) {
    logger.error(
      { err: error, requestId: res.locals.requestId, method: req.method, path: req.path },
      "Request failed"
    );
  } else {
    logger.warn(
      { code: appError.code, requestId: res.locals.requestId, method: req.method, path: req.path },
      "Request rejected"
    );
  }

  res.status(appError.statusCode).json({
    success: false,
    error: {
      code: appError.code,
      message: appError.expose ? appError.message : "An unexpected error occurred."
    },
    meta: { requestId: res.locals.requestId }
  });
};