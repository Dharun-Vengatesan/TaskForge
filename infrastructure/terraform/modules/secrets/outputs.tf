output "mongodb_uri_secret_arn" {
  value = aws_secretsmanager_secret.mongodb_uri.arn
}

output "jwt_secret_arn" {
  value = aws_secretsmanager_secret.jwt_secret.arn
}

output "api_key_pepper_secret_arn" {
  value = aws_secretsmanager_secret.api_key_pepper.arn
}

output "redis_url_secret_arn" {
  value = var.create_redis_url_secret ? aws_secretsmanager_secret.redis_url[0].arn : null
}

output "all_secret_arns" {
  value = compact([
    aws_secretsmanager_secret.mongodb_uri.arn,
    aws_secretsmanager_secret.jwt_secret.arn,
    aws_secretsmanager_secret.api_key_pepper.arn,
    var.create_redis_url_secret ? aws_secretsmanager_secret.redis_url[0].arn : "",
  ])
}
