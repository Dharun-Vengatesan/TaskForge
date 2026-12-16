variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "bucket_name" {
  description = "Globally unique S3 bucket name for React dashboard static assets"
  type        = string
}

variable "force_destroy" {
  description = "Allow deleting non-empty S3 bucket during teardown (true for dev only)"
  type        = bool
  default     = false
}

variable "price_class" {
  description = "CloudFront price class (PriceClass_100 lowest cost)"
  type        = string
  default     = "PriceClass_100"
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
