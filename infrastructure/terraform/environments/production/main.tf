locals {
  name_prefix = "${var.project_name}-${var.environment}"
  common_tags = {
    Project     = "TaskForge"
    Environment = var.environment
    ManagedBy   = "Terraform"
  }
}

module "network" {
  source                     = "../../modules/network"
  name_prefix                = local.name_prefix
  vpc_cidr                   = var.vpc_cidr
  enable_nat_gateway         = true
  enable_alb                 = true
  mongodb_atlas_egress_cidrs = var.mongodb_atlas_egress_cidrs
  tags                       = local.common_tags
}

module "ecr" {
  source          = "../../modules/ecr"
  name_prefix     = local.name_prefix
  max_image_count = 30
  force_delete    = false
  tags            = local.common_tags
}

module "secrets" {
  source                  = "../../modules/secrets"
  name_prefix             = local.name_prefix
  recovery_window_in_days = 30
  create_redis_url_secret = false
  tags                    = local.common_tags
}

module "frontend" {
  source        = "../../modules/frontend"
  name_prefix   = local.name_prefix
  bucket_name   = var.frontend_bucket_name
  force_destroy = false
  price_class   = "PriceClass_100"
  tags          = local.common_tags
}

module "iam" {
  source                      = "../../modules/iam"
  name_prefix                 = local.name_prefix
  aws_region                  = var.aws_region
  secret_arns                 = module.secrets.all_secret_arns
  ecr_repository_arns         = values(module.ecr.repository_arns)
  frontend_bucket_arn         = module.frontend.bucket_arn
  cloudfront_distribution_arn = module.frontend.cloudfront_distribution_arn
  create_github_oidc_provider = var.create_github_oidc_provider
  github_oidc_subjects        = var.github_oidc_subjects
  tags                        = local.common_tags
}

module "redis" {
  source                  = "../../modules/redis"
  name_prefix             = local.name_prefix
  enable_redis            = var.enable_redis
  private_subnet_ids      = module.network.private_subnet_ids
  redis_security_group_id = module.network.redis_security_group_id
  node_type               = var.redis_node_type
  num_cache_clusters      = var.redis_num_cache_clusters
  tags                    = local.common_tags
}

module "alb" {
  source                = "../../modules/alb"
  name_prefix           = local.name_prefix
  enable_alb            = true
  vpc_id                = module.network.vpc_id
  public_subnet_ids     = module.network.public_subnet_ids
  alb_security_group_id = module.network.alb_security_group_id
  acm_certificate_arn   = var.acm_certificate_arn
  allow_http_fallback   = false
  tags                  = local.common_tags
}

module "observability" {
  source                   = "../../modules/observability"
  name_prefix              = local.name_prefix
  log_retention_days       = var.log_retention_days
  enable_alarms            = true
  alarm_email              = var.alarm_email
  monthly_budget_limit_usd = var.monthly_budget_limit_usd
  ecs_cluster_name         = "${local.name_prefix}-cluster"
  api_service_name         = "${local.name_prefix}-api"
  worker_service_name      = "${local.name_prefix}-worker"
  alb_arn_suffix           = module.alb.alb_arn_suffix
  target_group_arn_suffix  = module.alb.target_group_arn_suffix
  tags                     = local.common_tags
}

module "ecs" {
  source                    = "../../modules/ecs"
  name_prefix               = local.name_prefix
  aws_region                = var.aws_region
  api_image                 = "${module.ecr.repository_urls["api"]}:${var.api_image_tag}"
  worker_image              = "${module.ecr.repository_urls["worker"]}:${var.worker_image_tag}"
  api_cpu                   = var.api_cpu
  api_memory                = var.api_memory
  worker_cpu                = var.worker_cpu
  worker_memory             = var.worker_memory
  api_desired_count         = var.api_desired_count
  worker_desired_count      = var.worker_desired_count
  queue_driver              = var.queue_driver
  cors_origin               = var.custom_cors_origin != "" ? "${module.frontend.frontend_origin_url},${var.custom_cors_origin}" : module.frontend.frontend_origin_url
  execution_role_arn        = module.iam.ecs_execution_role_arn
  api_task_role_arn         = module.iam.ecs_api_task_role_arn
  worker_task_role_arn      = module.iam.ecs_worker_task_role_arn
  mongodb_uri_secret_arn    = module.secrets.mongodb_uri_secret_arn
  jwt_secret_arn            = module.secrets.jwt_secret_arn
  api_key_pepper_secret_arn = module.secrets.api_key_pepper_secret_arn
  redis_endpoint            = module.redis.primary_endpoint_address
  api_log_group_name        = module.observability.api_log_group_name
  worker_log_group_name     = module.observability.worker_log_group_name
  service_subnet_ids        = module.network.private_subnet_ids
  ecs_security_group_id     = module.network.ecs_security_group_id
  assign_public_ip          = false
  alb_target_group_arn      = module.alb.target_group_arn
  use_fargate_spot          = false
  enable_container_insights = var.enable_container_insights
  enable_autoscaling        = true
  api_min_capacity          = 2
  api_max_capacity          = 6
  worker_min_capacity       = 2
  worker_max_capacity       = 8
  tags                      = local.common_tags
}
