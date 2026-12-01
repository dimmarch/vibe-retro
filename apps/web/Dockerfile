# syntax=docker/dockerfile:1
# Build context: repository root (see docker-compose.yml).
FROM node:22-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campfire/web...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @campfire/web build

FROM nginx:1.27-alpine
ENV API_PORT=3000 \
    MAX_UPLOAD_MB=5 \
    PUBLIC_URL=
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
# Rendered by the image's 20-envsubst-on-templates.sh into /etc/nginx/conf.d/default.conf.
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
COPY --chmod=755 apps/web/docker/40-campfire-config.sh /docker-entrypoint.d/40-campfire-config.sh
