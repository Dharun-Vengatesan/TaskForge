# TaskForge Security Architecture & Pre-Deployment Checklist

> **Scope:** Security controls enforced across the TaskForge codebase, container images, Terraform infrastructure (`infrastructure/terraform/`), and GitHub Actions CI/CD workflows (`.github/workflows/`). No AWS resources are provisioned automatically.

---

## 1. Security Controls Implemented

| Control Area | Implementation Details |
|---|---|
| **HTTPS-Only Public Endpoints** | CloudFront enforces `redirect-to-https` (`modules/frontend/main.tf`). Staging and production ALBs terminate TLS 1.2/1.3 with ACM (`ELBSecurityPolicy-TLS13-1-2-2021-06`), redirect port `80` -> `443`, and `production/variables.tf` validates that `acm_certificate_arn` starts with `arn:aws:acm:`. Express emits `Strict-Transport-Security` when `req.secure` is true (`apps/api/src/app.ts`). |
| **Restricted CORS** | `CORS_ORIGIN` (`packages/config/src/env.ts`) parses exact origins or comma-separated allowlists and fails API startup in `NODE_ENV=production` if set to `*`. Terraform automatically populates `CORS_ORIGIN` from the environment's CloudFront distribution URL. |
| **Authentication & Production Fail-Fast** | In `NODE_ENV=production`, `loadApiConfig` fails startup unless `AUTH_REQUIRED=true`, `JWT_SECRET` is a non-default secret (>= 32 chars), `API_KEY_PEPPER` is a non-default secret (>= 16 chars), and `MONGODB_URI` is non-localhost. UI dev demo credential pre-fills are gated behind `import.meta.env.DEV` (Web) and `__DEV__` (Expo). |
| **RBAC & Endpoint Hardening** | `ADMIN`, `DEVELOPER`, and `VIEWER` roles enforced across `/api/v1/*`: `VIEWER` is read-only on `GET /api/v1/jobs`, `/events`, `/analytics`, `/queues`, `/workers`; `ADMIN`/`DEVELOPER` can mutate jobs/schedules/workflows; `ADMIN` owns `/api/v1/audit-logs`. `ALLOW_PUBLIC_REGISTRATION` and `METRICS_PUBLIC` default to `false` in production. |
| **API Key & Password Cryptography** | Passwords hashed with per-user salted `scrypt`; API keys stored as HMAC-SHA256 hashes (`API_KEY_PEPPER`), revocable cleanly, with plaintext returned once at creation. |
| **Rate Limiting & Proxy Trust** | `app.set("trust proxy", 1)` ensures real client IP attribution behind CloudFront/ALB. `createRateLimitMiddleware` bounds memory with TTL sweeps and `MAX_BUCKETS = 10_000`. Note: for multi-task production scale-out, pair with AWS WAF rate rules on CloudFront/ALB or move buckets to Redis. |
| **Private Database & Redis Connectivity** | ElastiCache Redis runs inside private VPC subnets (`modules/redis/main.tf`) with TLS encryption in transit (`rediss://` / `REDIS_TLS=true`), encryption at rest, and Security Group ingress restricted strictly to `ecs_sg` on port `6379`. Zero `0.0.0.0/0` DB or Redis ports are exposed. MongoDB Atlas requires `mongodb+srv://` TLS (and IP allowlisting / VPC peering in production). |
| **Secrets Manager & Log Redaction** | Secret containers (`mongodb-uri`, `jwt-secret`, `api-key-pepper`) are managed in AWS Secrets Manager (`modules/secrets/main.tf`) and injected directly into ECS tasks. Secret values are populated out-of-band so zero credentials ever touch Git or Terraform state. Pino redacts `authorization`, `x-api-key`, `password`, `token`, `secret`, `MONGODB_URI`, `REDIS_URL`, and `REDIS_PASSWORD`. |
| **Container Hardening** | Multi-stage Dockerfiles (`docker/api.Dockerfile`, `docker/worker.Dockerfile`, `docker/web.Dockerfile`) build with `--frozen-lockfile`, prune dev dependencies in runtime stages, exclude `.env*` via `.dockerignore`, and run as non-root (`USER node` / `nginx` UID `101`). |
| **IAM Least Privilege & GitHub OIDC** | Zero long-lived AWS access keys in GitHub. `.github/workflows/*.yml` exchange short-lived GitHub OIDC tokens (`id-token: write`) against an IAM role scoped to `Dharun-Vengatesan/TaskForge` (`modules/iam/main.tf`) with `PassRole` restricted strictly to TaskForge ECS roles. |
| **Production Approval Gate** | `deploy-production.yml` targets the GitHub `production` Environment so manual reviewer approval is required before OIDC credential exchange, ECS updates, or S3 uploads begin. |

---

## 2. Pre-Deployment Security Checklist

Complete every item before activating a non-local environment:

- [ ] **GitHub Environment Protection:** Configure Required Reviewers on the `production` GitHub Environment (`Settings -> Environments -> production`) and restrict `github_oidc_subjects` in Terraform accordingly.
- [ ] **Secrets Populated Out-of-Band:** Populate `<name_prefix>/mongodb-uri`, `<name_prefix>/jwt-secret` (>= 32 random chars), and `<name_prefix>/api-key-pepper` (>= 16 random chars) in AWS Secrets Manager before scaling ECS tasks above `0`.
- [ ] **Atlas Network Restriction:** Lock down MongoDB Atlas Network Access (NAT Gateway Elastic IP or VPC Peering CIDR) instead of `0.0.0.0/0`.
- [ ] **TLS Certificate Ready:** Attach a valid ACM certificate ARN to the ALB in `staging` and `production` (`allow_http_fallback = false`).
- [ ] **Admin Bootstrap Verified:** Register the initial `ADMIN` account or rotate any seeded demo passwords immediately; confirm `ALLOW_PUBLIC_REGISTRATION=false` and `METRICS_PUBLIC=false` in ECS task environment variables.
- [ ] **Security Scans Green:** Verify `.github/workflows/security-scan.yml` passes secret scanning (Trivy FS), `terraform fmt`/`validate`, Trivy IaC config checks, and container image scans on `main`.
- [ ] **Stack Traces Hidden:** Confirmed API error handler (`apps/api/src/app.ts`) returns generic `"INTERNAL_SERVER_ERROR"` without internal stack traces to HTTP clients on `5xx`.
