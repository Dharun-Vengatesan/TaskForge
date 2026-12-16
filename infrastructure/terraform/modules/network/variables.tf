variable "name_prefix" {
  description = "Resource name prefix (e.g. taskforge-dev)"
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for the TaskForge VPC"
  type        = string
  default     = "10.20.0.0/16"
}

variable "api_port" {
  description = "Container port exposed by taskforge-api"
  type        = number
  default     = 3001
}

variable "enable_nat_gateway" {
  description = "Create a NAT Gateway so private-subnet ECS tasks can reach AWS APIs & MongoDB Atlas"
  type        = bool
  default     = false
}

variable "enable_alb" {
  description = "Create security group rules for the Application Load Balancer"
  type        = bool
  default     = true
}

variable "mongodb_atlas_egress_cidrs" {
  description = "Allowed outbound CIDRs for MongoDB Atlas connectivity on port 27017"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "tags" {
  description = "Common resource tags"
  type        = map(string)
  default     = {}
}
