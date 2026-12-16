# TaskForge AWS Deployment Readiness Audit

> **Audit Date:** 2026-12-09  
> **Scope:** Milestone 1 — Repository & AWS Production Readiness Audit (Read-only codebase audit; **no AWS resources have been provisioned or deployed**)  
> **Target Stack:** MERN (`MongoDB/Mongoose + Express + React + Node.js`) + TypeScript + optional `BullMQ/Redis` + `Expo` React Native Mobile Companion

---

## 1. Executive Readiness Verdict

**Verdict: NOT READY for production AWS deployment (Local & Docker Development Release Candidate only).**

TaskForge is a well-structured TypeScript `pnpm` monorepo whose core job engine, DAG workflow orchestrator, repeatable cron scheduler, SSE monitoring, authentication/RBAC, Prometheus `/metrics`, and Playwright/Vitest test suites are verified locally against MongoDB (`QUEUE_DRIVER=mongo`). However, **several critical security, configuration, reliability, and infrastructure gaps** block direct deployment to AWS:

1. **Insecure Production Config Defaults:** `AUTH_REQUIRED` defaults to `false` (`packages/config/src/env.ts`), and `JWT_SECRET` / `API_KEY_PEPPER` fall back to hardcoded development defaults even when `NODE_ENV=production`.
2. **Unauthenticated Endpoints & Open Registration:** `GET /metrics` and `GET /api/v1/info` bypass authentication, `POST /api/v1/auth/register` is publicly open, and browser `EventSource` SSE (`apps/web/src/hooks/useEventStream.ts`) cannot send `Authorization: Bearer` headers when `AUTH_REQUIRED=true`.
3. **Critical `QUEUE_DRIVER=bullmq` Parity Blockers:** In `apps/worker/src/worker.ts`, stale-lease recovery (`recoverStaleJobsOnce`), repeatable cron scheduling (`tickSchedulesOnce`), and DAG workflow advancement (`tickWorkflowExecutionsOnce`) **only execute when `QUEUE_DRIVER=mongo`** and are skipped in `bullmq` mode. Additionally, manual retries reuse the same BullMQ `jobId`, and there is no outbox relay if Redis dispatch fails after MongoDB persistence.
4. **Redis TLS & URL Support Missing:** `packages/config/src/env.ts` accepts `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD` without `REDIS_URL` or TLS (`rediss://` / `tls: {}`), which blocks encrypted ElastiCache connections.
5. **Container & IaC Gaps:** Dockerfiles run as `root`, ship single-stage builds with `devDependencies` and `|| pnpm install` lockfile fallbacks, `docker/web.Dockerfile` runs `vite preview`, and no Terraform IaC, AWS OIDC CD workflows, or CloudWatch alarms exist yet.

---

## 2. Existing Infrastructure & Codebase Inventory

| Area | Existing Assets (Verified in Repository) | Current Status / Notes |
|---|---|---|
| **Monorepo & Tooling** | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `pnpm-lock.yaml` | `pnpm@10.34.9`, Node `>=20`, 7 workspaces (`apps/api`, `apps/worker`, `apps/web`, `apps/mobile`, `packages/config`, `packages/db`, `packages/shared`). |
| **API Service** | `apps/api/src/app.ts`, `apps/api/src/server.ts`, `apps/api/src/routes/*.ts` | Express 4 + Zod + `pino-http` + CORS + in-memory rate limiter + `/health`, `/ready`, `/metrics`, `/api/v1/*`. |
| **Worker Service** | `apps/worker/src/index.ts`, `worker.ts`, `executor.ts`, `scheduler.ts`, `workflowOrchestrator.ts` | Independent Node process with 5 handlers (`apps/worker/src/handlers/builtInHandlers.ts`), heartbeats (`WorkerModel`), `SIGINT`/`SIGTERM` drain. |
| **Web Dashboard** | `apps/web/` (`vite.config.ts`, `src/lib/api.ts`, `src/hooks/useEventStream.ts`) | React 18 + Vite 6 + Tailwind + TanStack Query + Recharts; build-time `VITE_API_BASE_URL` env var (`vite build` emits `668.22 kB` / `185.59 kB` gzip main bundle, triggering Vite >500 kB chunk warning). |
| **Mobile Companion** | `apps/mobile/` (`app.json`, `App.tsx`, `src/api.ts`) | Expo SDK 52 + React Native; runtime-configurable Backend API URL in Settings tab + JWT login. |
| **Database Layer** | `packages/db/src/connection.ts`, `models/*.ts`, `seed.ts` | Mongoose 11 models (`Job`, `JobAttempt`, `Schedule`, `Workflow`, `WorkflowStep`, `WorkflowExecution`, `User`, `ApiKey`, `Worker`, `JobEvent`, `AuditLog`). |
| **Containers & Compose** | `docker/api.Dockerfile`, `docker/worker.Dockerfile`, `docker/web.Dockerfile`, `docker-compose.yml` | Local multi-container setup with `mongo:7`, `redis:7-alpine` (`--appendonly yes`), `api`, `worker` (`QUEUE_DRIVER=bullmq`), and `web` (`vite preview`). |
| **CI Pipeline** | `.github/workflows/ci.yml` | Single `verify` job on `ubuntu-latest` with `mongo:7` service container: `pnpm install --frozen-lockfile`, `build`, `typecheck`, `test`, `seed`, Playwright E2E. |
| **Cloud / IaC** | *None* | No `infrastructure/terraform/` directory, no ECS task definitions, no S3/CloudFront config, no AWS OIDC CD workflows. |

---

## 3. Target AWS Architecture & Gap Matrix

### 3.1 Target Architecture & Independent Deployability

```text
  [React SPA (apps/web)]                   [Expo Mobile (apps/mobile)]
   S3 (Private) + CloudFront (HTTPS)        Native HTTP/TLS Client
               |                                      |
               +------------------+-------------------+
                                  | HTTPS (REST + SSE)
                                  v
                    [Application Load Balancer (ACM TLS)]
                                  | HTTP (:3001)
                                  v
             +--------------------+--------------------+
             |  ECS Cluster (Fargate)                  |
             |  +-----------------+  +--------------+  |
             |  | taskforge-api   |  | taskforge-   |  |  <-- Independently
             |  | (N tasks, :3001)|  | worker (M)   |  |      deployable ECS
             |  +--------+--------+  +------+-------+  |      services
             +-----------|------------------|----------+
                         |                  |
            +------------+--------+---------+------------+
            | Private/TLS         |                      | Private/TLS
            v                     v                      v
  [MongoDB Atlas on AWS]   [ElastiCache Redis]   [AWS Secrets Manager /
  (Authoritative State,    (BullMQ Queues when    CloudWatch Logs & Alarms]
   Replica Set + TLS)       QUEUE_DRIVER=bullmq)
```

**Independent Deployability Model:**
- **Web (`apps/web`):** Built statically (`pnpm --filter @taskforge/web build` -> `apps/web/dist/`), synced to S3, and invalidated in CloudFront without touching API or Worker ECS services.
- **API (`apps/api`):** Built into `ecr/taskforge-api:<git-sha>` and rolled out via the `taskforge-api` ECS Service behind the ALB.
- **Worker (`apps/worker`):** Built into `ecr/taskforge-worker:<git-sha>` and rolled out independently via the `taskforge-worker` ECS Service (zero ALB ingress; scales independently by queue depth/CPU).
- **Mobile (`apps/mobile`):** Connects over public **HTTPS** to the ALB API endpoint (`https://api.<domain>`). Native `fetch` does not require CORS, but `AUTH_REQUIRED=true` requires JWT login via `POST /api/v1/auth/login`.

### 3.2 Architecture Gap Matrix

| Component | Target AWS Requirement | Current State in Repo | Gap & Severity |
|---|---|---|---|
| **Web Hosting** | Private S3 + CloudFront (OAC, HTTPS redirect, SPA routing, cache headers) | `docker/web.Dockerfile` runs `vite preview --port 4173`; no S3/CloudFront IaC | **High:** Replace `vite preview` with S3/CloudFront deployment + immutable asset caching (`index.html` no-cache). |
| **API Compute** | ECS Fargate behind HTTPS ALB, non-root minimal image, `/ready` health check | `docker/api.Dockerfile` single-stage root image; `trust proxy` not set in `app.ts` | **High:** Multi-stage non-root image, set `app.set("trust proxy", 1)`, ALB TLS termination, graceful SSE close on `SIGTERM`. |
| **Worker Compute** | Independent ECS Fargate tasks, unique `WORKER_ID`, container health check | `docker/worker.Dockerfile` single-stage root image; `WORKER_ID` defaults to `worker-local-1`; no health check | **High:** Multi-stage non-root image, task-unique `WORKER_ID` (e.g. ECS metadata or `hostname`+PID), worker health check, BullMQ loop parity. |
| **Mobile Connectivity** | Public HTTPS API endpoint, no hardcoded dev credentials | `apps/mobile/src/api.ts` defaults to `http://10.0.2.2:3001` / `http://localhost:3001`; `App.tsx` pre-fills `admin@taskforge.local` / `TaskForgeAdmin123!` | **Medium:** Add production HTTPS `EXPO_PUBLIC_API_URL` build config and remove pre-filled credentials in production builds. |
| **Database** | Managed MongoDB Atlas on AWS (replica set `mongodb+srv://`, TLS, private peering/allowlist) | Local `mongodb://127.0.0.1:27017/taskforge` | **Medium:** Validate Atlas URI, connection pool sizing (`maxPoolSize: 10` in `packages/db/src/connection.ts`), and TTL retention indexes. |
| **Queue / Redis** | ElastiCache for Redis (or Valkey) with TLS + `noeviction` when `QUEUE_DRIVER=bullmq` | `ioredis` connects via plaintext `REDIS_HOST`/`REDIS_PORT`; BullMQ parity gaps in `worker.ts` | **Critical:** Add `REDIS_URL`/TLS support and fix BullMQ maintenance loops, retry `jobId`, and outbox relay. |
| **CI/CD & IaC** | Terraform (`infrastructure/terraform/`) + GitHub Actions with OIDC & manual prod approval | Only `.github/workflows/ci.yml` test workflow exists | **High:** Add Terraform modules + remote state bootstrap + OIDC build/deploy workflows. |

---

## 4. Environment & Secret Configuration Audit

All configuration parsing lives in `packages/config/src/env.ts` (`apiEnvSchema`, `workerEnvSchema`) and `.env.example`.

| Env Var | Current Schema / Default (`packages/config/src/env.ts`) | AWS Readiness Gap |
|---|---|---|
| `NODE_ENV` | `"development" \| "test" \| "production"` (default `"development"`) | Must be `"production"` in ECS task definitions; currently no production startup validation enforces strictness. |
| `PORT` / `API_PORT` | Uses `API_PORT` (default `3001`); **`PORT` is ignored** | Standardize or accept `PORT` fallback if platform tooling expects `PORT`; keep `API_PORT=3001` aligned with container port. |
| `MONGODB_URI` | String, defaults to `mongodb://127.0.0.1:27017/taskforge` | Must come from Secrets Manager (`mongodb+srv://...` with TLS); default must be rejected when `NODE_ENV=production`. |
| `REDIS_URL` / `REDIS_*` | Uses `REDIS_HOST` (`127.0.0.1`), `REDIS_PORT` (`6379`), `REDIS_PASSWORD` (`""`); **no `REDIS_URL` or TLS** | Add `REDIS_URL` (`rediss://...`) and/or `REDIS_TLS=true` support in `env.ts`, `dispatcher.ts`, and `worker.ts` for ElastiCache encryption in transit. |
| `QUEUE_DRIVER` | `"mongo" \| "bullmq"` (default `"mongo"`) | Keep `"mongo"` functional for low-cost/single-node mode; fix `"bullmq"` parity before enabling `"bullmq"` in AWS. |
| `AUTH_REQUIRED` | Optional `"true" \| "false"`, transforms missing/undefined to `false` | **Blocker:** Must default to `true` (or fail startup if `false`) when `NODE_ENV=production` or staging. |
| `JWT_SECRET` | `min(16)` with hardcoded default `"dev-only-change-me-32-chars-minimum-secret"` | **Blocker:** Require >= 32 chars/bytes from Secrets Manager and reject the dev default in staging/production. |
| `API_KEY_PEPPER` | `min(8)` with hardcoded default `"dev-only-change-me-pepper"` | **Blocker:** Require high-entropy secret from Secrets Manager and reject the dev default in staging/production. |
| `CORS_ORIGIN` | Single string defaulting to `"http://localhost:5173"` | **Gap:** Set to CloudFront / custom HTTPS origin; support comma-separated allowlist if multiple origins (e.g. CloudFront + custom domain) are needed. |
| `LOG_LEVEL` | `"fatal" \| "error" \| "warn" \| "info" \| "debug" \| "trace" \| "silent"` (default `"info"`) | Adequate; ensure `info` or `warn` in production to control CloudWatch ingestion costs. |
| `VITE_API_BASE_URL` | Used in `apps/web/src/lib/api.ts` (defaults to `http://localhost:3001`) | Baked into static JS at Vite build time. Must be injected per environment during the Web build step or switched to runtime `/config.json`. |

---

## 5. Security & RBAC Concerns

1. **Authentication Disabled by Default (`AUTH_REQUIRED=false`):**
   - `enforceIfAuthRequired` in `apps/api/src/middleware/auth.ts` is a no-op unless `AUTH_REQUIRED=true`. Staging and production **must** enforce `AUTH_REQUIRED=true` and reject dev defaults for `JWT_SECRET` and `API_KEY_PEPPER`.
2. **Unauthenticated Public Endpoints:**
   - `GET /metrics` (`apps/api/src/app.ts:160`) is mounted before auth middleware, exposing operational job/worker counts and HTTP request volume on the public ALB. Restrict `/metrics` via bearer auth/network policy or block `/metrics` at the ALB listener.
   - `GET /api/v1/info` (`app.ts:145`) is unauthenticated and discloses stack/driver/queue metadata.
3. **Public Self-Registration (`POST /api/v1/auth/register`):**
   - In `apps/api/src/routes/auth.ts:24-43`, anyone can register a `DEVELOPER` account (and the very first user on an empty DB can self-assign `ADMIN`). In staging/production, disable public registration (`ALLOW_PUBLIC_REGISTRATION=false`) or require an existing `ADMIN` token / bootstrap CLI.
4. **Web Client Auth Bugs Under `AUTH_REQUIRED=true`:**
   - **SSE Stream (`apps/web/src/hooks/useEventStream.ts:26`):** Uses browser `new EventSource(...)`, which cannot attach `Authorization: Bearer` headers. When `AUTH_REQUIRED=true`, `GET /api/v1/events` will fail with `401 Unauthorized` unless switched to a `fetch` streaming reader or short-lived SSE ticket/cookie.
   - **Schedule Deletion (`apps/web/src/lib/api.ts:245`):** `deleteSchedule` calls `fetch` directly without the `Authorization` header (unlike `apiRequest`), causing `401` when `AUTH_REQUIRED=true`.
5. **Development Credentials in Source & Seed Script:**
   - `apps/web/src/components/SettingsPanel.tsx:21-23` and `apps/mobile/App.tsx:39-40` pre-populate `admin@taskforge.local` / `TaskForgeAdmin123!` in initial component state, matching `packages/db/src/seed.ts`. Remove hardcoded credential defaults in production UI builds and never run dev seeding in production without immediate password rotation.
6. **API Key Scope Enforcement & JWT Hardening:**
   - `ApiKeyModel` stores `scopes` (default `["jobs:read", "jobs:write"]`), but `apps/api/src/middleware/auth.ts` only checks `user.role` and ignores `scopes`.
   - `apps/api/src/security/crypto.ts` signs HS256 JWTs with 24h expiry (`86400`s) and no `iss`/`aud` validation or revocation mechanism.
7. **HTTPS, Proxy Trust, CORS & Rate Limiting:**
   - Terminate TLS at the ALB (ACM) and CloudFront; redirect HTTP -> HTTPS.
   - `app.ts` does not call `app.set("trust proxy", 1)`. Behind an ALB, `req.ip` resolves to the ALB ENI IP, causing `createRateLimitMiddleware` (`apps/api/src/middleware/rateLimit.ts`) to share one rate-limit bucket across all anonymous clients.
   - `createRateLimitMiddleware` uses an **unbounded in-memory `Map`** per API task (does not share state across multiple ECS tasks and never evicts expired entries unless keys repeat). Move to Redis-backed rate limiting (or add TTL pruning + AWS WAF/ALB rate rules).
8. **Private DB/Redis Connectivity & Container Hardening:**
   - Place MongoDB Atlas and ElastiCache behind private security groups / VPC peering or strict IP/TLS controls (`mongodb+srv://`, `rediss://`); never open `27017` or `6379` to `0.0.0.0/0`.
   - Add non-root `USER node`, multi-stage production builds, and remove `|| pnpm install` fallback in `docker/api.Dockerfile` and `docker/worker.Dockerfile`.
   - **Git History & Secrets Hygiene:** Verified on `2026-12-09` across `HEAD` and full commit history (`abab539`, 108 files): `git ls-files '*env*'` tracks only `.env.example` and non-secret config/source files (no `.env*` secret files tracked or present), and secret regex scanning returned **0 matches** for AWS keys, private keys, or provider tokens. Still add CI secret scanning, and add `MONGODB_URI`/`REDIS_PASSWORD` patterns to `REDACT_PATHS` in `packages/config/src/logger.ts` as defense-in-depth.

---

## 6. Observability, Reliability & BullMQ Parity Gaps

### 6.1 Delivery Model: At-Least-Once + Idempotency (Not Exactly-Once)

TaskForge operates under an **at-least-once delivery guarantee**—never "exactly-once" execution—because distributed worker crashes, network partitions, or lease expirations after external side effects can cause a job to be claimed and executed more than once.

**Existing Idempotency & Duplicate-Protection Mechanisms:**
- **API Enqueue Deduplication:** Optional `idempotencyKey` with a unique sparse index on `JobModel` (`packages/db/src/models/job.ts:77`) and `11000` race handling in `apps/api/src/routes/jobs.ts:86-103`.
- **Schedule & Workflow Keys:** Deterministic keys `schedule:<scheduleId>:<nextRunAtMs>` (`apps/worker/src/scheduler.ts:120`) and `wf:<executionId>:<stepKey>` (`apps/worker/src/workflowOrchestrator.ts:117`).
- **Attempt Guard:** Unique compound index `(jobId, attemptNumber)` on `JobAttemptModel` (`packages/db/src/models/job.ts:114`); `executeClaimedJob` (`apps/worker/src/executor.ts:33-46`) catches duplicate `11000` errors and returns `"SKIPPED_DUPLICATE"`.

**Remaining Reliability & Idempotency Gaps:**
1. **Handler-Level Side-Effect Idempotency:** Because `attemptCount` increments on every claim/recovery, `(jobId, attemptNumber)` blocks duplicate delivery of the *same* attempt, **not** side effects from a prior crashed attempt. Real production handlers (email/webhooks/billing) must pass `idempotencyKey` or `jobId` to downstream services.
2. **Dual-Write Outbox Gap (`QUEUE_DRIVER=bullmq`):** `jobs.ts` and `workflows.ts` save `JobModel` (`outboxStatus: "PENDING"`) and then call `dispatcher.dispatch(...)` (`outboxStatus: "PUBLISHED"`). If Redis fails or the API task restarts between those two writes, the job remains stuck in MongoDB with `outboxStatus: "PENDING"` because **no outbox publisher polls and dispatches `PENDING` jobs**.

### 6.2 `QUEUE_DRIVER=bullmq` Parity Blockers

Before using `QUEUE_DRIVER=bullmq` with ElastiCache in AWS, the following codebase defects must be resolved:

| # | Blocker | Code Location | Impact |
|---|---|---|---|
| 1 | **Scheduler, Lease Recovery & DAG Orchestrator Skipped** | `apps/worker/src/worker.ts:182-233` | `runMaintenanceAndPoll()` (which runs `recoverStaleJobsOnce`, `tickSchedulesOnce`, and `tickWorkflowExecutionsOnce`) is inside `else if (enableDbPolling)` and **never runs** when `QUEUE_DRIVER=bullmq`. Furthermore, `tickWorkflowExecutionsOnce` is not passed a BullMQ `onJobQueued` dispatcher callback. |
| 2 | **Manual Retry / Step Retry `jobId` Collision** | `apps/api/src/queue/dispatcher.ts:49`, `routes/jobs.ts:275`, `routes/workflows.ts:255` | `queue.add(..., { jobId: job.jobId, removeOnFail: 1000 })` keeps failed jobs in Redis. Re-queuing a `FAILED` job with the same BullMQ `jobId` is silently ignored by BullMQ. |
| 3 | **Hardcoded BullMQ Backoff** | `apps/api/src/queue/dispatcher.ts:53-56`, `worker.ts:217-219` | Hardcodes `delay: 1000` exponential backoff in BullMQ, ignoring `JobModel.backoffBaseMs` and `backoffMaxMs`. |
| 4 | **No Outbox Relay for `PENDING` Jobs** | `apps/api/src/routes/jobs.ts:117-127`, `workflows.ts:374-385` | Crash or Redis blip after Mongo write leaves orphaned jobs that workers never pull in `bullmq` mode. |
| 5 | **Cancel Not Propagated to Redis** | `apps/api/src/routes/jobs.ts:290-350` | Cancelling a delayed/queued job updates MongoDB only; stale BullMQ jobs remain in Redis until worker claim skips them. |

### 6.3 Health, Lease Recovery & Graceful Shutdown Gaps

- **API `SIGTERM` Hang Risk (`apps/api/src/server.ts:30-52`):** Calls `server.close(...)` without a forced timeout and without closing open `GET /api/v1/events` SSE streams. Long-lived SSE connections will stall ECS task draining until ECS sends `SIGKILL`.
- **Worker Health Check Missing:** `apps/worker` exposes no HTTP/TCP health probe or ECS container health check command (relying solely on MongoDB `WorkerModel` heartbeats every `5000ms`).
- **Worker Lease Duration < Max Job Timeout:** `claimNextMongoJob` (`apps/worker/src/worker.ts:41`) sets a fixed `60_000ms` lease with **no heartbeat renewal**, whereas `JobModel.timeoutMs` permits up to `300_000ms`. Jobs running longer than 60s will be prematurely recovered as stale by another worker!
- **Duplicate `WORKER_ID` Risk:** Default `WORKER_ID=worker-local-1` will collide across ECS tasks unless derived dynamically per task (e.g., ECS task ID / container hostname + PID).

### 6.4 Observability Gaps

- **Metrics (`apps/api/src/routes/metrics.ts`):** `taskforge_http_requests_total` is process-local in memory (resets on task recycle), lacks route/status/latency histograms, executes 3 MongoDB queries on every scrape, and exposes no BullMQ queue depth, DLQ, or failed-job age metrics.
- **Tracing & Logs:** `packages/config/src/tracing.ts` generates/propagates W3C `traceparent` headers, and `packages/config/src/logger.ts` emits structured Pino JSON logs, **but** no OpenTelemetry SDK/OTLP exporter exists to send traces to AWS X-Ray/OTel Collector, and worker execution logs do not automatically attach `job.correlationId` as a Pino child logger binding.
- **Collection Retention:** `JobEventModel` and `AuditLogModel` have no MongoDB TTL indexes, risking unbounded storage growth.
- **Alarms:** No CloudWatch Metric Filters or Alarms exist for 5xx spikes, `/ready` failures, stale workers (`taskforge_workers_active == 0`), or `FAILED` job surges.

---

## 7. Required AWS Resources, Dependencies & Operational Complexity

### 7.1 Required AWS & External Managed Resources

| Resource | Purpose | Operational Complexity (Solo Dev) |
|---|---|---|
| **Terraform Remote State (S3 + Lock)** | Encrypted Terraform state bucket + locking | **Low** |
| **VPC, Subnets, Security Groups** | Network isolation between ALB, ECS tasks, and data stores | **Medium** |
| **ECR (`taskforge-api`, `taskforge-worker`)** | Private container registries with scan-on-push & image lifecycle cleanup | **Low** |
| **IAM Roles & GitHub OIDC Provider** | Keyless CI/CD deployment role, ECS Task Execution Role, least-privilege ECS Task Role | **Medium** |
| **Secrets Manager / SSM Parameter Store** | Storage for `MONGODB_URI`, `JWT_SECRET`, `API_KEY_PEPPER`, `REDIS_PASSWORD`/URL | **Low** |
| **MongoDB Atlas on AWS (External)** | Managed replica set in matching AWS region + TLS + backups | **Low** |
| **ElastiCache for Redis / Valkey (Optional for BullMQ)** | Managed Redis for `QUEUE_DRIVER=bullmq` (`noeviction`, TLS) | **Medium** |
| **ALB + ACM Certificate + Route 53 (Optional)** | HTTPS termination, `/ready` health checks, target group routing to API | **Medium** |
| **ECS Cluster + Fargate Services (`api`, `worker`)** | Independent container orchestration, auto-restart, scaling | **Medium–High** |
| **S3 (Private) + CloudFront (OAC)** | Static React dashboard hosting with global HTTPS CDN | **Low–Medium** |
| **CloudWatch Logs, Metrics & Alarms + AWS Budgets** | Centralized Pino JSON logs, operational alerts, and spend alerts | **Low** |

### 7.2 Ordered Deployment Dependencies

1. **State & Billing Guardrails:** Create AWS Budgets alerts + Terraform remote state S3 bucket & lock mechanism.
2. **Network & Security Perimeter:** Provision VPC, subnets, route tables, and least-privilege Security Groups.
3. **Data Stores & Secrets:** Provision MongoDB Atlas cluster on AWS (same region), optional ElastiCache Redis (`noeviction`, TLS), and populate Secrets Manager / SSM secrets (`JWT_SECRET`, `API_KEY_PEPPER`, `MONGODB_URI`, `REDIS_URL`).
4. **Registries & IAM/OIDC:** Provision ECR repositories, ECS Task Execution/Task IAM roles, and GitHub Actions OIDC IAM role.
5. **Container Build & Push:** Harden Dockerfiles and push initial `taskforge-api` and `taskforge-worker` images to ECR.
6. **Backend Services:** Deploy ALB + ACM TLS cert, ECS Cluster, `taskforge-api` Fargate service (`/ready` target check), and `taskforge-worker` Fargate service (`AUTH_REQUIRED=true`).
7. **Frontend Hosting:** Build `apps/web` with `VITE_API_BASE_URL=https://api.<domain>`, upload to private S3 bucket, and configure CloudFront distribution + ALB `CORS_ORIGIN` update.
8. **Observability & Mobile Verification:** Configure CloudWatch log retention, alarms, and verify Expo mobile app (`apps/mobile`) against the public HTTPS API endpoint.

---

## 8. Low-Cost Student Portfolio Considerations & Mandatory Pricing Review

> **Important:** AWS Free Tier eligibility, promotional credits, and regional rates vary by account age, usage, and AWS policy changes. **Do not assume any resource is free or commit to a fixed monthly dollar figure.** Perform a live pricing review before deploying anything.

1. **Strict Environment Separation (`dev` / `staging` / `prod`):**
   - **`dev` (Local):** Windows/Docker Compose (`QUEUE_DRIVER=mongo` or local Docker Redis), `$0` cloud spend.
   - **`staging` (Ephemeral AWS):** Separate Terraform workspace/tfvars, separate Atlas DB/cluster, `AUTH_REQUIRED=true`, scaled to `desired_count = 0` or destroyed via `terraform destroy` when not actively testing.
   - **`prod` (Portfolio Demo):** Separate secrets and database, manual approval gate in GitHub Actions before `apply`/deploy, `AUTH_REQUIRED=true`.
2. **Continuous-Charge Resource Warnings (Even at Zero Traffic):**
   - **NAT Gateways:** Charge hourly plus per-GB data processing regardless of idle traffic. For initial student experiments, evaluate running ECS tasks in public subnets with `assign_public_ip = true` and strict Security Groups (allowing egress only where required and ingress only from the ALB) instead of a NAT Gateway, or tear down the stack between demo sessions.
   - **Application Load Balancer (ALB):** Charges continuously per hour while provisioned. Keep a single ALB per active environment and tear down staging when idle.
   - **ECS Fargate Tasks:** Billed per vCPU-second and GB-second while running. Scale `api` and `worker` `desired_count = 0` between portfolio demos if continuous uptime is not required.
   - **ElastiCache for Redis:** Provisioned cache nodes bill continuously per hour. Because TaskForge retains a verified **`QUEUE_DRIVER=mongo`** driver, initial low-cost deployments can run against MongoDB Atlas (without ElastiCache) and enable ElastiCache only for `bullmq` distributed-queue demos.
   - **Secrets Manager & CloudWatch Logs:** Secrets Manager bills per secret per month (SSM Parameter Store `Standard` `SecureString` is a lower-cost alternative for non-rotating portfolio secrets); set CloudWatch log retention (e.g., 7–14 days) instead of `Never Expire`.
3. **Mandatory Pre-Deployment Pricing Review Gate:**
   - Before running `terraform apply` for any non-local environment:
     1. Estimate the exact topology in the **AWS Pricing Calculator** for your chosen region (`us-east-1` or nearest region) and verify **MongoDB Atlas** cluster tier terms.
     2. Configure **AWS Budgets** (e.g., low threshold + forecasted spend email alerts) and IAM billing access **before** creating ALB, NAT, ECS, or ElastiCache resources.
