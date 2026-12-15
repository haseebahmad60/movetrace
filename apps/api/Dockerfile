# Container image for the API. Build from the repo root (it needs the whole workspace):
#   docker build -f apps/api/Dockerfile -t movetrace-api .
#   docker run -p 3000:3000 -e DATABASE_URL=pglite://memory movetrace-api
# Explained in docs/learn/14-deployment.md.

# 0. Shared base: Node plus pnpm, and only the package.json files. Copying those first
#    lets Docker reuse the install layers until a dependency changes.
FROM node:24-slim AS base
WORKDIR /app
ENV CI=true
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/

# 1. Production dependencies only.
FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter "@movetrace/api..."

# 2. Build: all dependencies plus the source, then bundle with tsup.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@movetrace/api..."
COPY packages/core packages/core
COPY apps/api apps/api
RUN pnpm --filter @movetrace/api build

# 3. The image that runs: production dependencies, the bundle and the migrations.
#    No compilers, no dev tools, no source.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/apps/api/node_modules apps/api/node_modules
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/drizzle apps/api/drizzle
COPY apps/api/package.json apps/api/
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]
