variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "enable_alb" {
  description = "Provision Application Load Balancer (set false in ultra-low-cost dev experiments)"
  type        = bool
  default     = true
}

variable "vpc_id" {
  description = "VPC ID"
  type        = string
}

variable "public_subnet_ids" {
  description = "Public subnet IDs for ALB"
  type        = list(string)
}

variable "alb_security_group_id" {
  description = "Security group ID for ALB (nullable when enable_alb is false)"
  type        = string
  default     = null
}

variable "api_port" {
  description = "Target container port"
  type        = number
  default     = 3001
}

variable "acm_certificate_arn" {
  description = "ACM TLS certificate ARN for HTTPS listener (recommended in staging/production)"
  type        = string
  default     = ""
}

variable "allow_http_fallback" {
  description = "Allow HTTP :80 listener when acm_certificate_arn is empty (non-production dev only)"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
