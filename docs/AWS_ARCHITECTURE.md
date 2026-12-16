# TaskForge AWS Cloud Architecture (`v0.2`)

> **Deployment Status:** Infrastructure-as-Code (`infrastructure/terraform/`) and CI/CD pipelines (`.github/workflows/`) are implemented and tested locally at the codebase level. **No live AWS resources have been provisioned yet.**

---

## 1. High-Level Topology

```mermaid
flowchart TB
  UserWeb["Browser User (React SPA)"] -->|HTTPS| CF["Amazon CloudFront (HTTPS Redirect + OAC)"]
  UserMob["Mobile Engineer (Expo Mobile App)"] -->|HTTPS + JWT Bearer| ALB
  CF -->|SigV4 OAC| S3["Private S3 Bucket (apps/web dist)"]
  UserWeb -->|HTTPS REST + SSE + Bearer JWT| ALB["Application Load Balancer (ACM TLS 1.3)"]

  subgraph VPC["Amazon VPC (10.2x.0.0/16)"]
    ALB -->|HTTP :3001 (/ready check)| API["ECS Fargate: taskforge-api (Private Subnets)"]
    WRK["ECS Fargate: taskforge-worker (Private Subnets, :3002 /health)"]
    API -->|TLS :6379| REDIS["ElastiCache Redis 7 (Private Subnets, noeviction)"]
    WRK -->|TLS :6379| REDIS
  end

  API -->|TLS :27017| ATLAS["MongoDB Atlas on AWS (External Managed Replica Set)"]
  WRK -->|TLS :27017| ATLAS
  API -->|stdout JSON Logs| CW["Amazon CloudWatch Logs, Alarms & AWS Budgets"]
  WRK -->|stdout JSON Logs| CW
  ECS_EXEC["ECS Task Execution Role"] -->|GetSecretValue| SM["AWS Secrets Manager"]
  GHA["GitHub Actions (OIDC Role)"] -->|Push SHA Images| ECR["Amazon ECR (Immutable Repos)"]
  GHA -->|Sync + Invalidate| S3
```

---

## 2. Independently Deployable Services

1. **Web Dashboard (`apps/web`):**
   - Compiled to static Vite chunks (`charts-vendor` max `343.88 kB` gzip `88.94 kB`), stored in a private S3 bucket (`Block Public Access = true`), and served globally via CloudFront with HTTPS enforcement and SPA routing fallback (`403`/`404` -> `/index.html`).
2. **Express API (`apps/api`):**
   - Multi-stage non-root Node 22 Alpine container (`docker/api.Dockerfile`), stateless across horizontal ECS tasks behind an HTTPS ALB (`idle_timeout = 300s` for SSE keep-alives, `/ready` health checks, `trust proxy = 1`).
3. **Background Worker (`apps/worker`):**
   - Multi-stage non-root Node 22 Alpine container (`docker/worker.Dockerfile`) with zero public ingress, independent CPU/memory autoscaling, HTTP `/health` probe on `WORKER_HEALTH_PORT=3002`, and `stopTimeout = 30s` graceful drain.
4. **Mobile Companion (`apps/mobile`):**
   - Connects directly via HTTPS (`EXPO_PUBLIC_API_URL`) to the public API ALB endpoint using JWT login (`POST /api/v1/auth/login`).

---

## 3. Reliability, Delivery Model & Scaling

### At-Least-Once Delivery Model (Not Exactly-Once)
TaskForge intentionally guarantees **at-least-once delivery with idempotency**, never falsely claiming "exactly-once" execution:
- Worker crashes or network partitions during external side effects can cause a job claim to recover after its `60s` lease expires.
- TaskForge prevents corruption through:
  1. Unique sparse `idempotencyKey` index on `JobModel` (`E11000` API deduplication).
  2. Deterministic schedule keys (`schedule:<scheduleId>:<nextRunAtMs>`) and DAG step keys (`wf:<executionId>:<stepKey>`).
  3. Unique `(jobId, attemptNumber)` compound index on `JobAttemptModel` blocking duplicate delivery of the same attempt.
  4. Outbox status (`PENDING` -> `PUBLISHED`) + `publishPendingOutboxJobsOnce` relay recovering crashed dual-writes in `QUEUE_DRIVER=bullmq` mode.
  5. 20-second in-flight lease renewals protecting valid jobs up to `timeoutMs=300_000ms` without extending crash recovery delays.

### Scaling Considerations (`modules/ecs/main.tf`)
- **API & Worker CPU/Memory Auto Scaling:** Target-tracking policies (`ECSServiceAverageCPUUtilization = 70%`, `ECSServiceAverageMemoryUtilization = 75%`) configured independently for API (`min 2..max 6` prod) and Worker (`min 2..max 8` prod).
- **MongoDB Atlas Connections:** Pooled via `maxPoolSize = 10` per process (`packages/db/src/connection.ts`). Total peak Atlas connections ≈ `(api_tasks + worker_tasks) × 10`.
- **Redis (`BullMQ`):** Configured with `maxmemory-policy = "noeviction"` (`modules/redis/main.tf`) and TLS (`rediss://` / `REDIS_TLS=true`) so queued job keys are never dropped under memory pressure.

---

## 4. Network & Secrets Security Boundaries

- **Private Subnets (`staging`/`production`):** API, Worker, and ElastiCache Redis reside in private VPC subnets (`enable_nat_gateway = true`). Dev supports `enable_nat_gateway = false` with strict SGs for low-cost evaluation.
- **No Public Data Ports:** Security group `redis-sg` permits TCP `6379` **only** from `ecs-sg`. MongoDB Atlas uses `mongodb+srv://` TLS and network allowlisting/VPC peering.
- **Zero Static Secrets:** GitHub Actions uses short-lived OIDC tokens; ECS containers receive `MONGODB_URI`, `JWT_SECRET`, and `API_KEY_PEPPER` directly from AWS Secrets Manager (`modules/secrets/main.tf`).
