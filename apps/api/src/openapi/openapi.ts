export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Hello World API",
    version: "1.0.0",
    description: "Google OpenID Connect authentication and browser session API."
  },
  servers: [
    { url: "http://localhost:3001", description: "Local development" },
    { url: "/", description: "Same-origin production reverse proxy" }
  ],
  tags: [{ name: "Authentication" }, { name: "Health" }],
  components: {
    securitySchemes: {
      accessCookie: {
        type: "apiKey",
        in: "cookie",
        name: "access_token",
        description: "Short-lived HttpOnly access JWT."
      },
      csrfHeader: {
        type: "apiKey",
        in: "header",
        name: "X-CSRF-Token",
        description: "Must match the signed csrf_token cookie for state-changing requests."
      }
    },
    schemas: {
      ApiError: {
        type: "object",
        required: ["success", "error", "meta"],
        properties: {
          success: { const: false },
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" }
            }
          },
          meta: { type: "object", properties: { requestId: { type: "string" } } }
        }
      }
    }
  },
  paths: {
    "/api/v1/auth/csrf": {
      get: {
        tags: ["Authentication"],
        summary: "Issue a CSRF token",
        responses: { "200": { description: "CSRF token cookie and response body issued." } }
      }
    },
    "/api/v1/auth/google": {
      get: {
        tags: ["Authentication"],
        summary: "Start Google OpenID Connect sign-in",
        description: "Redirects to Google using Authorization Code flow, PKCE S256, state and nonce.",
        responses: { "302": { description: "Redirect to Google authorization endpoint." } }
      }
    },
    "/api/v1/auth/google/callback": {
      get: {
        tags: ["Authentication"],
        summary: "Google OAuth callback",
        responses: { "302": { description: "Sets HttpOnly auth cookies and redirects to the configured frontend callback." } }
      }
    },
    "/api/v1/auth/refresh": {
      post: {
        tags: ["Authentication"],
        summary: "Rotate the refresh token",
        security: [{ csrfHeader: [] }],
        responses: {
          "200": { description: "Refresh token rotated and cookies renewed." },
          "401": { description: "Invalid, expired, revoked or reused refresh token." },
          "403": { description: "CSRF or Origin validation failed." }
        }
      }
    },
    "/api/v1/auth/logout": {
      post: {
        tags: ["Authentication"],
        summary: "Revoke the current browser session",
        security: [{ csrfHeader: [] }],
        responses: { "200": { description: "Current session revoked and cookies cleared." } }
      }
    },
    "/api/v1/auth/logout-all": {
      post: {
        tags: ["Authentication"],
        summary: "Revoke every session belonging to the authenticated user",
        security: [{ accessCookie: [], csrfHeader: [] }],
        responses: { "200": { description: "All active sessions revoked." } }
      }
    },
    "/api/v1/auth/me": {
      get: {
        tags: ["Authentication"],
        summary: "Get the current user",
        security: [{ accessCookie: [] }],
        responses: { "200": { description: "Authenticated user profile." }, "401": { description: "Authentication required." } }
      }
    },
    "/api/v1/auth/sessions": {
      get: {
        tags: ["Authentication"],
        summary: "List active sessions",
        security: [{ accessCookie: [] }],
        responses: { "200": { description: "Active sessions for the authenticated user." } }
      }
    },
    "/api/v1/auth/sessions/{sessionId}": {
      delete: {
        tags: ["Authentication"],
        summary: "Revoke a session",
        security: [{ accessCookie: [], csrfHeader: [] }],
        parameters: [{
          in: "path",
          name: "sessionId",
          required: true,
          schema: { type: "string", format: "uuid" }
        }],
        responses: { "200": { description: "The selected session was revoked." }, "404": { description: "Session not found." } }
      }
    },
    "/health/live": {
      get: {
        tags: ["Health"],
        summary: "Liveness probe",
        responses: { "200": { description: "Process is alive." } }
      }
    },
    "/health/ready": {
      get: {
        tags: ["Health"],
        summary: "Readiness probe",
        responses: { "200": { description: "PostgreSQL connection is ready." }, "503": { description: "Dependency unavailable." } }
      }
    }
  }
} as const;