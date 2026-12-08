# TaskForge REST & SSE API Reference

Base URL: `http://localhost:3001`

All error responses follow the consistent envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "requestId": "uuid",
    "details": []
  }
}
```

## Health, Readiness & Metrics

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Service liveness check (`200 ok`) |
| `GET` | `/ready` | MongoDB & queue driver readiness probe (`200` or `503`) |
| `GET` | `/metrics` | Prometheus text exposition (`taskforge_jobs_total`, `taskforge_workers_active`, etc.) |
| `GET` | `/api/v1/info` | Stack metadata, active `queueDriver`, supported job types & queues |

## Authentication, API Keys & Audit Logs

| Method | Path | Auth / Role | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | Register user (`ADMIN`, `DEVELOPER`, `VIEWER`) |
| `POST` | `/api/v1/auth/login` | Public | Authenticate and receive HS256 JWT |
| `GET` | `/api/v1/auth/me` | JWT or `x-api-key` | Return authenticated identity & auth type |
| `POST` | `/api/v1/api-keys` | `ADMIN` or `DEVELOPER` | Create `x-api-key` (returns plaintext once) |
| `GET` | `/api/v1/api-keys` | Authenticated | List user's API key prefixes & usage timestamps |
| `DELETE` | `/api/v1/api-keys/:id` | Authenticated | Revoke an API key |
| `GET` | `/api/v1/audit-logs` | `ADMIN` | List sensitive administrative audit records |

## Jobs & Schedules

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/jobs` | Create immediate, delayed (`delayMs`), or scheduled (`scheduledFor`) job with optional `idempotencyKey` |
| `GET` | `/api/v1/jobs` | List jobs with `status`, `type`, `queue`, `search`, `page`, `limit` |
| `GET` | `/api/v1/jobs/:id` | Fetch job details, attempts (`JobAttempt`), and event timeline (`JobEvent`) |
| `POST` | `/api/v1/jobs/:id/retry` | Manually re-queue an eligible `FAILED` job |
| `POST` | `/api/v1/jobs/:id/cancel` | Cancel an eligible `QUEUED`, `RETRYING`, or `RUNNING` job |
| `POST` | `/api/v1/schedules` | Create repeatable cron or interval schedule with IANA `timezone` |
| `GET` | `/api/v1/schedules` | List repeatable schedules |
| `POST` | `/api/v1/schedules/:id/pause` | Pause an active schedule |
| `POST` | `/api/v1/schedules/:id/resume` | Resume a paused schedule |
| `DELETE` | `/api/v1/schedules/:id` | Delete a schedule |

## Queues, Workers, Events (SSE) & Analytics

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/queues` | Queue depth counts grouped by status |
| `GET` | `/api/v1/workers` | Registered workers, processed/failed counts, and heartbeats |
| `GET` | `/api/v1/metrics/summary` | Live aggregated overview metrics |
| `GET` | `/api/v1/analytics?hours=24` | Hourly job timeline, queue throughput, and worker activity |
| `GET` | `/api/v1/events` | SSE real-time event stream (`Last-Event-ID` replay + heartbeats) |
| `GET` | `/api/v1/events/history` | Paginated execution event history |

## Workflows (DAG)

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/workflows` | Create DAG workflow (rejects cycles & invalid dependencies) |
| `GET` | `/api/v1/workflows` | List workflows and topological order |
| `GET` | `/api/v1/workflows/:id` | Fetch workflow definition and recent executions |
| `POST` | `/api/v1/workflows/:id/execute` | Start workflow execution and enqueue root steps |
| `GET` | `/api/v1/workflows/executions/:executionId` | Fetch execution progress, step statuses, and linked jobs |
| `POST` | `/api/v1/workflows/executions/:executionId/steps/:stepKey/retry` | Retry an eligible `FAILED` step and reset downstream `SKIPPED` steps |
