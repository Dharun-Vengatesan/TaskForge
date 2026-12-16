variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "environment" {
  type    = string
  default = "production"
}

variable "project_name" {
  type    = string
  default = "taskforge"
}

variable "vpc_cidr" {
  type    = string
  default = "10.22.0.0/16"
}

variable "acm_certificate_arn" {
  description = "Required ACM TLS certificate ARN for HTTPS production ALB"
  type        = string

  validation {
    condition     = can(regex("^arn:aws:acm:", var.acm_certificate_arn))
    error_message = "Production ALB requires a valid ACM certificate ARN (HTTPS-only)."
  }
}

variable "enable_redis" {
  type    = bool
  default = true
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}

variable "redis_num_cache_clusters" {
  type    = number
  default = 2
}

variable "queue_driver" {
  type    = string
  default = "bullmq"
}

variable "frontend_bucket_name" {
  type = string
}

variable "custom_cors_origin" {
  type    = string
  default = ""
}

variable "mongodb_atlas_egress_cidrs" {
  type    = list(string)
  default = ["0.0.0.0/0"]
}

variable "github_oidc_subjects" {
  type    = list(string)
  default = ["repo:Dharun-Vengatesan/TaskForge:environment:production"]
}

variable "create_github_oidc_provider" {
  type    = bool
  default = false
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
  default = 2
}

variable "worker_desired_count" {
  type    = number
  default = 2
}

variable "api_cpu" {
  type    = number
  default = 512
}

variable "api_memory" {
  type    = number
  default = 1024
}

variable "worker_cpu" {
  type    = number
  default = 512
}

variable "worker_memory" {
  type    = number
  default = 1024
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "enable_container_insights" {
  type    = bool
  default = false
}

variable "alarm_email" {
  type    = string
  default = ""
}

variable "monthly_budget_limit_usd" {
  type    = number
  default = 100
}
