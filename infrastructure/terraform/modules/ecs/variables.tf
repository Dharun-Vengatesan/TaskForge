variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "aws_region" {
  description = "AWS region"
  type        = string
}

variable "api_image" {
  description = "Container image URI for taskforge-api"
  type        = string
}

variable "worker_image" {
  description = "Container image URI for taskforge-worker"
  type        = string
}

variable "api_port" {
  description = "API container port"
  type        = number
  default     = 3001
}

variable "api_cpu" {
  description = "Fargate CPU units for API task (256 = 0.25 vCPU)"
  type        = number
  default     = 256
}

variable "api_memory" {
  description = "Fargate memory (MiB) for API task"
  type        = number
  default     = 512
}

variable "worker_cpu" {
  description = "Fargate CPU units for Worker task (256 = 0.25 vCPU)"
  type        = number
  default     = 256
}

variable "worker_memory" {
  description = "Fargate memory (MiB) for Worker task"
  type        = number
  default     = 512
}

variable "api_desired_count" {
  description = "Desired API ECS tasks (0 scales environment to idle)"
  type        = number
  default     = 0
}

variable "worker_desired_count" {
  description = "Desired Worker ECS tasks (0 scales environment to idle)"
  type        = number
  default     = 0
}

variable "worker_concurrency" {
  description = "BullMQ/Mongo job concurrency per Worker task"
  type        = number
  default     = 5
}

variable "queue_driver" {
  description = "TaskForge queue driver (mongo or bullmq)"
  type        = string
  default     = "mongo"
}

variable "cors_origin" {
  description = "Allowed CORS origin(s) for Web dashboard"
  type        = string
}

variable "log_level" {
  description = "Pino log level"
  type        = string
  default     = "info"
}

variable "execution_role_arn" {
  description = "ECS task execution IAM role ARN"
  type        = string
}

variable "api_task_role_arn" {
  description = "IAM task role ARN for API container"
  type        = string
}

variable "worker_task_role_arn" {
  description = "IAM task role ARN for Worker container"
  type        = string
}

variable "mongodb_uri_secret_arn" {
  description = "Secrets Manager ARN containing MONGODB_URI"
  type        = string
}

variable "jwt_secret_arn" {
  description = "Secrets Manager ARN containing JWT_SECRET"
  type        = string
}

variable "api_key_pepper_secret_arn" {
  description = "Secrets Manager ARN containing API_KEY_PEPPER"
  type        = string
}

variable "redis_url_secret_arn" {
  description = "Optional Secrets Manager ARN containing REDIS_URL"
  type        = string
  default     = null
}

variable "redis_endpoint" {
  description = "Optional ElastiCache Redis TLS primary endpoint hostname"
  type        = string
  default     = null
}

variable "api_log_group_name" {
  description = "CloudWatch Log Group name for API"
  type        = string
}

variable "worker_log_group_name" {
  description = "CloudWatch Log Group name for Worker"
  type        = string
}

variable "service_subnet_ids" {
  description = "Subnets for ECS tasks (private with NAT, or public with assign_public_ip=true in low-cost dev)"
  type        = list(string)
}

variable "ecs_security_group_id" {
  description = "Security group ID for ECS services"
  type        = string
}

variable "assign_public_ip" {
  description = "Assign public IP to ECS ENIs (required only when running in public subnets without NAT)"
  type        = bool
  default     = false
}

variable "alb_target_group_arn" {
  description = "Optional ALB target group ARN for API service"
  type        = string
  default     = null
}

variable "use_fargate_spot" {
  description = "Prefer FARGATE_SPOT capacity provider for cost savings in non-critical workloads"
  type        = bool
  default     = false
}

variable "enable_container_insights" {
  description = "Enable CloudWatch Container Insights (additional per-metric cost)"
  type        = bool
  default     = false
}

variable "enable_execute_command" {
  description = "Enable ECS Exec for debugging"
  type        = bool
  default     = false
}

variable "enable_autoscaling" {
  description = "Attach Application Auto Scaling policies to API and Worker ECS services"
  type        = bool
  default     = false
}

variable "api_min_capacity" {
  type    = number
  default = 1
}

variable "api_max_capacity" {
  type    = number
  default = 4
}

variable "worker_min_capacity" {
  type    = number
  default = 1
}

variable "worker_max_capacity" {
  type    = number
  default = 6
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
