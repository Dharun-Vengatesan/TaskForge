resource "aws_elasticache_subnet_group" "this" {
  count       = var.enable_redis ? 1 : 0
  name        = "${var.name_prefix}-redis-subnets"
  description = "Private subnets for TaskForge ElastiCache Redis"
  subnet_ids  = var.private_subnet_ids

  tags = var.tags
}

# BullMQ requires noeviction so queued/delayed/active Redis keys are never silently dropped.
resource "aws_elasticache_parameter_group" "this" {
  count  = var.enable_redis ? 1 : 0
  name   = "${var.name_prefix}-redis7-noeviction"
  family = "redis7"

  parameter {
    name  = "maxmemory-policy"
    value = "noeviction"
  }

  tags = var.tags
}

resource "aws_elasticache_replication_group" "this" {
  count = var.enable_redis ? 1 : 0

  replication_group_id       = "${var.name_prefix}-redis"
  description                = "ElastiCache Redis for TaskForge BullMQ driver (${var.name_prefix})"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.node_type
  port                       = 6379
  parameter_group_name       = aws_elasticache_parameter_group.this[0].name
  subnet_group_name          = aws_elasticache_subnet_group.this[0].name
  security_group_ids         = [var.redis_security_group_id]
  num_cache_clusters         = var.num_cache_clusters
  automatic_failover_enabled = var.num_cache_clusters > 1
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-redis"
  })
}
