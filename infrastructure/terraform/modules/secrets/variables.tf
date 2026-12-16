variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "recovery_window_in_days" {
  description = "Secrets Manager deletion recovery window (0 for dev, 7-30 for staging/prod)"
  type        = number
  default     = 0
}

variable "create_redis_url_secret" {
  description = "Whether to allocate an optional Secrets Manager secret for REDIS_URL"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
