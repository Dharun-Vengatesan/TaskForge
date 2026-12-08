# TaskForge Production Deployment Guide

> **Status Note:** TaskForge has been built and verified locally on Windows with MongoDB, Express, React, Node.js, and Playwright. Cloud deployment has **not** been executed; this document covers production deployment considerations.

## Recommended Production Configuration

1. **Enable Strict Authentication (`AUTH_REQUIRED=true`)**
   - Set `AUTH_REQUIRED=true`, generate cryptographically random `JWT_SECRET` (32+ bytes) and `API_KEY_PEPPER`, and restrict `CORS_ORIGIN` to the deployed frontend origin.
2. **Distributed Queue (`QUEUE_DRIVER=bullmq`)**
   - Deploy Redis 7 with `appendonly yes` and `QUEUE_DRIVER=bullmq` across `api` and `worker` instances for low-latency horizontal worker scaling.
   - Deploy MongoDB as a replica set (`mongodb://...?replicaSet=...`) for high availability and automatic failover.
3. **Process Separation & Scaling**
   - Run `apps/api` and `apps/worker` as independent containers/processes (`docker/api.Dockerfile`, `docker/worker.Dockerfile`) with distinct `WORKER_ID` values.
   - Configure readiness/liveness probes against `GET /health` and `GET /ready`.
4. **Observability**
   - Scrape `GET /metrics` from Prometheus (`taskforge_jobs_total`, `taskforge_workers_active`, `taskforge_job_duration_ms_avg`, `taskforge_http_requests_total`).
   - Ship Pino JSON logs (`stdout`) to your log aggregator; trace requests end-to-end via `traceparent` / `x-trace-id` / `x-request-id`.
5. **Data Retention**
   - Add TTL indexes or scheduled archival on `JobEvent` and `AuditLog` collections in high-volume environments (e.g., 30–90 days retention).
