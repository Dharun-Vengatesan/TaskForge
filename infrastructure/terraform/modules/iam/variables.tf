variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "aws_region" {
  description = "AWS region for scoped deploy permissions"
  type        = string
}

variable "secret_arns" {
  description = "Secrets Manager ARNs readable by the ECS execution role"
  type        = list(string)
}

variable "ecr_repository_arns" {
  description = "TaskForge ECR repository ARNs"
  type        = list(string)
}

variable "frontend_bucket_arn" {
  description = "Frontend S3 bucket ARN"
  type        = string
}

variable "cloudfront_distribution_arn" {
  description = "CloudFront distribution ARN"
  type        = string
}

variable "create_github_oidc_provider" {
  description = "Create the GitHub OIDC IAM provider (set true in only one Terraform environment per AWS account)"
  type        = bool
  default     = false
}

variable "github_oidc_subjects" {
  description = "Allowed GitHub OIDC sub claims (e.g. repo:owner/repo:environment:staging)"
  type        = list(string)
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
