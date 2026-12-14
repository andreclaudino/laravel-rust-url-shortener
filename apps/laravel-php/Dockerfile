# syntax=docker/dockerfile:1.7
# Build context: repository root (needs apps/laravel-php and apps/admin-ui).
FROM composer:2 AS vendor
WORKDIR /app
COPY apps/laravel-php/composer.json apps/laravel-php/composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --ignore-platform-reqs
COPY apps/laravel-php/ ./
RUN composer dump-autoload --optimize --no-dev --no-interaction --ignore-platform-reqs

FROM php:8.4-fpm-bookworm AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        nginx libpq-dev libicu-dev libzip-dev postgresql-client \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql intl zip bcmath opcache pcntl \
    && rm -rf /var/lib/apt/lists/*

COPY apps/laravel-php/docker/nginx.conf /etc/nginx/nginx.conf
COPY apps/laravel-php/docker/php.ini /usr/local/etc/php/conf.d/zz-app.ini
COPY apps/laravel-php/docker/fpm-pool.conf /usr/local/etc/php-fpm.d/zz-pool.conf
COPY apps/laravel-php/docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

WORKDIR /app
COPY --from=vendor /app /app
COPY apps/admin-ui /app/public/admin-ui

RUN mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views \
        storage/logs bootstrap/cache \
    && chown -R www-data:www-data storage bootstrap/cache

ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr
EXPOSE 8000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
