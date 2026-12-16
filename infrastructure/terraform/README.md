# TaskForge Terraform Infrastructure Foundation

Modular AWS infrastructure definitions for TaskForge (**Milestone 3**).

> **Important Safety Notice:** Nothing in this directory is automatically applied. Review pricing in the AWS Pricing Calculator, configure AWS Budgets alerts, and obtain explicit approval before running `terraform apply`.

## Structure

- `bootstrap/` — One-time S3 remote state bucket (SSE-S3 encrypted, versioned, public-access blocked, TLS-only policy) + DynamoDB state lock table.
- `modules/` — Reusable building blocks:
  - `network/` — Multi-AZ VPC, public/private subnets, optional single NAT Gateway toggle, ALB/ECS/Redis Security Groups.
  - `ecr/` — Immutable ECR repositories (`api`, `worker`, `web`) with push-time vulnerability scanning and image lifecycle pruning.
  - `secrets/` — AWS Secrets Manager secret containers (`mongodb-uri`, `jwt-secret`, `api-key-pepper`); **values are populated out-of-band so no secret ever enters Git or Terraform state**.
  - `iam/` — ECS task execution role (scoped secret access), least-privilege ECS task roles, and GitHub Actions OIDC deploy role (zero static AWS keys).
  - `redis/` — Optional private ElastiCache Redis 7 replication group (`noeviction` policy, encryption at rest & in transit).
  - `alb/` — HTTPS Application Load Balancer (`idle_timeout = 300s` for SSE streams, `/ready` target health check).
  - `observability/` — Bounded CloudWatch Log Groups + CloudWatch alarms (`5xx`, unhealthy targets, high CPU).
  - `ecs/` — Fargate / Fargate Spot cluster, independent `api` and `worker` services, graceful `stopTimeout = 30s`, and CPU/Memory autoscaling policies.
  - `frontend/` — Private S3 bucket + CloudFront Origin Access Control (OAC) with HTTPS redirect and SPA fallback routing.
- `environments/{dev,staging,production}/` — Isolated environment stacks with default tags (`Project=TaskForge`, `Environment=<env>`, `ManagedBy=Terraform`).

## Remote State Bootstrap & Usage

1. Bootstrap S3 + DynamoDB state backend once (optional if an enterprise state bucket already exists):
   ```powershell
   cd infrastructure/terraform/bootstrap
   Copy-Item terraform.tfvars.example terraform.tfvars
   terraform init
   terraform apply
   ```
2. Initialize an environment using `backend.hcl`:
   ```powershell
   cd ../environments/dev
   Copy-Item backend.hcl.example backend.hcl
   Copy-Item terraform.tfvars.example terraform.tfvars
   terraform init -backend-config=backend.hcl
   terraform plan
   ```
3. Populate Secrets Manager values **before** scaling ECS `desired_count > 0`:
   - `<name_prefix>/mongodb-uri` (MongoDB Atlas `mongodb+srv://...` connection string)
   - `<name_prefix>/jwt-secret` (>= 32 character random secret)
   - `<name_prefix>/api-key-pepper` (>= 16 character random secret)
4. Offline CI / syntax validation (no AWS credentials needed):
   ```bash
   terraform fmt -check -recursive infrastructure/terraform
   terraform init -backend=false
   terraform validate
   ```
