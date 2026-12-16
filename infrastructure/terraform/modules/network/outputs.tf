output "vpc_id" {
  value = aws_vpc.this.id
}

output "public_subnet_ids" {
  value = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}

output "alb_security_group_id" {
  value = var.enable_alb ? aws_security_group.alb[0].id : null
}

output "ecs_security_group_id" {
  value = aws_security_group.ecs.id
}

output "redis_security_group_id" {
  value = aws_security_group.redis.id
}
