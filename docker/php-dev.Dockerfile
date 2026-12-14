# Development image for the Laravel PHP app (PHP 8.4 + Composer + Node 22 + Laravel CLI).
FROM composer:2 AS composer
FROM node:22-bookworm-slim AS node

FROM php:8.4-cli-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    LARAVEL_CLI_NO_MODIFY_PATH=1 \
    PATH="/root/.laravel/bin:${PATH}"

COPY --from=composer /usr/bin/composer /usr/bin/composer
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -sf /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git unzip curl ca-certificates libpq-dev libicu-dev libzip-dev \
        postgresql-client redis-tools \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql intl zip bcmath opcache pcntl \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://laravel.com/install.sh | sh \
    && laravel --version

WORKDIR /workspace
