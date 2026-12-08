# TaskForge Architecture (MERN + TypeScript)

## System Overview

```mermaid
flowchart LR
    Web["Web Dashboard (React + Vite + TanStack Query)"] -->|REST / SSE| API["API Service (Express + TypeScript + Zod)"]
    Client["External Clients / SDK"] -->|REST + API Key| API
    API -->|Authoritative State + Atomic Queue| Mongo[("MongoDB (Mongoose)")]
    API -->|Enqueue when QUEUE_DRIVER=bullmq| Redis[("Redis (BullMQ)")]
    Mongo -->|Atomic Claiming when QUEUE_DRIVER=mongo| Worker["Independent Worker Process(es)"]
    Redis -->|Consume Jobs when QUEUE_DRIVER=bullmq| Worker
    Worker -->|Record Attempts, Events & Heartbeats| Mongo
```

## Technology Stack (MERN + TypeScript)

- **MongoDB (`@taskforge/db`)**: Mongoose schemas and models (`User`, `ApiKey`, `Job`, `JobAttempt`, `Workflow`, `WorkflowStep`, `WorkflowExecution`, `Worker`, `JobEvent`, `AuditLog`).
- **Express (`@taskforge/api`)**: REST API with TypeScript, Zod validation, `pino-http` structured logging, `x-request-id` correlation, and Supertest HTTP integration tests.
- **React (`@taskforge/web`)**: Vite + TypeScript + Tailwind CSS + TanStack Query dashboard with dark/light themes, real job submission, filtering, timeline inspection, queue summaries, and worker heartbeats.
- **Node.js (`@taskforge/worker`)**: Independent worker process executing registered handlers (`email.send`, `report.generate`, `data.process`, `image.process`, `notification.schedule`) with concurrency limits, timeouts, retries, and graceful shutdown.

## Pluggable Queue Driver Decision (`mongo` vs `bullmq`)

TaskForge supports two real queue drivers selected via `QUEUE_DRIVER`:

1. **`QUEUE_DRIVER=mongo` (Local Windows Dev Default):**
   - Uses atomic single-document MongoDB `findOneAndUpdate` (`status: QUEUED|RETRYING -> RUNNING`, `nextRunAt <= now`, `lockedBy`, `lockedUntil`) so job persistence and queue claiming share one ACID document boundary — ideal on standalone MongoDB without requiring Redis or a MongoDB replica set.
2. **`QUEUE_DRIVER=bullmq` (Docker / Distributed Production):**
   - Uses BullMQ + Redis for low-latency multi-worker distribution, priority queues, delayed execution, and exponential backoff while still recording authoritative attempts and state in MongoDB.

## Documented Job State Machine

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> RUNNING
    QUEUED --> CANCELLED
    RUNNING --> COMPLETED
    RUNNING --> RETRYING
    RUNNING --> FAILED
    RUNNING --> CANCELLED
    RETRYING --> RUNNING
    RETRYING --> FAILED
    RETRYING --> CANCELLED
    FAILED --> QUEUED : Manual Retry
```

## Entity Relationship Overview (`@taskforge/db`)

```mermaid
erDiagram
    User ||--o{ ApiKey : owns
    User ||--o{ Workflow : creates
    Workflow ||--o{ WorkflowStep : defines
    Workflow ||--o{ WorkflowExecution : runs
    Job ||--o{ JobAttempt : records
    Job ||--o{ JobEvent : emits
    WorkflowExecution ||--o{ Job : schedules
    Worker ||--o{ JobAttempt : executes
```

## Timezone & Scheduling Behaviour

- **UTC Storage:** All timestamps (`scheduledFor`, `nextRunAt`, `startedAt`, `completedAt`, `lastRunAt`) are stored as UTC `Date` values in MongoDB and serialized as ISO-8601 UTC strings in REST responses.
- **Timezone-Aware Cron Evaluation:** Repeatable schedules validate an explicit IANA timezone (e.g. `UTC`, `Asia/Kolkata`, `America/New_York`) via `Intl.DateTimeFormat`. `computeNextCronDate` evaluates the 5-field cron expression in the schedule's target timezone (DST-aware via `Intl`) and converts the resulting instant to UTC `nextRunAt`.
- **Idempotent Triggering:** When a repeatable schedule triggers at `nextRunAt`, the worker spawns the `Job` with deterministic `idempotencyKey = schedule:<scheduleId>:<nextRunAtMs>`, preventing duplicate job creation across concurrent workers.

## Real-Time SSE Architecture

- **Persisted Event Log (`JobEventModel`):** Both `@taskforge/api` and independent `@taskforge/worker` processes persist lifecycle events (`JOB_QUEUED`, `JOB_STARTED`, `JOB_COMPLETED`, `JOB_RETRY_SCHEDULED`, `JOB_FAILED`, `JOB_CANCELLED`, `JOB_LEASE_RECOVERED`, `SCHEDULE_TRIGGERED`) to MongoDB with monotonic ObjectId ordering.
- **Replay & Cross-Process Streaming:** `GET /api/v1/events` accepts `Last-Event-ID` (or `?lastEventId=`) to replay missed persisted events before tailing new events and emitting periodic heartbeats (`event: heartbeat`). Because polling by indexed `_id > lastSeenId` does not require a MongoDB replica set, live streaming works across independent API and worker processes on standalone MongoDB as well.

## Workflow DAG Orchestration

- **Decoupled Execution:** Workers execute individual jobs via `HandlerRegistry` without workflow-specific coupling. A separate `tickWorkflowExecutionsOnce` reconciler syncs completed/failed step jobs into `WorkflowExecution.stepStatuses`, propagates upstream failures (`SKIPPED`), and atomically enqueues newly unblocked sequential or parallel DAG steps with deterministic `idempotencyKey`s.

## Security & Observability

- **Authentication & RBAC:** `scrypt` password hashing, HS256 JWT (`Authorization: Bearer`), and HMAC-SHA256 API keys (`x-api-key`) with `ADMIN`, `DEVELOPER`, and `VIEWER` roles plus fixed-window rate limiting and `AuditLog` tracking.
- **Tracing & Metrics:** W3C `traceparent` / `x-trace-id` / `x-request-id` correlation propagated from Express HTTP requests through `Job.correlationId` and Worker Pino logs, paired with Prometheus exposition at `GET /metrics`.

## Known Limitations & Trade-Offs (Current Stage)

- **Redis / BullMQ Live Run:** BullMQ producer and worker consumers are implemented and compiled, while local verification runs with `QUEUE_DRIVER=mongo` because Redis and Docker are not installed on the current Windows host (`docker-compose.yml` configures both `mongo` and `redis` with `QUEUE_DRIVER=bullmq`).
- **Cloud Deployment:** Not deployed to a cloud provider; production steps are documented in [DEPLOYMENT.md](DEPLOYMENT.md).
