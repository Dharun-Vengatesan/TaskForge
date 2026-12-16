variable "aws_region" {
  description = "AWS region for Terraform remote state storage"
  type        = string
  default     = "us-east-1"
}

variable "state_bucket_name" {
  description = "Globally unique S3 bucket name for TaskForge Terraform state"
  type        = string
}

variable "lock_table_name" {
  description = "DynamoDB table name for Terraform state locking"
  type        = string
  default     = "taskforge-terraform-locks"
}
