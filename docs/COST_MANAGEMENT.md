# TaskForge AWS Cost Management & Student Portfolio Controls

> **Mandatory Cost Warning:** **Do NOT assume any AWS architecture is permanently free or covered by AWS Free Tier.** Eligibility varies by AWS account age, usage limits, and AWS billing rules. Always perform a live estimate in the **AWS Pricing Calculator** and verify **MongoDB Atlas** cluster terms *before* running `terraform apply`.

---

## 1. Environment Separation Strategy

| Environment | Purpose | Default Terraform Cost Posture |
|---|---|---|
| **`local` (Windows / Compose)** | Daily development, tests, Playwright E2E | **$0 cloud spend** (`QUEUE_DRIVER=mongo` locally, or local Docker Compose with `mongo:7` + `redis:7-alpine`). |
| **`dev` (`environments/dev`)** | Low-cost AWS pipeline / cloud validation | `enable_nat_gateway=false`, `enable_alb=false`, `enable_redis=false` (`QUEUE_DRIVER=mongo`), `api_desired_count=0`, `worker_desired_count=0`, `use_fargate_spot=true`, `log_retention_days=7`, `monthly_budget_limit_usd=20`. |
| **`staging` (`environments/staging`)** | Pre-release HTTPS + BullMQ verification | `enable_nat_gateway=true`, `enable_alb=true`, `enable_redis=true` (single-node `cache.t4g.micro`), `desired_count=1`, `log_retention_days=14`, `monthly_budget_limit_usd=50`. Keep scaled down (`0`) or destroyed when idle. |
| **`production` (`environments/production`)** | Controlled portfolio live demo | `enable_nat_gateway=true`, `enable_alb=true` (ACM TLS), `enable_redis=true` (Multi-AZ), `desired_count=2`, autoscaling enabled, `log_retention_days=30`, `monthly_budget_limit_usd=100`, manual approval required in GitHub Environments. |

---

## 2. Continuous-Charge Services (Even With Zero Requests)

Watch these AWS resources closely because they accrue charges purely for **existing** while provisioned:

1. **NAT Gateway (`enable_nat_gateway = true`):** Billed per hour (~24x7 even when `desired_count = 0`) plus per-GB data processed. **Dev keeps this `false`** so Fargate tasks run only when needed on public subnets with strict Security Groups.
2. **Application Load Balancer (`enable_alb = true`):** Billed hourly + LCU usage continuously while provisioned. Enable ALB in `dev` only during live API testing, then set `enable_alb = false` or run `terraform destroy`.
3. **ElastiCache for Redis (`enable_redis = true`):** Billed continuously per cache node-hour. TaskForge supports `QUEUE_DRIVER=mongo`, so initial AWS experiments can omit ElastiCache (`enable_redis = false`) completely and enable Redis only for distributed BullMQ testing.
4. **ECS Fargate Tasks (`api_desired_count`, `worker_desired_count`):** Billed per vCPU-second and GB-second while running. Setting `desired_count = 0` halts Fargate compute charges immediately while preserving CloudFront, ECR, and VPC configuration.
5. **AWS Secrets Manager:** Billed per secret per month + per 10,000 API calls.
6. **CloudWatch Logs & Container Insights:** Billed per GB ingested/stored. `enable_container_insights` defaults to `false` across all environments, and log groups enforce 7/14/30-day retention (never `Never Expire`).

---

## 3. Scaling Down vs. Destroying Infrastructure

### Option A: Pause Compute Charges (Keep Cluster/URLs for Fast Restart)
```powershell
aws ecs update-service --cluster taskforge-dev-cluster --service taskforge-dev-api --desired-count 0
aws ecs update-service --cluster taskforge-dev-cluster --service taskforge-dev-worker --desired-count 0
```

### Option B: Stop All Continuous Dev Charges (`terraform destroy`)
To tear down NAT Gateways, ALBs, ElastiCache, ECS, Secrets, and frontend hosting cleanly when finished experimenting:

```powershell
cd infrastructure/terraform/environments/dev
terraform destroy
```
*(In `dev`, `force_delete = true` on ECR repositories, `force_destroy = true` on the S3 frontend bucket, and `recovery_window_in_days = 0` on Secrets Manager allow clean immediate teardown. Keep the `bootstrap/` S3 state bucket or destroy it last once all environment states are empty.)*

---

## 4. Cost-Control Checklist

- [ ] Set `alarm_email` and confirm AWS Budgets (`monthly_budget_limit_usd`) subscription **before** provisioning ECS/ALB/NAT/ElastiCache.
- [ ] Review exact hourly & monthly estimates in the AWS Pricing Calculator and MongoDB Atlas dashboard before `terraform apply`.
- [ ] Keep `dev` at `desired_count = 0`, `enable_nat_gateway = false`, `enable_alb = false`, and `enable_redis = false` whenever not running a live test.
- [ ] Prefer `FARGATE_SPOT` in `dev` and keep `enable_container_insights = false` unless diagnosing deep kernel/ENI bottlenecks.
- [ ] Bound CloudWatch Logs retention (`7`–`30` days) and MongoDB collection retention (`JobEvent` 30d TTL, `AuditLog` 90d TTL in `packages/db/src/models/system.ts`).
- [ ] Audit open ECR/EBS/EIP resources in the AWS Console Billing Dashboard after every teardown to ensure zero orphaned Elastic IPs or Load Balancers remain.
