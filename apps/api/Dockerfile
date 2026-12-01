# syntax=docker/dockerfile:1
# Build context: repository root (see docker-compose.yml).
FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campfire/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
# Self-contained production tree: prod deps only, workspace packages copied in (sharp gets its linux binary here).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @campfire/api deploy --prod --legacy /out

FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    API_PORT=3000 \
    UPLOADS_DIR=/data/uploads
WORKDIR /app
COPY --from=build --chown=node:node /out ./
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Node is PID 1 and handles SIGTERM itself (graceful shutdown in src/server.ts); migrations from drizzle/ run at startup.
CMD ["node", "--import", "tsx", "src/server.ts"]
