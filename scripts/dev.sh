#!/usr/bin/env bash
# Run a command inside the dev container (Rust 1.100.1 + Node 22 + Laravel CLI),
# on the same network as the dev Postgres and Redis.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
docker compose -f docker/compose.dev.yaml run --rm dev "$@"
chown -R "$(id -u):$(id -g)" "$ROOT" 2>/dev/null || true
