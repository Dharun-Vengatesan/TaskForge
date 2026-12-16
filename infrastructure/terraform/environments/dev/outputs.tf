output "ecs_cluster_name" {
  value = module.ecs.cluster_name
}

output "api_service_name" {
  value = module.ecs.api_service_name
}

output "worker_service_name" {
  value = module.ecs.worker_service_name
}

output "ecr_repository_urls" {
  value = module.ecr.repository_urls
}

output "alb_dns_name" {
  value = module.alb.alb_dns_name
}

output "frontend_bucket_name" {
  value = module.frontend.bucket_name
}

output "cloudfront_distribution_id" {
  value = module.frontend.cloudfront_distribution_id
}

output "frontend_origin_url" {
  value = module.frontend.frontend_origin_url
}

output "github_deploy_role_arn" {
  value = module.iam.github_deploy_role_arn
}

output "secret_arns" {
  value = {
    mongodb_uri    = module.secrets.mongodb_uri_secret_arn
    jwt_secret     = module.secrets.jwt_secret_arn
    api_key_pepper = module.secrets.api_key_pepper_secret_arn
  }
}

output "redis_primary_endpoint" {
  value = module.redis.primary_endpoint_address
}
