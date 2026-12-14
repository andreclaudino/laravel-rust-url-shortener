# syntax=docker/dockerfile:1.7
# Build context: repository root (needs apps/axum-sqlx and apps/admin-ui).
FROM rust:1.100.1-slim-bookworm AS builder
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential pkg-config \
    && rm -rf /var/lib/apt/lists/*
COPY apps/axum-sqlx/Cargo.toml apps/axum-sqlx/Cargo.lock ./
COPY apps/axum-sqlx/src ./src
COPY apps/axum-sqlx/migrations ./migrations
COPY apps/admin-ui /admin-ui
RUN cargo build --release --bin linkshort

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/linkshort /app/linkshort
ENV SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8080
EXPOSE 8080
CMD ["/app/linkshort"]
