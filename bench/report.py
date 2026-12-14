#!/usr/bin/env python3
"""Aggregate raw k6 benchmark results into medians, markdown tables and charts.

Usage:
  python3 bench/report.py [results_dir]
  uv run --with matplotlib python3 bench/report.py [results_dir]   # also renders charts

Reads  <results_dir>/raw/*.json, <results_dir>/build-metrics.json (optional copy) and
       <results_dir>/coldstart.json, writes <results_dir>/aggregated.json and markdown tables,
       plus PNG charts in bench/charts/ when matplotlib is available.
"""
import json
import pathlib
import statistics
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
STACKS = ["rust", "php", "axum"]
STACK_LABELS = {"rust": "Laravel Rust", "php": "Laravel PHP", "axum": "Axum + SQLx"}
WORKLOADS = ["redirect-hot", "admin-list", "admin-crud"]
WORKLOAD_LABELS = {"redirect-hot": "W1 redirect hot", "admin-list": "W2 admin list", "admin-crud": "W3 admin CRUD"}
COLORS = {"rust": "#F5C542", "php": "#9B8CFF", "axum": "#2DD4BF"}
BG = "#100B1F"
PANEL = "#1B1235"
TEXT = "#FFFFFF"
MUTED = "#C7BDDD"


def latest_results_dir():
    candidates = sorted(p for p in (ROOT / "bench" / "results").iterdir() if p.is_dir() and (p / "raw").exists())
    if not candidates:
        raise SystemExit("no results directory with raw/ found")
    return candidates[-1]


def median(values):
    values = [v for v in values if v is not None]
    return round(statistics.median(values), 4) if values else None


def collect(results_dir):
    records = []
    for path in sorted((results_dir / "raw").glob("*.json")):
        raw = json.loads(path.read_text())
        k6 = raw["k6"]
        records.append({
            "stack": raw["stack"],
            "workload": raw["workload"],
            "rep": raw["rep"],
            "rps": k6.get("rps"),
            "requests": k6.get("requests"),
            "p50_ms": k6.get("p50_ms"),
            "p95_ms": k6.get("p95_ms"),
            "p99_ms": k6.get("p99_ms"),
            "bad_responses": k6.get("bad_responses"),
            "failed_rate": k6.get("failed_rate"),
            "cpu_cores": raw.get("app_cpu_avg_cores"),
            "mem_mb": raw.get("app_mem_avg_mb"),
            "clicks_delta": raw.get("clicks_delta"),
            "click_drain_seconds": raw.get("click_drain_seconds"),
        })

    agg = {}
    for workload in WORKLOADS:
        agg[workload] = {}
        for stack in STACKS:
            rows = [r for r in records if r["workload"] == workload and r["stack"] == stack]
            if not rows:
                continue
            agg[workload][stack] = {
                "reps": len(rows),
                "rps": median([r["rps"] for r in rows]),
                "p50_ms": median([r["p50_ms"] for r in rows]),
                "p95_ms": median([r["p95_ms"] for r in rows]),
                "p99_ms": median([r["p99_ms"] for r in rows]),
                "bad_responses": median([r["bad_responses"] for r in rows]),
                "cpu_cores": median([r["cpu_cores"] for r in rows]),
                "mem_mb": median([r["mem_mb"] for r in rows]),
                "requests": median([r["requests"] for r in rows]),
                "clicks_delta": median([r["clicks_delta"] for r in rows]),
                "click_drain_seconds": median([r["click_drain_seconds"] for r in rows]),
                "rps_per_core": round(median([r["rps"] for r in rows]) / median([r["cpu_cores"] for r in rows]), 1)
                if median([r["cpu_cores"] for r in rows]) else None,
                "rps_values": [round(r["rps"], 1) for r in rows],
            }
    return records, agg


def fmt(value, digits=1, suffix=""):
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:,.{digits}f}{suffix}"
    return f"{value:,}{suffix}"


def markdown_tables(agg):
    lines = []
    lines.append("### Throughput and latency (median of runs)\n")
    lines.append("| Workload | Stack | req/s | p50 (ms) | p95 (ms) | p99 (ms) | bad | req/s per core | Avg CPU (cores) | Avg RAM (MB) |")
    lines.append("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for workload in WORKLOADS:
        for stack in STACKS:
            row = agg[workload].get(stack)
            if not row:
                continue
            lines.append(
                f"| {WORKLOAD_LABELS[workload]} | {STACK_LABELS[stack]} | {fmt(row['rps'])} | {fmt(row['p50_ms'])} | "
                f"{fmt(row['p95_ms'])} | {fmt(row['p99_ms'])} | {fmt(row['bad_responses'], 0)} | "
                f"{fmt(row['rps_per_core'])} | {fmt(row['cpu_cores'], 2)} | {fmt(row['mem_mb'], 1)} |"
            )
    lines.append("\n### Redirect click pipeline (W1)\n")
    lines.append("| Stack | Redirect requests (median) | Clicks persisted | Drain time after run (s) |")
    lines.append("|---|---:|---:|---:|")
    for stack in STACKS:
        row = agg["redirect-hot"].get(stack)
        if not row:
            continue
        lines.append(
            f"| {STACK_LABELS[stack]} | {fmt(row['requests'], 0)} | {fmt(row['clicks_delta'], 0)} | "
            f"{fmt(row['click_drain_seconds'], 2) if row['click_drain_seconds'] is not None else 'not drained within 120 s'} |"
        )
    return "\n".join(lines) + "\n"


def render_charts(agg, results_dir):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib not available; skipping charts (use uv run --with matplotlib)")
        return

    charts_dir = ROOT / "bench" / "charts"
    charts_dir.mkdir(parents=True, exist_ok=True)

    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "text.color": TEXT,
        "axes.labelcolor": MUTED,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "axes.edgecolor": "#3A2D5C",
    })

    def style_axes(ax):
        ax.set_facecolor(PANEL)
        ax.grid(axis="y", color="#FFFFFF", alpha=0.10, linewidth=0.8)
        ax.set_axisbelow(True)
        for spine in ax.spines.values():
            spine.set_visible(False)

    def grouped_bars(filename, title, subtitle, values_fn, ylabel, log=False, fmt_fn=lambda v: f"{v:,.0f}"):
        fig, ax = plt.subplots(figsize=(12, 6.4), dpi=100)
        fig.patch.set_facecolor(BG)
        style_axes(ax)
        width = 0.26
        present = [w for w in WORKLOADS if any(s in agg[w] for s in STACKS)]
        for i, stack in enumerate(STACKS):
            xs, ys = [], []
            for j, workload in enumerate(present):
                row = agg[workload].get(stack)
                if row:
                    xs.append(j + (i - 1) * width)
                    ys.append(values_fn(row))
            bars = ax.bar(xs, ys, width=width, color=COLORS[stack], label=STACK_LABELS[stack], zorder=3)
            for bar, value in zip(bars, ys):
                if value is None:
                    continue
                ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height(), fmt_fn(value),
                        ha="center", va="bottom", fontsize=9, color=TEXT, fontweight="bold")
        ax.set_xticks(range(len(present)))
        ax.set_xticklabels([WORKLOAD_LABELS[w] for w in present], fontsize=11)
        ax.set_ylabel(ylabel)
        if log:
            ax.set_yscale("log")
        ax.set_title(title, loc="left", fontsize=18, fontweight="bold", color=TEXT, pad=28)
        ax.text(0, 1.035, subtitle, transform=ax.transAxes, fontsize=10.5, color=MUTED)
        ax.legend(frameon=False, loc="upper right", fontsize=10)
        fig.tight_layout()
        fig.savefig(charts_dir / filename, facecolor=BG)
        plt.close(fig)

    grouped_bars("throughput.png", "Throughput by workload", "Median req/s across 3 runs, 1 CPU / 512 MiB limits, 50/30/15 VUs for 60 s",
                 lambda r: r["rps"], "requests / second", fmt_fn=lambda v: f"{v:,.0f}")
    grouped_bars("latency-p99.png", "Tail latency (p99) by workload", "Median p99 in milliseconds; lower is better",
                 lambda r: r["p99_ms"], "p99 (ms)")
    grouped_bars("cpu-per-1k-rps.png", "CPU cost per 1,000 req/s", "Average CPU cores divided by average throughput × 1,000",
                 lambda r: (r["cpu_cores"] / r["rps"] * 1000) if r["cpu_cores"] and r["rps"] else None,
                 "CPU cores per 1,000 req/s", fmt_fn=lambda v: f"{v:.2f}")
    grouped_bars("memory.png", "Average memory (RSS working set)", "App container working set during the steady window",
                 lambda r: r["mem_mb"], "MB")

    # Build / image / cold-start summary chart if data exists.
    build_path = ROOT / "bench" / "results" / "build-metrics.json"
    cold_path = results_dir / "coldstart.json"
    if build_path.exists():
        build = json.loads(build_path.read_text())["stacks"]
        fig, axes = plt.subplots(1, 3, figsize=(12, 4.4), dpi=100)
        fig.patch.set_facecolor(BG)
        metrics = [
            ("build_seconds", "Clean Docker build (s)", lambda v: f"{v:.0f}s", lambda v: v),
            ("image_bytes", "Image size (MB)", lambda v: f"{v / 1_000_000:.0f}" if v else "n/a", lambda v: v / 1_000_000 if v else 0),
            ("binary_bytes", "Binary size (MB)", lambda v: f"{v / 1_000_000:.1f}" if v else "n/a", lambda v: v / 1_000_000 if v else 0),
        ]
        for ax, (key, title, formatter, scaler) in zip(axes, metrics):
            style_axes(ax)
            raw_vals = [build[s].get(key) for s in STACKS]
            vals = [scaler(v) if v else 0 for v in raw_vals]
            bars = ax.bar(range(3), vals, color=[COLORS[s] for s in STACKS], width=0.6, zorder=3)
            for bar, raw, value in zip(bars, raw_vals, vals):
                ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + (max(vals or [1]) * 0.02),
                        formatter(raw) if raw else "n/a", ha="center", va="bottom", fontsize=9.5, color=TEXT, fontweight="bold")
            ax.set_xticks(range(3))
            ax.set_xticklabels([STACK_LABELS[s] for s in STACKS], fontsize=9.5)
            ax.set_title(title, fontsize=12, fontweight="bold", color=TEXT)
        fig.suptitle("Build and artifact size (clean --no-cache builds)", x=0.02, ha="left", fontsize=16, fontweight="bold", color=TEXT)
        fig.tight_layout(rect=(0, 0, 1, 0.94))
        fig.savefig(charts_dir / "build-artifacts.png", facecolor=BG)
        plt.close(fig)
        print(f"charts written to {charts_dir}")


def main():
    results_dir = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else latest_results_dir()
    records, agg = collect(results_dir)
    (results_dir / "aggregated.json").write_text(json.dumps(agg, indent=2) + "\n")
    tables = markdown_tables(agg)
    (results_dir / "tables.md").write_text(tables)
    print(tables)
    try:
        render_charts(agg, results_dir)
    except Exception as exc:  # charts should never block the aggregation
        print(f"chart rendering failed: {exc}")


if __name__ == "__main__":
    main()
