# Development / scaffolding image for the Laravel Rust lab.
# Contains Rust (>=1.99 required by Laravel Rust), Node 22, the Laravel CLI,
# and the native build dependencies needed by the Rust and PHP apps.
FROM node:22-bookworm-slim AS node

FROM rust:1.100.1-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    LARAVEL_CLI_NO_MODIFY_PATH=1 \
    PATH="/root/.laravel/bin:${PATH}"

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -sf /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential pkg-config libssl-dev \
        git curl ca-certificates xz-utils \
        postgresql-client redis-tools python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://laravel.com/install.sh | sh \
    && laravel --version

WORKDIR /workspace
