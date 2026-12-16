resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${var.name_prefix}/api"
  retention_in_days = var.log_retention_days

  tags = merge(var.tags, {
    Name    = "${var.name_prefix}-api-logs"
    Service = "api"
  })
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/ecs/${var.name_prefix}/worker"
  retention_in_days = var.log_retention_days

  tags = merge(var.tags, {
    Name    = "${var.name_prefix}-worker-logs"
    Service = "worker"
  })
}

resource "aws_sns_topic" "alarms" {
  count = var.alarm_email != "" ? 1 : 0
  name  = "${var.name_prefix}-alarms"
  tags  = var.tags
}

resource "aws_sns_topic_subscription" "alarm_email" {
  count     = var.alarm_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alarms[0].arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  alarm_actions = var.alarm_email != "" ? [aws_sns_topic.alarms[0].arn] : []
}

resource "aws_cloudwatch_metric_alarm" "api_high_cpu" {
  count               = var.enable_alarms ? 1 : 0
  alarm_name          = "${var.name_prefix}-api-high-cpu"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "CPUUtilization"
  namespace           = "AWS/ECS"
  period              = 60
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "TaskForge API ECS average CPU above 80%"
  alarm_actions       = local.alarm_actions
  treat_missing_data  = "notBreaching"

  dimensions = {
    ClusterName = var.ecs_cluster_name
    ServiceName = var.api_service_name
  }

  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "worker_high_cpu" {
  count               = var.enable_alarms ? 1 : 0
  alarm_name          = "${var.name_prefix}-worker-high-cpu"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "CPUUtilization"
  namespace           = "AWS/ECS"
  period              = 60
  statistic           = "Average"
  threshold           = 85
  alarm_description   = "TaskForge Worker ECS average CPU above 85%"
  alarm_actions       = local.alarm_actions
  treat_missing_data  = "notBreaching"

  dimensions = {
    ClusterName = var.ecs_cluster_name
    ServiceName = var.worker_service_name
  }

  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  count               = var.enable_alarms && var.alb_arn_suffix != null ? 1 : 0
  alarm_name          = "${var.name_prefix}-alb-5xx"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 1
  metric_name         = "HTTPCode_Target_5XX_Count"
  namespace           = "AWS/ApplicationELB"
  period              = 60
  statistic           = "Sum"
  threshold           = 5
  alarm_description   = "TaskForge API returned >= 5 HTTP 5xx responses within 1 minute"
  alarm_actions       = local.alarm_actions
  treat_missing_data  = "notBreaching"

  dimensions = {
    LoadBalancer = var.alb_arn_suffix
  }

  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "alb_unhealthy_targets" {
  count               = var.enable_alarms && var.alb_arn_suffix != null && var.target_group_arn_suffix != null ? 1 : 0
  alarm_name          = "${var.name_prefix}-api-unhealthy-targets"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "UnHealthyHostCount"
  namespace           = "AWS/ApplicationELB"
  period              = 60
  statistic           = "Maximum"
  threshold           = 0
  alarm_description   = "TaskForge API ALB target group has unhealthy tasks (/ready failing)"
  alarm_actions       = local.alarm_actions
  treat_missing_data  = "notBreaching"

  dimensions = {
    LoadBalancer = var.alb_arn_suffix
    TargetGroup  = var.target_group_arn_suffix
  }

  tags = var.tags
}

# Log metric filters matching Pino JSON error/fatal logs ("level":50 or "level":60)
resource "aws_cloudwatch_log_metric_filter" "api_pino_errors" {
  name           = "${var.name_prefix}-api-pino-errors"
  pattern        = "{ $.level >= 50 }"
  log_group_name = aws_cloudwatch_log_group.api.name

  metric_transformation {
    name      = "${var.name_prefix}-api-error-count"
    namespace = "TaskForge/${var.name_prefix}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "worker_pino_errors" {
  name           = "${var.name_prefix}-worker-pino-errors"
  pattern        = "{ $.level >= 50 }"
  log_group_name = aws_cloudwatch_log_group.worker.name

  metric_transformation {
    name      = "${var.name_prefix}-worker-error-count"
    namespace = "TaskForge/${var.name_prefix}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "worker_error_logs" {
  count               = var.enable_alarms ? 1 : 0
  alarm_name          = "${var.name_prefix}-worker-error-logs"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 1
  metric_name         = aws_cloudwatch_log_metric_filter.worker_pino_errors.metric_transformation[0].name
  namespace           = "TaskForge/${var.name_prefix}"
  period              = 300
  statistic           = "Sum"
  threshold           = 5
  alarm_description   = "TaskForge Worker emitted >= 5 Pino error/fatal logs in 5 minutes"
  alarm_actions       = local.alarm_actions
  treat_missing_data  = "notBreaching"
  tags                = var.tags
}

resource "aws_budgets_budget" "monthly_cost" {
  count        = var.monthly_budget_limit_usd > 0 && var.alarm_email != "" ? 1 : 0
  name         = "${var.name_prefix}-monthly-budget"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alarm_email]
  }
}
