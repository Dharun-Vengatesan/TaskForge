# TaskForge Project Status

> Single source of truth for completed, in-progress, planned, and blocked work.

**Architecture Stack:** MERN (**M**ongoDB/Mongoose + **E**xpress + **R**eact + **N**ode.js) + TypeScript + BullMQ/Redis option
**Current Milestone:** All 6 Milestones Completed (Release Candidate)
**Last Updated:** 2026-12-08

## Completed

- **Milestone 1 — Foundation:** `pnpm` workspace monorepo, strict TypeScript (`tsconfig.base.json`), `@taskforge/config`, `@taskforge/shared`, Docker Compose, GitHub Actions CI.
- **Milestone 2 — MERN Job Engine:** `@taskforge/db` (10 Mongoose models + indexes), `@taskforge/api` Express REST API (`/health`, `/ready`, `/api/v1/jobs`, `/api/v1/metrics/summary`, `/api/v1/queues`, `/api/v1/workers`), `@taskforge/worker` (`mongo` + `bullmq` drivers, 5 executable handlers), React Job Explorer.
- **Milestone 3 — Reliability & Scheduling:** 5-field cron parser + IANA timezone validation, `ScheduleModel`, `/api/v1/schedules`, configurable exponential backoff, duplicate-delivery guard, timeout enforcement, stale-lease recovery, and scheduling UI.
- **Milestone 4 — Live Monitoring (SSE) & Analytics:** `GET /api/v1/events` (`Last-Event-ID` replay + heartbeats), `GET /api/v1/events/history`, `GET /api/v1/analytics`, `useEventStream` React hook, and Recharts visualizations.
- **Milestone 5 — Workflow Orchestration (DAG):** Cycle/dependency DAG validator, `WorkflowModel`/`WorkflowStepModel`/`WorkflowExecutionModel` orchestration, `/api/v1/workflows`, worker DAG progression + failure propagation + step retries, and React Workflows Builder with Order Processing template.
- **Milestone 6 — Security, Observability & Release:**
  - `scrypt` password hashing, HS256 JWT auth (`/api/v1/auth/register`, `/login`, `/me`), RBAC (`ADMIN` / `DEVELOPER` / `VIEWER`), `x-api-key` HMAC-SHA256 authentication (`/api/v1/api-keys`), fixed-window rate limiter (`429`), `AuditLog` tracking (`/api/v1/audit-logs`).
  - Prometheus `GET /metrics` exposition and W3C `traceparent` / `x-trace-id` job correlation.
  - Idempotent demo seed (`pnpm seed`), Settings security/metrics UI, worker graceful-shutdown & crash-recovery tests, Playwright end-to-end browser suite (`pnpm test:e2e`), [docs/API.md](API.md), and [docs/DEPLOYMENT.md](DEPLOYMENT.md).
- **Mobile Companion (`@taskforge/mobile`):** Expo (SDK 52) + React Native + TypeScript + TanStack Query mobile app (`Overview`, `Jobs` triage/retry/cancel, `Workflows` trigger, `Settings` LAN URL + JWT login).

## Environment & Known Limitations

- **MongoDB Running Locally:** `mongosh` and the Windows `MongoDB` service on `127.0.0.1:27017` are running; all DB, API, Worker, and Playwright E2E tests ran against live MongoDB.
- **Docker & Redis Not Installed on Host:** `docker` and `redis-server` are not installed on this Windows host, so live `QUEUE_DRIVER=bullmq` execution and `docker compose up` remain unverified locally (`QUEUE_DRIVER=mongo` is verified end-to-end).
- **Cloud Deployment:** Not deployed to any cloud provider; production steps are documented in [docs/DEPLOYMENT.md](DEPLOYMENT.md).

## Latest Verification Results

Run on `2026-12-08` after adding `@taskforge/mobile`:

- `pnpm build`: Passed across all 7 workspace packages (`@taskforge/shared`, `@taskforge/config`, `@taskforge/db`, `@taskforge/mobile`, `@taskforge/web`, `@taskforge/api`, `@taskforge/worker`).
- `pnpm typecheck`: Passed (`tsc --noEmit` across all 7 packages).
- `pnpm test`: Passed (`16` Vitest files, `49` tests total):
  - `@taskforge/config`: 4/4 passed
  - `@taskforge/shared`: 11/11 passed (`shared.test.ts` 7/7, `dag.test.ts` 4/4)
  - `@taskforge/mobile`: 2/2 passed (`tests/api.test.ts`)
  - `@taskforge/web`: 1/1 passed
  - `@taskforge/db`: 1/1 passed (live MongoDB)
  - `@taskforge/api`: 19/19 passed
  - `@taskforge/worker`: 11/11 passed
- `pnpm seed`: Passed (`TaskForge seed completed.`).
- `pnpm test:e2e`: Passed (`1/1` Playwright Chrome test in `tests/e2e/taskforge.spec.ts` driving real API, Worker, Vite, and MongoDB processes).
