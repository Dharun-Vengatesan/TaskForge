FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS builder
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/config/package.json packages/config/tsconfig.json ./packages/config/
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/

RUN pnpm install --frozen-lockfile

COPY packages/config/src ./packages/config/src
COPY packages/shared/src ./packages/shared/src
COPY packages/db/src ./packages/db/src
COPY apps/api/src ./apps/api/src

RUN pnpm --filter @taskforge/config build \
  && pnpm --filter @taskforge/shared build \
  && pnpm --filter @taskforge/db build \
  && pnpm --filter @taskforge/api build

FROM base AS prod-deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/config/package.json ./packages/config/
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY apps/api/package.json ./apps/api/

RUN pnpm install --frozen-lockfile --prod --ignore-scripts \
  && mkdir -p packages/config/node_modules packages/shared/node_modules packages/db/node_modules apps/api/node_modules

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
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
COPY --chown=node:node --from=prod-deps /app/apps/api/package.json ./apps/api/package.json
COPY --chown=node:node --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules

COPY --chown=node:node --from=builder /app/packages/config/dist ./packages/config/dist
COPY --chown=node:node --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --chown=node:node --from=builder /app/packages/db/dist ./packages/db/dist
COPY --chown=node:node --from=builder /app/apps/api/dist ./apps/api/dist

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || process.env.PORT || 3001) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
