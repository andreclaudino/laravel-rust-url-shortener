#!/usr/bin/env bash
# Deploy the three stacks (each with its own Postgres + Redis subcharts) to Kubernetes.
# Usage: scripts/k8s-deploy.sh [namespace]
# Secrets are created from environment variables (never committed):
#   ADMIN_TOKEN, POSTGRES_PASSWORD, APP_KEY
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NS="${1:-laravel-rust-lab}"
ADMIN_TOKEN="${ADMIN_TOKEN:-dev-admin-token}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-bench-secret}"
APP_KEY="${APP_KEY:-base64:$(head -c 32 /dev/urandom | base64)}"

cd "$ROOT"

kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS"

helm dependency build charts/webapp >/dev/null

deploy_stack() {
  local release="$1" values="$2" database="$3"

  kubectl -n "$NS" create secret generic "${release}-secrets" \
    --from-literal=postgres-password="$POSTGRES_PASSWORD" \
    --from-literal=ADMIN_TOKEN="$ADMIN_TOKEN" \
    --from-literal=APP_KEY="$APP_KEY" \
    --from-literal=DATABASE_URL="postgres://app:${POSTGRES_PASSWORD}@${release}-postgres:5432/${database}" \
    --from-literal=DB_URL="postgres://app:${POSTGRES_PASSWORD}@${release}-postgres:5432/${database}" \
    --from-literal=REDIS_URL="redis://${release}-redis:6379" \
    --dry-run=client -o yaml | kubectl -n "$NS" apply -f -

  helm upgrade --install "$release" charts/webapp -n "$NS" -f "charts/webapp/${values}" --wait --timeout 5m
}

deploy_stack shortener-rust values-laravel-rust.yaml linkshort_rust
deploy_stack shortener-php values-laravel-php.yaml linkshort_php
deploy_stack shortener-axum values-axum.yaml linkshort_axum

echo "Deployed releases in namespace ${NS}: shortener-rust, shortener-php, shortener-axum"
