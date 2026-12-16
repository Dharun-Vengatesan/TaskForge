FROM node:22-alpine AS builder
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

ARG VITE_API_BASE_URL=http://localhost:3001
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN pnpm install --frozen-lockfile --filter @taskforge/web...

COPY apps/web ./apps/web
RUN pnpm --filter @taskforge/web build

FROM nginxinc/nginx-unprivileged:alpine AS runtime
USER 0
RUN apk upgrade --no-cache
USER 101
COPY --chown=101:101 docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 4173

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4173/index.html || exit 1

CMD ["nginx", "-g", "daemon off;"]
