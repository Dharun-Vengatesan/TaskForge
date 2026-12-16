variable "aws_region" {
  description = "AWS region for TaskForge dev environment"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Deployment environment name"
  type        = string
  default     = "dev"
}

variable "project_name" {
  description = "Base project name"
  type        = string
  default     = "taskforge"
}

variable "vpc_cidr" {
  description = "VPC CIDR block"
  type        = string
  default     = "10.20.0.0/16"
}

variable "enable_nat_gateway" {
  description = "Provision NAT Gateway (disabled in low-cost dev to avoid hourly charges)"
  type        = bool
  default     = false
}

variable "enable_alb" {
  description = "Provision Application Load Balancer (set true temporarily when testing live dev traffic)"
  type        = bool
  default     = false
}

variable "allow_http_fallback" {
  description = "Allow HTTP :80 listener when ACM certificate is unset in dev"
  type        = bool
  default     = true
}

variable "acm_certificate_arn" {
  description = "Optional ACM certificate ARN for HTTPS ALB"
  type        = string
  default     = ""
}

variable "enable_redis" {
  description = "Provision ElastiCache Redis (false keeps dev on QUEUE_DRIVER=mongo)"
  type        = bool
  default     = false
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "queue_driver" {
  type    = string
  default = "mongo"
}

variable "frontend_bucket_name" {
  description = "Globally unique S3 bucket name for dev frontend assets"
  type        = string
}

variable "custom_cors_origin" {
  description = "Optional extra comma-separated CORS origin(s) appended to CloudFront URL"
  type        = string
  default     = ""
}

variable "mongodb_atlas_egress_cidrs" {
  type    = list(string)
  default = ["0.0.0.0/0"]
}

variable "github_oidc_subjects" {
  description = "GitHub OIDC subject claims permitted to assume the dev deploy role"
  type        = list(string)
  default     = ["repo:Dharun-Vengatesan/TaskForge:environment:dev", "repo:Dharun-Vengatesan/TaskForge:ref:refs/heads/main"]
}

variable "create_github_oidc_provider" {
  type    = bool
  default = true
}

variable "api_image_tag" {
  type    = string
  default = "latest"
}

variable "worker_image_tag" {
  type    = string
  default = "latest"
}

variable "api_desired_count" {
  type    = number
  default = 0
}

variable "worker_desired_count" {
  type    = number
  default = 0
}

variable "api_cpu" {
  type    = number
  default = 256
}

variable "api_memory" {
  type    = number
  default = 512
}

variable "worker_cpu" {
  type    = number
  default = 256
}

variable "worker_memory" {
  type    = number
  default = 512
}

variable "use_fargate_spot" {
  type    = bool
  default = true
}

variable "log_retention_days" {
  type    = number
  default = 7
}

variable "enable_alarms" {
  type    = bool
  default = false
}

variable "alarm_email" {
  type    = string
  default = ""
}

variable "monthly_budget_limit_usd" {
  type    = number
  default = 20
}
