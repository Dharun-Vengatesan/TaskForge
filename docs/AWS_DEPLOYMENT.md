# TaskForge AWS Deployment & Rollback Runbook

> **Pre-Deployment Gate:** Do **not** deploy to AWS until you have completed a live pricing review in the **AWS Pricing Calculator** + **MongoDB Atlas**, reviewed [COST_MANAGEMENT.md](COST_MANAGEMENT.md) & [SECURITY.md](SECURITY.md), and confirmed explicit approval for cloud charges.

---

## 1. Prerequisites

1. **Tools (CI or Operator Workstation):** AWS CLI v2, Terraform `>= 1.8.0`, Node.js `>= 20`, `pnpm@10.34.9`, Docker.
2. **External Dependencies:**
   - **MongoDB Atlas Cluster** hosted in the target AWS region (e.g., `us-east-1`), replica set enabled, database user created, TLS `mongodb+srv://...` connection URI copied.
   - **ACM TLS Certificate** issued in the target AWS region (required for `production`, recommended for `staging`).

---

## 2. Step-by-Step Initial AWS Setup (Manual Operator Gate)

### Step 1: Bootstrap Terraform Remote State (`bootstrap/`)
```powershell
cd infrastructure/terraform/bootstrap
Copy-Item terraform.tfvars.example terraform.tfvars
# Edit state_bucket_name to a globally unique name
terraform init
terraform apply
terraform output
```

### Step 2: Provision an Environment (`dev`, `staging`, or `production`)
```powershell
cd ../environments/staging
Copy-Item backend.hcl.example backend.hcl
Copy-Item terraform.tfvars.example terraform.tfvars
# Populate bucket/key in backend.hcl, frontend_bucket_name, acm_certificate_arn, and alarm_email
terraform init -backend-config=backend.hcl
terraform plan
terraform apply
```

> **Note:** Leave `api_desired_count = 0` and `worker_desired_count = 0` on the very first apply (or temporarily until Step 3 & Step 4 complete) so tasks do not fail pulling missing secrets or initial ECR images.

### Step 3: Populate AWS Secrets Manager Out-of-Band
Use the Secret ARNs printed by `terraform output secret_arns`:

```powershell
aws secretsmanager put-secret-value `
  --secret-id taskforge-staging/mongodb-uri `
  --secret-string "mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/taskforge?retryWrites=true&w=majority"

aws secretsmanager put-secret-value `
  --secret-id taskforge-staging/jwt-secret `
  --secret-string "<generate-32-plus-random-chars>"

aws secretsmanager put-secret-value `
  --secret-id taskforge-staging/api-key-pepper `
  --secret-string "<generate-16-plus-random-chars>"
```

### Step 4: Configure GitHub Environments & Variables
In GitHub (`Settings -> Environments`), create `dev`, `staging`, and `production`:
- On **`production`**: enable **Required reviewers** (manual approval gate before any production deploy job executes).
- Add **Environment Variables** (`vars.*`, **no static AWS access keys**):
  - `AWS_DEPLOY_ROLE_ARN` — Output `github_deploy_role_arn` from Terraform
  - `AWS_REGION` — e.g. `us-east-1`
  - `FRONTEND_S3_BUCKET` — Output `frontend_bucket_name`
  - `CLOUDFRONT_DISTRIBUTION_ID` — Output `cloudfront_distribution_id`
  - `VITE_API_BASE_URL` — Public HTTPS API base URL (e.g. `https://api-staging.example.com`)
  - `API_PUBLIC_URL` — Same public HTTPS API base URL for `/health` and `/ready` smoke checks
  - `FRONTEND_PUBLIC_URL` — Output `frontend_origin_url` (`https://dxxxxx.cloudfront.net`)

---

## 3. Automated Deployment Execution

1. **Docker Build & Security Gates:**
   - Every push/PR runs [ci.yml](../.github/workflows/ci.yml) and [security-scan.yml](../.github/workflows/security-scan.yml).
   - [docker-build.yml](../.github/workflows/docker-build.yml) builds `api`, `worker`, and `web` images cleanly and pushes immutable `<git-sha>` and `<semver>` tags to ECR via OIDC when configured.
2. **Independent or Full Environment Rollout:**
   - Run [deploy-dev.yml](../.github/workflows/deploy-dev.yml), [deploy-staging.yml](../.github/workflows/deploy-staging.yml), or [deploy-production.yml](../.github/workflows/deploy-production.yml) via **Actions -> Run workflow** (or release tags `v*-rc.*` / `vX.Y.Z`).
   - Toggle `deploy_api`, `deploy_worker`, or `deploy_web` individually to release a single tier independently.
   - Each run waits for ECS service stability (`aws ecs wait services-stable`), CloudFront invalidation completion, and `GET /health` + `GET /ready` `200 OK` verification.
3. **Connect Mobile App (`@taskforge/mobile`):**
   - Set `EXPO_PUBLIC_API_URL=https://api.<your-domain>` when building EAS/Expo bundles, or update the API Base URL inside the app's **Settings** tab.

---

## 4. Rollback Procedures

1. **Application Rollback (Fastest — Re-deploy Verified Immutable SHA):**
   - Run `deploy-<env>.yml` via `workflow_dispatch` and pass the previous known-good `image_tag` (immutable commit SHA already stored in ECR).
2. **Immediate ECS Task Revision Rollback (AWS CLI):**
   ```powershell
   aws ecs update-service `
     --cluster taskforge-production-cluster `
     --service taskforge-production-api `
     --task-definition taskforge-production-api:<PREVIOUS_REVISION> `
     --force-new-deployment
   aws ecs wait services-stable --cluster taskforge-production-cluster --services taskforge-production-api
   ```
   *(ECS deployment circuit breaker is also enabled in Terraform and rolls back automatically if a bad revision fails `/health` or `/ready`.)*
3. **Frontend Rollback (S3 Versioned Assets + CloudFront):**
   - Re-run `deploy-<env>.yml` with `deploy_api=false`, `deploy_worker=false`, `deploy_web=true` from the previous git commit, which re-syncs the old hashed `/assets/*` + `index.html` and invalidates CloudFront.
4. **Infrastructure Teardown (`dev` cost reset):**
   - See [COST_MANAGEMENT.md](COST_MANAGEMENT.md) for scaling `desired_count = 0` or running `terraform destroy`.
