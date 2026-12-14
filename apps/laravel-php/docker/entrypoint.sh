#!/bin/sh
set -e

php artisan config:cache >/dev/null 2>&1 || true
php artisan route:cache >/dev/null 2>&1 || true
php artisan view:cache >/dev/null 2>&1 || true

php-fpm -D
exec nginx -g 'daemon off;'
