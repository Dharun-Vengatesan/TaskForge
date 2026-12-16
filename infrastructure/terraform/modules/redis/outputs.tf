output "primary_endpoint_address" {
  value = var.enable_redis ? aws_elasticache_replication_group.this[0].primary_endpoint_address : null
}

output "port" {
  value = var.enable_redis ? aws_elasticache_replication_group.this[0].port : null
}

output "redis_url" {
  value     = var.enable_redis ? "rediss://${aws_elasticache_replication_group.this[0].primary_endpoint_address}:6379" : null
  sensitive = true
}
