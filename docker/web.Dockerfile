FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

ARG VITE_API_BASE_URL=http://localhost:3001
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* tsconfig.base.json ./
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN pnpm install --frozen-lockfile || pnpm install

COPY apps/web ./apps/web
RUN pnpm --filter @taskforge/web build

EXPOSE 4173
CMD ["pnpm", "--filter", "@taskforge/web", "preview", "--host", "0.0.0.0", "--port", "4173"]
