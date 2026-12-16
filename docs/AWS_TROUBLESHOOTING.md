# TaskForge AWS Troubleshooting Playbook

Guide for diagnosing failed jobs, worker crashes, readiness failures, SSE disconnections, and Redis/MongoDB issues across TaskForge on AWS.

---

## 1. Investigating Failed Jobs (`FAILED` / `RETRYING`)

1. **Inspect Job & Attempt History:**
   - Query `GET /api/v1/jobs/<jobId>` (or open **Jobs -> Detail** in the Web/Mobile UI) to inspect `attemptCount`, `maxAttempts`, per-attempt durations/errors (`JobAttemptModel`), and chronological events (`JobEventModel`).
2. **Trace End-to-End Across API and Worker Logs:**
   - Copy `job.correlationId` (matches W3C `traceparent` / `x-trace-id`).
   - Run a CloudWatch Logs Insights query across `/ecs/<prefix>/api` and `/ecs/<prefix>/worker`:
     ```text
     fields @timestamp, service, level, msg, jobId, workerId, durationMs, err.message
     | filter correlationId = "<paste-correlation-id>"
     | sort @timestamp asc
     ```
3. **Error-Level Spike Filter:**
   ```text
   fields @timestamp, service, workerId, jobId, msg, err.message
   | filter level >= 50
   | sort @timestamp desc
   | limit 50
   ```
4. **Retry Eligible Jobs Safely:**
   - Once the downstream root cause is resolved, trigger `POST /api/v1/jobs/<jobId>/retry` (requires `ADMIN` or `DEVELOPER`). In `bullmq` mode, `buildBullMqJobId` assigns a new dispatch generation (`:d<attemptCount>`) so retries enqueue cleanly without Redis ID collisions.

---

## 2. Diagnosing Worker Crashes & Stale Leases

1. **Check Active Workers & Capacity:**
   - Call `GET /api/v1/workers` or scrape `/metrics` (`taskforge_workers_active`, `taskforge_workers_capacity_slots`).
   - Verify ECS task status (`aws ecs describe-services --cluster <cluster> --services <worker-service>`). Look at Stopped Tasks -> `stoppedReason` (e.g., `Essential container in task exited`, `OutOfMemoryError`).
2. **Verify Stale-Lease Recovery:**
   - When a worker crashes (`SIGKILL` / OOM), in-flight jobs remain `RUNNING` until their `60_000ms` `lockedUntil` expires.
   - Surviving workers automatically run `recoverStaleJobsOnce` (in both `mongo` and `bullmq` modes) every `WORKER_POLL_INTERVAL_MS` to move expired jobs back to `RETRYING` (or `FAILED` if `maxAttempts` was reached).
   - Valid long jobs up to `300_000ms` renew their lease every `20_000ms` (`startLeaseRenewal` in `apps/worker/src/worker.ts`). If jobs prematurely recover at 60s, check Worker CloudWatch logs for `"Failed to renew worker job lease"`.
3. **Outbox Orphan Check (`QUEUE_DRIVER=bullmq`):**
   - If the API process exited between saving MongoDB (`outboxStatus="PENDING"`) and pushing to Redis, workers pick it up via `publishPendingOutboxJobsOnce` after the `2s` grace threshold. Check logs for `"Outbox relay failed to dispatch job to Redis"` if Redis connectivity is degraded.

---

## 3. API Startup Failure & `503` Readiness (`GET /ready`)

1. **Task Fails Immediately at Boot in `NODE_ENV=production`:**
   - Look in CloudWatch `/ecs/<prefix>/api` for `Invalid production API configuration`:
     - Confirm `AUTH_REQUIRED=true`, non-default `JWT_SECRET` (`>= 32` chars), non-default `API_KEY_PEPPER` (`>= 16` chars), non-localhost `MONGODB_URI`, and `CORS_ORIGIN` is not `*`.
     - Verify Secrets Manager ARNs match the Secrets Manager secret versions populated out-of-band.
2. **ALB Marks Targets Unhealthy (`GET /ready` returning `503`):**
   - `GET /ready` returns JSON checks `{ mongodb: "up" | "down", redis: "up" | "down" | "disabled" }`:
     - `mongodb: "down"` -> Verify Atlas cluster status, VPC egress / NAT Gateway or Atlas IP allowlist, and TLS URI credentials.
     - `redis: "down"` -> Verify `QUEUE_DRIVER=bullmq`, `REDIS_TLS=true` (`modules/ecs/main.tf`), ElastiCache health, and `redis-sg` ingress on port `6379` from `ecs-sg`.

---

## 4. SSE Live Monitoring & Auth Issues

1. **SSE Stream Disconnects Repeatedly:**
   - Verify ALB `idle_timeout` is `300` seconds (TaskForge SSE heartbeats fire every `15s`).
   - Confirm `useEventStream` in `apps/web/src/hooks/useEventStream.ts` sends `Authorization: Bearer <jwt>` and `Last-Event-ID`. If `401` occurs when `AUTH_REQUIRED=true`, sign in via **Settings** so `taskforge-auth-changed` triggers immediate SSE reconnection.
2. **ECS Draining Delay During Deployments:**
   - Verify `closeStreams()` closes active SSE sockets on `SIGTERM` before `stopTimeout = 30s` expires.
