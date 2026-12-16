# TaskForge

**TaskForge — Reliable Background Jobs. Intelligent Workflow Orchestration.**

TaskForge is a developer-focused background job processing and workflow orchestration platform built on the **MERN stack (**MongoDB/Mongoose, **E**xpress, **R**eact, **N**ode.js) with strict **TypeScript** in a `pnpm` monorepo, plus pluggable **BullMQ/Redis** support for multi-node deployments.

---

## Project Progress

- **Current Stage:** Core Platform (6 Milestones) + **TaskForge v0.2 AWS Deployment & CI/CD (8 Milestones) Complete locally** — **16 Vitest test files (54 tests)** + **1 Playwright E2E test** passing locally; zero live AWS resources provisioned automatically.
- **Project Status:** [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md)
- **12-Week Roadmap:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Core Architecture & ER Diagram:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **API Reference:** [docs/API.md](docs/API.md)
- **AWS v0.2 Architecture & Operations:**
  - [docs/AWS_DEPLOYMENT_READINESS.md](docs/AWS_DEPLOYMENT_READINESS.md) — Readiness & security gap audit
  - [docs/AWS_ARCHITECTURE.md](docs/AWS_ARCHITECTURE.md) — Target ECS Fargate, S3/CloudFront, ElastiCache & MongoDB Atlas architecture
  - [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md) — Terraform bootstrap, OIDC CI/CD, and rollback runbook
  - [docs/SECURITY.md](docs/SECURITY.md) — Security controls & pre-deployment checklist
  - [docs/COST_MANAGEMENT.md](docs/COST_MANAGEMENT.md) — Environment cost tiers, continuous charges & teardown guide
  - [docs/AWS_TROUBLESHOOTING.md](docs/AWS_TROUBLESHOOTING.md) — Failed jobs, crashes, `/ready` & SSE playbooks

| Phase | Scope | Status |
|---|---|---|
| Core Platform (M1–M6) | Monorepo, MERN Job Engine, Reliability/Cron, SSE + Analytics, DAG Workflows, Auth/RBAC/Prometheus, Expo Mobile, Playwright E2E | Completed |
| v0.2 M1 | Repository & AWS Readiness Audit ([docs/AWS_DEPLOYMENT_READINESS.md](docs/AWS_DEPLOYMENT_READINESS.md)) | Completed |
| v0.2 M2 | Application, Security, BullMQ Parity, SSE Auth, and Multi-Stage Non-Root Docker Hardening | Completed |
| v0.2 M3 | Terraform IaC Foundation (`infrastructure/terraform/` bootstrap, 9 modules, `dev`/`staging`/`production`) | Completed |
| v0.2 M4 | GitHub Actions Docker Build, OIDC ECR Publishing & Security/IaC Scan Workflows | Completed |
| v0.2 M5–M6 | ECS Fargate API/Worker & S3/CloudFront OIDC Deploy Workflows + Vite Chunk Splitting | Completed |
| v0.2 M7 | MongoDB TTL Retention, Queue/Capacity `/metrics`, CloudWatch Alarms, AWS Budgets, Security & Cost Docs | Completed |
| v0.2 M8 | Final AWS Documentation, Deployment/Rollback Runbooks & Full Workspace Verification | Completed |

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
  docker/         # Multi-stage non-root Dockerfiles (api, worker, web) + nginx.conf
  infrastructure/ # Terraform remote state bootstrap, modules & dev/staging/production stacks
  docs/           # Core + AWS v0.2 architecture, security, cost, deployment & troubleshooting docs
  .github/        # CI, Docker/ECR, Security/Trivy/Terraform scan, and OIDC deploy workflows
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
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm test:e2e
```

---

## Known Limitations

- Local Windows verification runs with `QUEUE_DRIVER=mongo` against live MongoDB (`127.0.0.1:27017`); `QUEUE_DRIVER=bullmq` with Redis is compiled and configured in `docker-compose.yml` but requires Docker/Redis to execute live.
- `docker`, `terraform`, and `aws` CLIs are not installed on this local Windows development machine, so container image builds, `terraform fmt`/`validate`, and Trivy scans run in GitHub Actions workflows rather than locally.
- Zero AWS resources have been provisioned automatically; see [docs/COST_MANAGEMENT.md](docs/COST_MANAGEMENT.md) and [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md) before applying Terraform.
