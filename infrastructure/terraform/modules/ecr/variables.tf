variable "name_prefix" {
  description = "Resource name prefix"
  type        = string
}

variable "max_image_count" {
  description = "Maximum number of images to retain per ECR repository"
  type        = number
  default     = 15
}

variable "force_delete" {
  description = "Allow deleting non-empty ECR repositories on terraform destroy (use true only in dev)"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
