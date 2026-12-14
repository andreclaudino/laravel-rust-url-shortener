#!/usr/bin/env bash
# Run a command inside the PHP dev container on the dev network.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
docker compose -f docker/compose.dev.yaml run --rm php "$@"
chown -R "$(id -u):$(id -g)" "$ROOT" 2>/dev/null || true
