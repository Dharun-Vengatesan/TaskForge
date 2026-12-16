variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "environment" {
  type    = string
  default = "staging"
}

variable "project_name" {
  type    = string
  default = "taskforge"
}

variable "vpc_cidr" {
  type    = string
  default = "10.21.0.0/16"
}

variable "enable_nat_gateway" {
  type    = bool
  default = true
}

variable "enable_alb" {
  type    = bool
  default = true
}

variable "allow_http_fallback" {
  type    = bool
  default = false
}

variable "acm_certificate_arn" {
  type    = string
  default = ""
}

variable "enable_redis" {
  type    = bool
  default = true
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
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
  default = ["repo:Dharun-Vengatesan/TaskForge:environment:staging"]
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
  default = 1
}

variable "worker_desired_count" {
  type    = number
  default = 1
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

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "enable_alarms" {
  type    = bool
  default = true
}

variable "alarm_email" {
  type    = string
  default = ""
}

variable "monthly_budget_limit_usd" {
  type    = number
  default = 50
}
