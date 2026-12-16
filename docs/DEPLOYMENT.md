# TaskForge Production Deployment Guide

> **Status Note:** TaskForge has been built and verified locally on Windows with MongoDB, Express, React, Node.js, and Playwright. Cloud deployment has **not** been executed; this document covers production deployment considerations.

## Recommended Production Configuration

1. **Enable Strict Authentication (`AUTH_REQUIRED=true`)**
   - In `NODE_ENV=production`, `AUTH_REQUIRED` defaults to `true` (`AUTH_REQUIRED=false` fails startup) and non-default `JWT_SECRET` (>= 32 chars), `API_KEY_PEPPER` (>= 16 chars), and non-localhost `MONGODB_URI` are enforced. Restrict `CORS_ORIGIN` to the deployed frontend origin(s), and leave `ALLOW_PUBLIC_REGISTRATION=false` and `METRICS_PUBLIC=false` in production.
2. **Distributed Queue (`QUEUE_DRIVER=bullmq`)**
   - Deploy Redis 7 with `appendonly yes --maxmemory-policy noeviction` and `QUEUE_DRIVER=bullmq` across `api` and `worker` instances (`REDIS_URL=rediss://...` or `REDIS_TLS=true` in ElastiCache) for low-latency horizontal worker scaling.
   - Deploy MongoDB as a replica set (`mongodb+srv://...` or `?replicaSet=...`) for high availability and automatic failover.
3. **Process Separation & Scaling**
   - Run `apps/api`, `apps/worker`, and `apps/web` via their multi-stage non-root containers (`docker/api.Dockerfile`, `docker/worker.Dockerfile`, `docker/web.Dockerfile` with `docker/nginx.conf`), leaving `WORKER_ID` dynamically generated per task (`worker-<host>-<pid>`) when omitted in production.
   - Configure readiness/liveness probes against API `GET /health` and `GET /ready`, and worker HTTP `GET /health` when `WORKER_HEALTH_PORT=3002`.
4. **Observability**
   - Scrape `GET /metrics` from Prometheus (`taskforge_jobs_total`, `taskforge_workers_active`, `taskforge_job_duration_ms_avg`, `taskforge_http_requests_total`).
   - Ship Pino JSON logs (`stdout`) to your log aggregator; trace requests end-to-end via `traceparent` / `x-trace-id` / `x-request-id`.
5. **Data Retention**
   - Add TTL indexes or scheduled archival on `JobEvent` and `AuditLog` collections in high-volume environments (e.g., 30–90 days retention).
