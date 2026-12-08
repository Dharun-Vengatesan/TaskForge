# TaskForge

**TaskForge — Reliable Background Jobs. Intelligent Workflow Orchestration.**

TaskForge is a developer-focused background job processing and workflow orchestration platform built on the **MERN stack (**MongoDB/Mongoose, **E**xpress, **R**eact, **N**ode.js) with strict **TypeScript** in a `pnpm` monorepo, plus pluggable **BullMQ/Redis** support for multi-node deployments.

---

## Project Progress

- **Current Stage:** All 6 Milestones Completed (47 Vitest unit/integration tests + 1 Playwright E2E test passing)
- **Project Status:** [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md)
- **12-Week Roadmap:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Architecture & ER Diagram:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **API Reference:** [docs/API.md](docs/API.md)
- **Production Deployment Guide:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

| Milestone | Scope | Status |
|---|---|---|
| Milestone 1 | Monorepo, `@taskforge/config`, `@taskforge/shared`, API/Worker/Web skeletons, Docker Compose, CI | Completed |
| Milestone 2 | `@taskforge/db` Mongoose models, Express Job REST API, Worker (`mongo` + `bullmq`) with 5 handlers, React Job Explorer | Completed |
| Milestone 3 | Configurable backoff, duplicate-delivery guard, timeouts, lease recovery, delayed/scheduled & cron jobs | Completed |
| Milestone 4 | SSE live monitoring (`/api/v1/events` with replay & heartbeats), Execution History, Recharts analytics | Completed |
| Milestone 5 | DAG workflows, cycle validation, sequential & parallel steps, failure propagation & step retry | Completed |
| Milestone 6 | JWT & API-key auth, RBAC, rate limiting, audit logs, `/metrics`, trace IDs, seed, Playwright E2E | Completed |

---

## Monorepo Structure

```text
taskforge/
  apps/
    api/          # Express + TypeScript REST API, SSE stream & /metrics
    mobile/       # Expo + React Native + TypeScript on-call mobile companion app
    web/          # React + Vite + Tailwind + TanStack Query + Recharts dashboard
    worker/       # Independent worker process (5 handlers, scheduler, DAG orchestrator)
  packages/
    config/       # Zod env config, Pino redacted logger & W3C trace context
    db/           # Mongoose connection, 11 models & demo seed script
    shared/       # Domain types, Zod schemas, state machine, cron parser, DAG validator
  tests/
    e2e/          # Playwright end-to-end browser tests
  docker/         # Dockerfiles for api, worker, web
  docs/           # ARCHITECTURE.md, API.md, DEPLOYMENT.md, PROJECT_STATUS.md, ROADMAP.md
  docker-compose.yml
  pnpm-workspace.yaml
```

---

## Quickstart & Demo Instructions

### Prerequisites

- Node.js >= 20 (`v26.14.0` verified)
- `pnpm` >= 10 (`npm install -g pnpm@10`)
- MongoDB running locally on `mongodb://127.0.0.1:27017/taskforge` (default `QUEUE_DRIVER=mongo` runs without Redis)
- Optional: Docker + Docker Compose (runs MongoDB + Redis with `QUEUE_DRIVER=bullmq`)

### 1. Install, Build & Seed Demo Data

```bat
cd C:\Users\placement\.gemini\antigravity\scratch\taskforge
copy .env.example .env
pnpm install
pnpm build
pnpm seed
```

Demo accounts created by `pnpm seed`:
- **Admin:** `admin@taskforge.local` / `TaskForgeAdmin123!`
- **Developer:** `dev@taskforge.local` / `TaskForgeDev123!`

### 2. Run All 3 Processes Locally

```bat
:: Terminal 1 — Express API (http://localhost:3001)
pnpm --filter @taskforge/api dev

:: Terminal 2 — Independent Worker
pnpm --filter @taskforge/worker dev

:: Terminal 3 — React Dashboard (http://localhost:5173)
pnpm --filter @taskforge/web dev

:: Terminal 4 (Optional) — Expo Mobile Companion App (scan QR with Expo Go)
pnpm --filter @taskforge/mobile start
```

> When testing on a physical phone over Wi-Fi with Expo Go, open **Settings** inside TaskForge Mobile and set the Backend API URL to `http://<your-PC-LAN-IP>:3001`.

### 3. Docker Compose (Full Stack with BullMQ + Redis)

```bash
docker compose up --build
```

---

## Testing Instructions

```bat
cd C:\Users\placement\.gemini\antigravity\scratch\taskforge
pnpm typecheck
pnpm test
pnpm test:e2e
```

---

## Known Limitations

- Local Windows verification runs with `QUEUE_DRIVER=mongo` against live MongoDB (`127.0.0.1:27017`); `QUEUE_DRIVER=bullmq` with Redis is compiled and configured in `docker-compose.yml` but requires Docker/Redis to execute live.
- Cloud deployment has not been run; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production hardening steps.
