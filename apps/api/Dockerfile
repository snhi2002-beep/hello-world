# Build from the repository root:
# docker build -f apps/api/Dockerfile -t hello-world-api .
FROM node:24.21.0-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/eslint-config/package.json packages/eslint-config/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
COPY packages/jest-presets/package.json packages/jest-presets/package.json
COPY packages/logger/package.json packages/logger/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN corepack prepare pnpm@12.4.2 --activate
# The current repository lockfile does not yet contain workspace importers.
# Regenerate it during this first install; commit the resulting lockfile afterwards.
RUN pnpm install --no-frozen-lockfile
COPY . .
RUN pnpm --filter api db:generate
RUN pnpm --filter api build

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3001
RUN corepack prepare pnpm@12.4.2 --activate   && groupadd --system --gid 10001 app   && useradd --system --uid 10001 --gid app app
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/eslint-config/package.json packages/eslint-config/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
COPY packages/jest-presets/package.json packages/jest-presets/package.json
COPY packages/logger/package.json packages/logger/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --filter api --prod --no-frozen-lockfile
COPY --from=build --chown=app:app /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=app:app /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=app:app /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY --from=build --chown=app:app /app/apps/api/src/generated ./apps/api/src/generated
USER app
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]