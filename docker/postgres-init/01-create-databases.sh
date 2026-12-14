#!/bin/sh
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-EOSQL
    CREATE DATABASE linkshort_rust;
    CREATE DATABASE linkshort_php;
    CREATE DATABASE linkshort_axum;
EOSQL
