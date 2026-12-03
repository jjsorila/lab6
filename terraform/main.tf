terraform {
  required_version = ">= 1.5, < 2.0"
  required_providers {
    n8n = {
      source  = "kodflow/n8n"
      version = "= 1.6.0"
    }
  }
}

# Authentication comes from N8N_API_KEY in the invoking process.
provider "n8n" {
  base_url = var.n8n_url
}

variable "n8n_url" {
  type    = string
  default = "http://localhost:5678"
}

variable "callback_origin" {
  type    = string
  default = "http://host.docker.internal:4001"
  validation {
    condition     = can(regex("^https?://[a-zA-Z0-9.-]+(:[0-9]+)?$", var.callback_origin))
    error_message = "Use a backend HTTP(S) origin without a path or trailing slash."
  }
}

locals {
  workflows = {
    for name in ["order-created", "user-onboard"] :
    name => jsondecode(file("${path.module}/../workflows/${name}.json"))
  }
}

resource "n8n_workflow" "approval" {
  for_each         = local.workflows
  name             = each.value.name
  active           = each.value.active
  nodes_json       = replace(jsonencode(each.value.nodes), "http://host.docker.internal:4001", var.callback_origin)
  connections_json = jsonencode(each.value.connections)
  settings_json    = jsonencode(each.value.settings)

  lifecycle {
    prevent_destroy = true
  }
}

