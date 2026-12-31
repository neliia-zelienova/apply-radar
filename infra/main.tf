terraform {

  # Specify the provider
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }

    google-beta = {
      source  = "hashicorp/google-beta"
      version = "8.12.0"
    }
  }

  # Specify where to stores Terraform state data files (Google Cloud Storage in this case)
  backend "gcs" {
    bucket = "app-radar-tf-state"
    prefix = "terraform/state"
  }
}

# Configure the Google Cloud provider
provider "google" {
  project = var.project
  region  = var.region
}

provider "google-beta" {
  project = var.project
  region  = var.region
}

# Enable required API services for the project
locals {
  services = toset(["artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "run.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
  "sts.googleapis.com", "firebase.googleapis.com", "firebasehosting.googleapis.com"])
}

resource "google_project_service" "services" {
  for_each           = local.services
  service            = each.value
  disable_on_destroy = false
}

# Create Artifact Registry repository for Docker images
resource "google_artifact_registry_repository" "registry" {
  location      = var.region
  repository_id = "app-radar-repo"
  description   = "Docker repository for my services"
  format        = "DOCKER"

  depends_on = [google_project_service.services]

  # Keep only two most recent versions of Docker images
  cleanup_policies {
    id     = "delete-all"
    action = "DELETE"

    condition {
      tag_state = "ANY"
    }
  }

  cleanup_policies {
    id     = "keep-last-2"
    action = "KEEP"
    most_recent_versions {
      keep_count = 2
    }
  }
}

# Create service account for Cloud Run runtime
resource "google_service_account" "runtime" {
  account_id   = "api-runtime"
  display_name = "Cloud Run runtime for api"
}

# Secrets for the application (added to cloud manually)
resource "google_secret_manager_secret" "db_url" {
  secret_id = "db-url"
  replication {
    auto {}
  }
  depends_on = [google_project_service.services]
}

# Here and next IAM permission grants the runtime service account access to the secrets
# this allows the Cloud Run runtime service account to access the secret values
resource "google_secret_manager_secret_iam_member" "runtime_db_url" {
  secret_id = google_secret_manager_secret.db_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret" "jwt_secret" {
  secret_id = "jwt-secret"
  replication {
    auto {}
  }
  depends_on = [google_project_service.services]
}

resource "google_secret_manager_secret_iam_member" "runtime_jwt_secret" {
  secret_id = google_secret_manager_secret.jwt_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret" "anthropic_api_key" {
  secret_id = "anthropic-api-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.services]
}
resource "google_secret_manager_secret_iam_member" "runtime_anthropic_api_key" {
  secret_id = google_secret_manager_secret.anthropic_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret" "google_client_id" {
  secret_id = "google-client-id"
  replication {
    auto {}
  }
  depends_on = [google_project_service.services]
}

resource "google_secret_manager_secret_iam_member" "runtime_google_client_id" {
  secret_id = google_secret_manager_secret.google_client_id.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

# Create Cloud Run service for the application lifecycle management
resource "google_cloud_run_v2_service" "app" {
  name                = "api"
  location            = var.region
  deletion_protection = false

  ingress = "INGRESS_TRAFFIC_ALL"
  template {
    service_account = google_service_account.runtime.email
    scaling {
      max_instance_count = 1
      min_instance_count = 0
    }
    containers {
      image = "europe-west4-docker.pkg.dev/app-radar-66323/app-radar-repo/api:manual-1"

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.db_url.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "JWT_SECRET"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.jwt_secret.secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "ANTHROPIC_API_KEY"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.anthropic_api_key.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "GOOGLE_CLIENT_ID"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.google_client_id.secret_id
            version = "latest"
          }
        }
      }

      env {
        name  = "JWT_EXPIRES_IN"
        value = var.jwt_expires_in
      }

      env {
        name  = "ANTHROPIC_MODEL"
        value = var.anthropic_model
      }

      env {
        name  = "CORS_ORIGINS"
        value = join(",", var.cors_origins)
      }

      env {
        name  = "REFRESH_COOKIE_NAME"
        value = "__session"
      }

      env {
        name  = "PUBLIC_WEB_URL"
        value = "https://blipfer.web.app"
      }

      env {
        name  = "TRUSTED_PROXY_HOPS"
        value = "2"
      }
    }

  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [
    google_project_service.services,
    google_secret_manager_secret_iam_member.runtime_db_url,
    google_secret_manager_secret_iam_member.runtime_google_client_id,
  ]
}

# Grant public access to invoke the Cloud Run service
resource "google_cloud_run_v2_service_iam_member" "app_invoker" {
  project  = google_cloud_run_v2_service.app.project
  location = google_cloud_run_v2_service.app.location
  name     = google_cloud_run_v2_service.app.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Create Workload Identity Pool for GitHub Actions
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions Pool"

  depends_on = [google_project_service.services]
}

# Create Workload Identity Pool Provider for GitHub Actions
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  display_name                       = "GitHub Actions Provider"

  attribute_condition = "assertion.repository_owner_id == '66479463' && assertion.repository == 'neliia-zelienova/apply-radar' && assertion.ref == 'refs/heads/main'"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.actor"      = "assertion.actor"
    "attribute.repository" = "assertion.repository"
  }
  # Configure OIDC issuer for GitHub Actions
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
# Create service account for GitHub Actions
resource "google_service_account" "github_actions" {
  account_id   = "github-actions"
  display_name = "GitHub Actions Service Account"
}

# Workflow from this Repository can impersonate the GitHub Actions service account
resource "google_service_account_iam_member" "github_actions" {
  service_account_id = google_service_account.github_actions.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/neliia-zelienova/apply-radar"
}

# Grant GH action service account write access for Artifact Registry (Docker images)
resource "google_artifact_registry_repository_iam_member" "github_actions_writer" {
  project    = google_artifact_registry_repository.registry.project
  location   = google_artifact_registry_repository.registry.location
  repository = google_artifact_registry_repository.registry.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.github_actions.email}"
}

# Grant GH actions service account deploy access to Cloud Run service
resource "google_cloud_run_v2_service_iam_member" "github_actions_deployer" {
  project  = google_cloud_run_v2_service.app.project
  location = google_cloud_run_v2_service.app.location
  name     = google_cloud_run_v2_service.app.name
  role     = "roles/run.developer"
  member   = "serviceAccount:${google_service_account.github_actions.email}"
}

# Grant GH actions service account right to act as the runtime service account
resource "google_service_account_iam_member" "github_actions_act_as_runtime" {
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_actions.email}"
}

# Let GitHub Actions read the DB URL to run migrations before deploying
resource "google_secret_manager_secret_iam_member" "github_actions_db_url" {
  secret_id = google_secret_manager_secret.db_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.github_actions.email}"
}

resource "google_firebase_project" "default" {
  provider   = google-beta
  project    = var.project
  depends_on = [google_project_service.services]
}

resource "google_firebase_hosting_site" "default" {
  provider = google-beta
  project  = google_firebase_project.default.project
  site_id  = "apply-radar"
}

# Grant GH actions service account Firebase Hosting admin role
resource "google_project_iam_member" "github_actions_fb_admin" {
  project = google_firebase_project.default.project
  role    = "roles/firebasehosting.admin"
  member  = "serviceAccount:${google_service_account.github_actions.email}"
}

# Grant GH actions service account Service Usage Consumer role
resource "google_project_iam_member" "github_actions_service_usage_consumer" {
  project = google_firebase_project.default.project
  role    = "roles/serviceusage.serviceUsageConsumer"
  member  = "serviceAccount:${google_service_account.github_actions.email}"
}