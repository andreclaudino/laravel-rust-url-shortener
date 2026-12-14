### Throughput and latency (median of runs)

| Workload | Stack | req/s | p50 (ms) | p95 (ms) | p99 (ms) | bad | req/s per core | Avg CPU (cores) | Avg RAM (MB) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| W1 redirect hot | Laravel Rust | 4,718.3 | 5.2 | 51.1 | 57.9 | 52 | 9,310.0 | 0.51 | 22.2 |
| W1 redirect hot | Laravel PHP | 124.4 | 334.1 | 905.4 | 1,194.9 | 0 | 128.5 | 0.97 | 165.9 |
| W1 redirect hot | Axum + SQLx | 6,966.9 | 2.5 | 37.5 | 44.2 | 0 | 19,056.0 | 0.37 | 4.2 |
| W2 admin list | Laravel Rust | 63.9 | 495.3 | 696.7 | 798.4 | 0 | 2,306.9 | 0.03 | 22.7 |
| W2 admin list | Laravel PHP | 22.4 | 1,193.8 | 2,602.1 | 3,200.7 | 0 | 77.0 | 0.29 | 166.2 |
| W2 admin list | Axum + SQLx | 42.8 | 600.2 | 1,300.9 | 1,500.1 | 0 | 2,243.4 | 0.02 | 4.0 |
| W3 admin CRUD | Laravel Rust | 425.6 | 6.4 | 93.0 | 95.3 | 0 | 2,852.4 | 0.15 | 25.4 |
| W3 admin CRUD | Laravel PHP | 40.0 | 391.8 | 591.4 | 687.2 | 0 | 67.9 | 0.59 | 171.3 |
| W3 admin CRUD | Axum + SQLx | 420.2 | 6.2 | 93.4 | 95.7 | 0 | 4,318.9 | 0.10 | 4.2 |

### Redirect click pipeline (W1)

| Stack | Redirect requests (median) | Clicks persisted | Drain time after run (s) |
|---|---:|---:|---:|
| Laravel Rust | 283,218 | 24,275 | not drained within 120 s |
| Laravel PHP | 7,542 | 7,542 | 0.33 |
| Axum + SQLx | 418,196 | 24,684 | not drained within 120 s |
