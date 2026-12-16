output "alb_arn" {
  value = var.enable_alb ? aws_lb.api[0].arn : null
}

output "alb_arn_suffix" {
  value = var.enable_alb ? aws_lb.api[0].arn_suffix : null
}

output "alb_dns_name" {
  value = var.enable_alb ? aws_lb.api[0].dns_name : null
}

output "target_group_arn" {
  value = var.enable_alb ? aws_lb_target_group.api[0].arn : null
}

output "target_group_arn_suffix" {
  value = var.enable_alb ? aws_lb_target_group.api[0].arn_suffix : null
}
