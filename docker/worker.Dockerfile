FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS builder
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/config/package.json packages/config/tsconfig.json ./packages/config/
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/worker/package.json apps/worker/tsconfig.json ./apps/worker/

RUN pnpm install --frozen-lockfile

COPY packages/config/src ./packages/config/src
COPY packages/shared/src ./packages/shared/src
COPY packages/db/src ./packages/db/src
COPY apps/worker/src ./apps/worker/src

RUN pnpm --filter @taskforge/config build \
  && pnpm --filter @taskforge/shared build \
  && pnpm --filter @taskforge/db build \
  && pnpm --filter @taskforge/worker build

FROM base AS prod-deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/config/package.json ./packages/config/
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY apps/worker/package.json ./apps/worker/

RUN pnpm install --frozen-lockfile --prod --ignore-scripts \
  && mkdir -p packages/config/node_modules packages/shared/node_modules packages/db/node_modules apps/worker/node_modules

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
ENV WORKER_HEALTH_PORT=3002
WORKDIR /app

RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack

COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=prod-deps /app/package.json ./package.json
COPY --chown=node:node --from=prod-deps /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --chown=node:node --from=prod-deps /app/packages/config/package.json ./packages/config/package.json
COPY --chown=node:node --from=prod-deps /app/packages/config/node_modules ./packages/config/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/shared/package.json ./packages/shared/package.json
COPY --chown=node:node --from=prod-deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/db/package.json ./packages/db/package.json
COPY --chown=node:node --from=prod-deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --chown=node:node --from=prod-deps /app/apps/worker/package.json ./apps/worker/package.json
COPY --chown=node:node --from=prod-deps /app/apps/worker/node_modules ./apps/worker/node_modules

COPY --chown=node:node --from=builder /app/packages/config/dist ./packages/config/dist
COPY --chown=node:node --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --chown=node:node --from=builder /app/packages/db/dist ./packages/db/dist
COPY --chown=node:node --from=builder /app/apps/worker/dist ./apps/worker/dist

USER node
EXPOSE 3002

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.WORKER_HEALTH_PORT || 3002) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/worker/dist/index.js"]
