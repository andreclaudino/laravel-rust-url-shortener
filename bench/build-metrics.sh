#!/usr/bin/env bash
# Clean (no-cache) Docker build measurements for the three images.
# Writes a JSON report with wall-clock build time, final image size and binary size.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/bench/results/build-metrics.json}"
cd "$ROOT"

mkdir -p "$(dirname "$OUT")"

now() { python3 -c 'import time; print(time.time())'; }

build() {
  local key="$1" tag="$2"
  shift 2
  local start end seconds
  start="$(now)"
  docker build --no-cache --progress=plain -t "$tag" "$@" > "/tmp/build-clean-${key}.log" 2>&1
  end="$(now)"
  seconds="$(python3 -c "print(round(${end} - ${start}, 1))")"
  echo "${key} ${seconds}" > "/tmp/build-clean-${key}.time"
  echo "${key}: ${seconds}s"
}

build rust laravel-rust-lab/shortener-rust:clean -f apps/laravel-rust/Dockerfile apps/laravel-rust
build php laravel-rust-lab/shortener-php:clean -f apps/laravel-php/Dockerfile .
build axum laravel-rust-lab/shortener-axum:clean -f apps/axum-sqlx/Dockerfile .

python3 - "$OUT" <<'PY'
import json, pathlib, subprocess, sys

out = pathlib.Path(sys.argv[1])
def read_time(key):
    return float(pathlib.Path(f"/tmp/build-clean-{key}.time").read_text().split()[1])

def image_size(tag):
    raw = subprocess.check_output(["docker", "image", "inspect", tag, "--format", "{{.Size}}"], text=True).strip()
    return int(raw)

def file_size(tag, path):
    raw = subprocess.check_output(["docker", "run", "--rm", "--entrypoint", "sh", tag, "-c", f"stat -c %s {path}"], text=True).strip()
    return int(raw.splitlines()[-1])

rust_tag = "laravel-rust-lab/shortener-rust:clean"
php_tag = "laravel-rust-lab/shortener-php:clean"
axum_tag = "laravel-rust-lab/shortener-axum:clean"

data = {
    "measured_at": subprocess.check_output(["date", "-u", "+%Y-%m-%dT%H:%M:%SZ"], text=True).strip(),
    "method": "docker build --no-cache, same host (20 logical CPUs), sequential runs",
    "stacks": {
        "rust": {
            "build_seconds": read_time("rust"),
            "image_bytes": image_size(rust_tag),
            "binary_bytes": file_size(rust_tag, "/app/laravel-rust"),
            "toolchain": "Rust 1.100.1, laravel-rust 0.3.0",
        },
        "php": {
            "build_seconds": read_time("php"),
            "image_bytes": image_size(php_tag),
            "binary_bytes": None,
            "toolchain": "PHP 8.4.28, Laravel 13.46.0, nginx + php-fpm (32 static workers)",
        },
        "axum": {
            "build_seconds": read_time("axum"),
            "image_bytes": image_size(axum_tag),
            "binary_bytes": file_size(axum_tag, "/app/linkshort"),
            "toolchain": "Rust 1.100.1, Axum 0.8.9, SQLx 0.8.6",
        },
    },
}
out.write_text(json.dumps(data, indent=2) + "\n")
print(json.dumps(data, indent=2))
PY
