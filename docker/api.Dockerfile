FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* tsconfig.base.json ./
COPY packages/config/package.json packages/config/tsconfig.json ./packages/config/
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/

RUN pnpm install --frozen-lockfile || pnpm install

COPY packages/config/src ./packages/config/src
COPY packages/shared/src ./packages/shared/src
COPY packages/db/src ./packages/db/src
COPY apps/api/src ./apps/api/src

RUN pnpm --filter @taskforge/config build \
  && pnpm --filter @taskforge/shared build \
  && pnpm --filter @taskforge/db build \
  && pnpm --filter @taskforge/api build

EXPOSE 3001
CMD ["node", "apps/api/dist/server.js"]
