variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention period in days"
  type        = number
  default     = 7
}

variable "enable_alarms" {
  description = "Create CloudWatch operational alarms"
  type        = bool
  default     = false
}

variable "alarm_email" {
  description = "Optional email address to subscribe to alarm SNS notifications and AWS Budgets alerts"
  type        = string
  default     = ""
}

variable "monthly_budget_limit_usd" {
  description = "Monthly AWS Budgets alert limit in USD (created when > 0 and alarm_email is set)"
  type        = number
  default     = 0
}

variable "ecs_cluster_name" {
  description = "ECS cluster name"
  type        = string
}

variable "api_service_name" {
  description = "API ECS service name"
  type        = string
}

variable "worker_service_name" {
  description = "Worker ECS service name"
  type        = string
}

variable "alb_arn_suffix" {
  description = "ALB ARN suffix for CloudWatch dimensions"
  type        = string
  default     = null
}

variable "target_group_arn_suffix" {
  description = "Target group ARN suffix for CloudWatch dimensions"
  type        = string
  default     = null
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
