variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "enable_redis" {
  description = "Provision ElastiCache Redis (false lets low-cost dev use QUEUE_DRIVER=mongo)"
  type        = bool
  default     = false
}

variable "private_subnet_ids" {
  description = "Private subnet IDs for ElastiCache placement"
  type        = list(string)
}

variable "redis_security_group_id" {
  description = "Security group allowing port 6379 only from ECS tasks"
  type        = string
}

variable "node_type" {
  description = "ElastiCache instance type (e.g. cache.t4g.micro)"
  type        = string
  default     = "cache.t4g.micro"
}

variable "num_cache_clusters" {
  description = "Number of cache nodes (1 for single-node staging, >= 2 for Multi-AZ failover)"
  type        = number
  default     = 1
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
