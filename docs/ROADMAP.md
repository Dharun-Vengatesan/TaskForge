# TaskForge 12-Week Development Roadmap (MERN + TypeScript)

| Roadmap Phase | Target Scope | Implementation Milestone | Status |
|---|---|---|---|
| **Weeks 1–2: Foundation** | Monorepo, TypeScript config, React app, Express/Node API, Docker Compose, CI pipeline | Milestone 1 | Completed |
| **Weeks 3–4: Job Engine (MERN)** | Mongoose models (`@taskforge/db`), Express Job REST API, Worker queue drivers (`mongo` + `bullmq`), 5 real handlers, React Job Explorer | Milestone 2 | Completed (24/24 tests passing) |
| **Weeks 5–6: Reliability** | Cron/repeatable scheduling, IANA timezone validation, duplicate-delivery guard, timeouts, stale-lease recovery | Milestone 3 | Completed (32/32 tests passing) |
| **Weeks 7–8: Dashboard & SSE** | SSE `/api/v1/events` with replay & heartbeats, Recharts throughput/duration charts, live queue/worker views | Milestone 4 | Completed (35/35 tests passing) |
| **Weeks 9–10: Workflows** | Workflow definitions, DAG cycle validation, sequential & parallel steps, failure propagation & step retries | Milestone 5 | Completed (43/43 tests passing) |
| **Week 11: Security & Observability** | Password hashing, JWT auth, RBAC, API keys, rate limiting, Prometheus `/metrics`, W3C trace correlation | Milestone 6 | Completed (47 unit/int + 1 E2E passing) |
| **Week 12: Release** | Full reliability & Playwright E2E tests, demo seed script, production build & final docs | Milestone 6 | Completed (47 unit/int + 1 E2E passing) |
