# Secret shells only; populate secret values out-of-band via AWS CLI / Console
# so plaintext credentials never enter Terraform files or Terraform state.

resource "aws_secretsmanager_secret" "mongodb_uri" {
  name                    = "${var.name_prefix}/mongodb-uri"
  description             = "MongoDB Atlas connection string (mongodb+srv://...) for ${var.name_prefix}"
  recovery_window_in_days = var.recovery_window_in_days

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-mongodb-uri"
  })
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  name                    = "${var.name_prefix}/jwt-secret"
  description             = "JWT HS256 signing secret (>= 32 chars) for ${var.name_prefix}"
  recovery_window_in_days = var.recovery_window_in_days

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-jwt-secret"
  })
}

resource "aws_secretsmanager_secret" "api_key_pepper" {
  name                    = "${var.name_prefix}/api-key-pepper"
  description             = "HMAC-SHA256 API key pepper (>= 16 chars) for ${var.name_prefix}"
  recovery_window_in_days = var.recovery_window_in_days

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-api-key-pepper"
  })
}

resource "aws_secretsmanager_secret" "redis_url" {
  count                   = var.create_redis_url_secret ? 1 : 0
  name                    = "${var.name_prefix}/redis-url"
  description             = "Redis TLS connection URL (rediss://...) for ${var.name_prefix}"
  recovery_window_in_days = var.recovery_window_in_days

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-redis-url"
  })
}
