FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* tsconfig.base.json ./
COPY packages/config/package.json packages/config/tsconfig.json ./packages/config/
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/worker/package.json apps/worker/tsconfig.json ./apps/worker/

RUN pnpm install --frozen-lockfile || pnpm install

COPY packages/config/src ./packages/config/src
COPY packages/shared/src ./packages/shared/src
COPY packages/db/src ./packages/db/src
COPY apps/worker/src ./apps/worker/src

RUN pnpm --filter @taskforge/config build \
  && pnpm --filter @taskforge/shared build \
  && pnpm --filter @taskforge/db build \
  && pnpm --filter @taskforge/worker build

CMD ["node", "apps/worker/dist/index.js"]
