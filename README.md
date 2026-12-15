# Laravel Rust URL Shortener Lab

The same URL shortener built three times — **Laravel Rust 0.3**, **Laravel 13 (PHP 8.4)** and
**Axum 0.8 + SQLx** — with a shared HTTP contract, a shared admin design, a Kubernetes/Helm
deployment and a reproducible k6 benchmark.

It is the companion repository for the article **"Laravel Rust: I Benchmarked the 18× Claim on a
Real App"** (published 2026-12-15):

- Blog: https://andreclaudino.com/articles/laravel-rust-url-shortener/
- LinkedIn: https://www.linkedin.com/pulse/laravel-rust-i-benchmarked-18-claim-real-app-andr%25C3%25A9-claudino-bomkf/
- Medium: https://medium.com/@andrelgcclaudino/laravel-rust-i-benchmarked-the-18-claim-on-a-real-app-c084ed55fc78

```
                    ┌──────────────┐        ┌──────────────┐
  public redirect   │  Redis cache │        │  PostgreSQL  │
  GET /{code} ─────▶│  link:{code} │───────▶│ links        │
                    │  clicks list │        │ click_events │
                    └──────┬───────┘        │ settings     │
                           │ LPUSH / queue  └──────▲───────┘
                           ▼                       │ INSERT
                    ┌──────────────┐               │
                    │    worker    │───────────────┘
                    └──────────────┘
  admin API  /api/admin/*  (X-Admin-Token)  ──▶  links CRUD · stats · settings
  admin UI   /admin · /admin/links · /admin/settings
```

## What is inside

| Stack | Directory | Runtime | Admin UI |
|---|---|---|---|
| **Laravel Rust** | [`apps/laravel-rust`](apps/laravel-rust) | Rust 1.100.1 · laravel-rust 0.3.0 (Axum + Tokio) · Redis queue/cache · Postgres | Inertia v3 + React + Tailwind (starter) |
| **Laravel PHP** | [`apps/laravel-php`](apps/laravel-php) | PHP 8.4 · Laravel 13.46 · nginx + php-fpm (32 static workers, OPcache) · predis | Shared static admin SPA served by Blade |
| **Axum + SQLx** | [`apps/axum-sqlx`](apps/axum-sqlx) | Rust 1.100.1 · Axum 0.8.9 · SQLx 0.8.6 · redis 0.27 | Shared static admin SPA embedded in the binary |

Shared pieces:

- [`apps/admin-ui`](apps/admin-ui) — vanilla JS admin SPA (Dashboard, Links, Settings) used by the
  PHP and Axum stacks. It renders the same design and calls the same `/api/admin/*` contract as the
  Laravel Rust Inertia + React admin.
- [`charts/webapp`](charts/webapp) — one parameterized Helm chart (Deployment, worker, Service,
  Ingress, optional HPA, migration init container) with Postgres and Redis subcharts.
- [`bench`](bench) — k6 workloads, Kubernetes benchmark runner, cold-start measurement and clean
  build metrics.
- [`compose.yaml`](compose.yaml) — `docker compose up --build` runs all three stacks.

## Application features

- **Public redirect** `GET /{code}` — link lookup through Redis (`link:{code}`, 10 min TTL),
  fallback to PostgreSQL, click event pushed to the queue/Redis list, `302` (or `301` per settings).
- **Click accounting** — a background worker persists `click_events` (link, referrer, timestamp).
- **Admin API** (`X-Admin-Token` header or `Authorization: Bearer`):
  - `GET /api/admin/links?page=&per_page=&search=` → `{ data, meta }`
  - `POST /api/admin/links`, `GET|PUT|PATCH|DELETE /api/admin/links/{id}`
  - `GET /api/admin/stats/overview` → totals, clicks/day, top links, top referrers
  - `GET|PUT /api/admin/settings` → site title, redirect status (301/302), analytics retention
  - Validation errors return `422` with `{ message, errors: { field: [..] } }`.
- **Admin UI** — token gate, analytics dashboard with charts, links CRUD with search/pagination,
  settings form.
- **Health** — `GET /up` returns 200 when the app is serving.
- **Seed** — 10,000 links (every 20th disabled) and 50,000 click events over the last 30 days,
  identical across stacks (`seed00001`…`seed10000`, plus a `settings` row).

> `seed00020`, `seed00040`, … are disabled (`g % 20 == 0`), so when benchmarking the redirect hot
> path use codes such as `seed00001`–`seed00019`.

## Quick start (Docker Compose)

```bash
cp .env.example .env        # optional: change ADMIN_TOKEN, POSTGRES_PASSWORD, APP_KEY
docker compose up --build
```

First start builds the images and seeds each database (about 20–60 s per stack). Then:

| Stack | Admin UI | Public redirect |
|---|---|---|
| Laravel Rust | http://localhost:8081/admin | http://localhost:8081/seed00001 |
| Laravel PHP | http://localhost:8082/admin | http://localhost:8082/seed00001 |
| Axum + SQLx | http://localhost:8083/admin | http://localhost:8083/seed00001 |

Connect the admin UI with the token from `.env` (default `dev-admin-token`). The token is kept in
`localStorage` and sent as `X-Admin-Token` on every `/api/admin/*` call.

## Local development

Prerequisites: Docker (with Compose) and ~10 GB of free disk for the dev images/caches.

```bash
# Rust stacks (Rust 1.100.1 + Node 22 + Laravel CLI), Postgres and Redis on a dev network
./scripts/dev.sh bash -c "cd apps/laravel-rust && cargo test"
./scripts/dev.sh bash -c "cd apps/laravel-rust && cargo run -- migrate:fresh --seed"
./scripts/axum-dev.sh bash -c "cargo test"

# Laravel PHP (PHP 8.4 + Composer + Laravel CLI)
./scripts/php-dev.sh bash -c "php artisan test"
```

`scripts/php-dev.sh` and `scripts/axum-dev.sh` share the Postgres/Redis started by the dev compose
file (`docker/compose.dev.yaml`). The three dev servers expose ports `8000` (Laravel Rust), `8001`
(PHP) and `8002` (Axum) when started with `--service-ports`.

## Kubernetes + Helm

`charts/webapp` is the only application chart. Each stack is a release with its own values file,
its own Postgres and Redis subcharts, its own Secret (`<release>-secrets`) and Ingress host:

| Release | Values | Host | Database |
|---|---|---|---|
| `shortener-rust` | `charts/webapp/values-laravel-rust.yaml` | `shortener-rust.127.0.0.1.nip.io` | `linkshort_rust` |
| `shortener-php` | `charts/webapp/values-laravel-php.yaml` | `shortener-php.127.0.0.1.nip.io` | `linkshort_php` |
| `shortener-axum` | `charts/webapp/values-axum.yaml` | `shortener-axum.127.0.0.1.nip.io` | `linkshort_axum` |

The chart includes:

- `Deployment` (strategy `Recreate`, container `app`, readiness/liveness on `/up`, ConfigMap for
  non-secret env, `secretKeyRef` entries from `secretEnv`);
- optional migration `initContainer` (`laravel-rust migrate --force`, `php artisan migrate --force`);
- `Deployment` for the queue worker (`queue:work redis`, `linkshort worker`);
- `Service` (port 80 → container port), `Ingress` (nginx class, host from values);
- optional `HorizontalPodAutoscaler` (`hpa.enabled`, disabled for the benchmark);
- Postgres and Redis subcharts (`charts/deps/postgres`, `charts/deps/redis`).

```bash
# Build the three images and make them available to your cluster (registry push or ctr import)
docker build -t laravel-rust-lab/shortener-rust:bench -f apps/laravel-rust/Dockerfile apps/laravel-rust
docker build -t laravel-rust-lab/shortener-php:bench  -f apps/laravel-php/Dockerfile .
docker build -t laravel-rust-lab/shortener-axum:bench -f apps/axum-sqlx/Dockerfile .

# Create namespace, per-release secrets and install the three releases
ADMIN_TOKEN=dev-admin-token POSTGRES_PASSWORD=bench-secret ./scripts/k8s-deploy.sh

# Seed each database once (the init containers only run migrations)
kubectl -n laravel-rust-lab exec deploy/shortener-rust-webapp -- /app/laravel-rust db:seed --force
kubectl -n laravel-rust-lab exec deploy/shortener-php-webapp  -- php artisan db:seed --force
kubectl -n laravel-rust-lab exec deploy/shortener-axum-webapp -- /app/linkshort seed
```

Secrets are never committed: `scripts/k8s-deploy.sh` renders `<release>-secrets` from
`ADMIN_TOKEN`, `POSTGRES_PASSWORD` and a generated `APP_KEY` (`base64:…`). Local development images
in `docker/dev.Dockerfile`, `docker/php-dev.Dockerfile` and `docker/compose.dev.yaml` are kept out of
the production images.

## Benchmark

Everything is reproducible from this repository:

```bash
# 1. Clean build metrics (Docker --no-cache, sequential, same host)
./bench/build-metrics.sh bench/results/build-metrics.json

# 2. k6 suite on Kubernetes: 3 stacks × 3 workloads × 3 reps, 60 s each
python3 bench/k8s/run_bench.py

# 3. Cold start: pod recreated -> Ready, 5 reps per stack
python3 bench/k8s/coldstart.py bench/results/coldstart.json 5
```

### Workloads

| Workload | Script | What it does | VUs × duration |
|---|---|---|---|
| `redirect-hot` | `bench/k6/w1_redirect.js` | `GET /{code}` for 19 pre-warmed active links, redirects disabled, click queued + worker draining | 50 VUs × 60 s |
| `admin-list` | `bench/k6/w2_admin_list.js` | `GET /api/admin/links` paginated list, 50% plain / 20% `seed0` search / 10% URL search | 30 VUs × 60 s |
| `admin-crud` | `bench/k6/w3_admin_crud.js` | per iteration: list + create + update + delete on `/api/admin/links` | 15 VUs × 60 s |

### How it runs (fairness rules)

- One k6 Job per run, inside the same namespace on the same node (`julia`), against the stack's
  ClusterIP Service (no ingress/TLS in the measured path).
- All three webapp pods have identical requests/limits (`cpu: 500m` request, `cpu: 1` limit,
  `512Mi` memory request/limit), and identical worker/Postgres/Redis limits per release.
- k6 runs 3 repetitions per (stack, workload), interleaved by repetition; the report uses medians.
- App CPU and memory are sampled from the node's cAdvisor endpoint every 2 s and averaged/maxed
  over the steady window (skipping the first 10 s and the last 5 s).
- For `redirect-hot`, the runner counts `click_events` before and after and polls until every
  redirect was persisted by the worker, recording the click drain time.
- `redirect-hot` includes the click accounting work (cache lookup, settings lookup, queue push and
  worker insert). Cache hits are warmed by the first iterations of the run.

### Results

Raw results, environment snapshots and generated charts live in `bench/results/` and
`bench/charts/`. The article summary lives in the companion write-up.

### Caveats

- The stacks are pinned to one node; other workloads on the same node can add noise (medians over
  three interleaved runs mitigate this).
- Laravel PHP runs the standard nginx + php-fpm architecture with a static 32-worker pool and
  OPcache enabled; tuning it differently changes throughput.
- Laravel Rust is beta (`0.3.0`, December 2026); APIs may change before 1.0.
- `redirect-hot` uses internal Service DNS, so the Laravel Rust `trust_hosts` list includes the
  service hostname in addition to the public Ingress hostname.
- The official Laravel benchmark (18× vs Laravel PHP) is a read-only ramp run by Laravel on Laravel
  Cloud; this benchmark is an independent, queue-writing redirect + admin workload on a local
  Kubernetes cluster. Numbers are not directly comparable.

## Repository layout

```
apps/
  laravel-rust/     Laravel Rust app (Cargo.toml, src/, database/, resources/, Dockerfile)
  laravel-php/      Laravel 13 app (app/, routes/, database/, docker/, Dockerfile)
  axum-sqlx/        Axum + SQLx app (src/, migrations/, Dockerfile)
  admin-ui/         shared static admin SPA (admin.js, admin.css, index.html)
charts/
  webapp/           parameterized chart + values-<stack>.yaml
  deps/postgres/    Postgres subchart
  deps/redis/       Redis subchart
bench/
  k6/               k6 scripts (w1_redirect.js, w2_admin_list.js, w3_admin_crud.js)
  k8s/              run_bench.py, coldstart.py
  results/          raw JSON + summary.csv + build-metrics.json + coldstart.json
  charts/           generated charts used in the article
docker/             dev images and compose.dev.yaml
scripts/            dev.sh, php-dev.sh, axum-dev.sh, k8s-deploy.sh
compose.yaml        one-command demo
```

## Versions

Laravel Rust `0.3.0` (crate `laravel-rust`, Rust 1.100.1, built on Axum 0.8 / Tokio), Laravel
Framework `13.46.0` (PHP 8.4), Axum `0.8.9`, SQLx `0.8.6`, PostgreSQL 17, Redis 7, k6 (latest),
Helm 3.19. Node 22. The Laravel Rust application was generated with `laravel new laravel-rust --rust`
(Laravel CLI 0.5.5) on 2026-12-14.

## License

MIT
