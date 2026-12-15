# API

Production-oriented Express 5 + TypeScript API using module-based Onion Architecture, PostgreSQL, Prisma ORM 7, and Google OpenID Connect.

The existing Next.js frontend is intentionally unchanged. This app only provides the backend API.

## Requirements

- Node.js 24.21.0 or newer in the Node 24 line
- pnpm 12.4.2
- Docker Engine / Docker Desktop
- A Google OAuth 2.0 Web application client

## Local setup

From the repository root:

```bash
pnpm install
```

The current repository lockfile predates the app workspace and currently contains only the root package-manager entry. The first install will resolve the workspace and update `pnpm-lock.yaml`. Commit that generated lockfile before relying on frozen installs in CI.

Copy `apps/api/.env.example` to `apps/api/.env`. Generate three independent secrets:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Use the first value for `JWT_SECRET`, the second for `CSRF_SECRET`, and the third for `OAUTH_TRANSACTION_ENCRYPTION_KEY`. Do not reuse values between these settings.

Create a Google OAuth client in Google Cloud Console with application type **Web application**. Add this exact local redirect URI to Authorized redirect URIs:

```text
http://localhost:3001/api/v1/auth/google/callback
```

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/api/.env`. Also verify that `CORS_ORIGINS` and `FRONTEND_AUTH_SUCCESS_REDIRECT_URL` point to the local Next.js origin. The success redirect defaults to `http://localhost:3000/auth/callback`; that frontend route is deliberately not created in this backend-only phase.

Start PostgreSQL:

```bash
docker compose up -d db
```

Generate Prisma Client, run migrations, and start the API:

```bash
pnpm --filter api db:generate
pnpm --filter api db:migrate:dev
pnpm --filter api db:seed
pnpm --filter api dev
```

The API listens on `http://localhost:3001`.

## Google sign-in flow

1. The browser requests `GET /api/v1/auth/google`.
2. The API creates one-time state, nonce, PKCE verifier and browser-binding values. State and browser binding are stored as SHA-256 hashes. The PKCE verifier is encrypted with AES-256-GCM in the short-lived PostgreSQL OAuth transaction.
3. The browser is redirected to Google with `openid email profile`, Authorization Code flow, and PKCE S256.
4. Google redirects to `GET /api/v1/auth/google/callback`. The API checks the browser-binding cookie and consumes the OAuth transaction once. `openid-client` verifies the authorization response, ID-token signature, issuer, audience, expiry, state, nonce and PKCE exchange.
5. The API accepts only a verified Google email, finds or creates the user by the immutable Google subject, persists a session and a SHA-256 refresh-token hash, then sets HttpOnly cookies.
6. The browser is redirected to `FRONTEND_AUTH_SUCCESS_REDIRECT_URL`. No JWT is put in a URL or returned to frontend JavaScript.

## Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/auth/csrf` | Issue a signed CSRF cookie and token |
| GET | `/api/v1/auth/google` | Start Google sign-in |
| GET | `/api/v1/auth/google/callback` | Google OAuth callback |
| POST | `/api/v1/auth/refresh` | Rotate refresh token |
| POST | `/api/v1/auth/logout` | Revoke current browser session |
| POST | `/api/v1/auth/logout-all` | Revoke all user sessions |
| GET | `/api/v1/auth/me` | Get current user |
| GET | `/api/v1/auth/sessions` | List active sessions |
| DELETE | `/api/v1/auth/sessions/:sessionId` | Revoke one session |
| GET | `/health/live` | Liveness check |
| GET | `/health/ready` | PostgreSQL readiness check |

Swagger UI is available at `/api/docs` when `ENABLE_API_DOCS=true`.

## Browser request requirements

Use `credentials: "include"` for requests to the API. Before a state-changing request, call `GET /api/v1/auth/csrf`, read the returned `data.csrfToken`, and send it in the `X-CSRF-Token` header. The signed token must also match the non-HttpOnly `csrf_token` cookie. Requests are checked against the exact configured Origin allowlist and rejected when Fetch Metadata indicates a cross-site request.

Both access and refresh JWTs are HttpOnly cookies. The access cookie is scoped to `/api/v1`; the refresh cookie is scoped to `/api/v1/auth`. Cookies use SameSite=Lax and Secure in production. Since the API is exposed under the same site in production, do not configure a broad cookie Domain.

## Session policy

- Access JWT: 15 minutes.
- Refresh JWT: up to 7 days, stored only as a SHA-256 hash in PostgreSQL.
- Successful refresh rotates the refresh token and advances the idle expiry.
- Idle session expiry: 7 days.
- Absolute session expiry: 30 days from initial sign-in.
- Reuse of a rotated refresh token revokes the complete session family.
- Every authenticated request checks the persisted session so logout and revocation take effect immediately.

## Security and operations

- Google OAuth transaction values are one-time and expire after 10 minutes.
- The PKCE verifier is encrypted at rest; use a unique, random 32-byte encryption key.
- JWTs use HS256 with a secret of at least 32 bytes. Keep signing secrets out of Git and use independent secrets for JWT, CSRF and OAuth transaction encryption.
- A PostgreSQL-backed rate-limit table provides shared limits across App Service instances. It fails closed if the store is unavailable.
- Proxy trust is numeric and configurable. Use `TRUST_PROXY_HOPS=0` locally and set the correct hop count after validating the Azure ingress path; do not blindly trust all forwarded headers.
- Pino emits structured JSON logs and redacts common token, cookie and authorization fields. Application Insights telemetry is enabled when `APPLICATIONINSIGHTS_CONNECTION_STRING` is configured.
- API documentation is off by default in production.
- Do not log OAuth callback query strings, cookies, Authorization headers, or raw tokens.
- This phase does not implement password authentication, RBAC, account deletion, or the frontend callback page.

## Commands

```bash
pnpm --filter api dev
pnpm --filter api build
pnpm --filter api typecheck
pnpm --filter api lint
pnpm --filter api test
pnpm --filter api db:migrate:dev
pnpm --filter api db:migrate:deploy
```

## Azure App Service

Deploy the container with port `3001` and set `WEBSITES_PORT=3001`. Configure the application settings for `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `FRONTEND_AUTH_SUCCESS_REDIRECT_URL`, `CORS_ORIGINS`, `JWT_SECRET`, `CSRF_SECRET`, `OAUTH_TRANSACTION_ENCRYPTION_KEY`, and `TRUST_PROXY_HOPS`. Keep production credentials in App Service settings or GitHub environment secrets, never in the image.

Set the production Google authorized redirect URI to `https://YOUR_DOMAIN/api/v1/auth/google/callback`. Configure the reverse proxy so the public `/api` path reaches the API and the frontend remains on the same origin. Run `prisma migrate deploy` as a release step against the production database before moving traffic to a version that requires the migration.

The GitHub deployment workflow uses GHCR and the GitHub `production` environment. Configure the environment's required reviewers, and add `AZURE_WEBAPP_NAME`, `AZURE_WEBAPP_PUBLISH_PROFILE`, and `PRODUCTION_DATABASE_URL` secrets before enabling automatic production deployment.
