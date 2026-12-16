output "api_log_group_name" {
  value = aws_cloudwatch_log_group.api.name
}

output "worker_log_group_name" {
  value = aws_cloudwatch_log_group.worker.name
}

output "alarms_sns_topic_arn" {
  value = var.alarm_email != "" ? aws_sns_topic.alarms[0].arn : null
}
