terraform {

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }
  }

  backend "gcs" {
    bucket = "app-radar-tf-state"
    prefix = "terraform/state"
  }
}

provider "google" {
  project = var.project
  region  = var.region
}

locals {
    services = toset(["artifactregistry.googleapis.com"])
}

resource "google_project_service" "services" {
  for_each           = local.services
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "registry" {
  location      = var.region
  repository_id = "app-radar-repo"
  description   = "Docker repository for my services"
  format        = "DOCKER"

  depends_on = [google_project_service.services]
}