#!/usr/bin/env python3
"""Run the k6 benchmark suite against the three stacks in Kubernetes.

Requires: kubectl (configured for the target cluster), python3 stdlib only.
Creates a ConfigMap with bench/k6/*.js, runs one k6 Job per (stack, workload, rep),
samples per-container CPU/memory from the node's cAdvisor metrics during each run,
verifies click drain for the redirect workload and writes raw JSON + summary CSV.

Environment:
  NS            namespace (default laravel-rust-lab)
  NODE          node running the benchmark pods (default julia)
  REPS          repetitions per (stack, workload) (default 3)
  DURATION      k6 duration per run (default 60s)
  VUS_W1/W2/W3  virtual users per workload (default 50/30/15)
  WORKLOADS     comma list of w1,w2,w3 (default all)
  RESULTS_DIR   output directory (default bench/results/<UTC timestamp>)
"""
import csv
import datetime as dt
import json
import os
import pathlib
import subprocess
import threading
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
NS = os.environ.get("NS", "laravel-rust-lab")
NODE = os.environ.get("NODE", "julia")
REPS = int(os.environ.get("REPS", "3"))
DURATION = os.environ.get("DURATION", "60s")
TOKEN = os.environ.get("ADMIN_TOKEN", "dev-admin-token")
STAMP = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
RESULTS_DIR = pathlib.Path(os.environ.get("RESULTS_DIR", ROOT / "bench" / "results" / STAMP))
STACKS = [
    {"key": "rust", "release": "shortener-rust", "service": "shortener-rust-webapp", "db": "linkshort_rust"},
    {"key": "php", "release": "shortener-php", "service": "shortener-php-webapp", "db": "linkshort_php"},
    {"key": "axum", "release": "shortener-axum", "service": "shortener-axum-webapp", "db": "linkshort_axum"},
]
WORKLOADS = {
    "w1": {"name": "redirect-hot", "script": "w1_redirect.js", "vus_env": "VUS_W1", "vus_default": 50},
    "w2": {"name": "admin-list", "script": "w2_admin_list.js", "vus_env": "VUS_W2", "vus_default": 30},
    "w3": {"name": "admin-crud", "script": "w3_admin_crud.js", "vus_env": "VUS_W3", "vus_default": 15},
}
SELECTED = [w.strip() for w in os.environ.get("WORKLOADS", "w1,w2,w3").split(",") if w.strip()]


def kubectl(*args, input_data=None, check=True, timeout=120):
    proc = subprocess.run(
        ["kubectl", *args],
        input=input_data,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if check and proc.returncode != 0:
        raise RuntimeError(f"kubectl {' '.join(args)} failed: {proc.stderr.strip()[:500]}")
    return proc


def iso_now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def click_count(stack):
    out = kubectl(
        "-n", NS, "exec", f"deploy/{stack['release']}-postgres", "--",
        "psql", "-U", "app", "-d", stack["db"], "-tAc", "select count(*) from click_events",
        timeout=30,
    ).stdout.strip()
    return int(out.splitlines()[-1].strip())


def ensure_configmap():
    proc = kubectl(
        "-n", NS, "create", "configmap", "k6-scripts",
        "--from-file", str(ROOT / "bench" / "k6"),
        "--dry-run=client", "-o", "yaml",
    )
    kubectl("apply", "-f", "-", input_data=proc.stdout)


class CadvisorSampler(threading.Thread):
    """Samples the app container's cumulative CPU seconds and working-set memory."""

    def __init__(self, pod_prefix):
        super().__init__(daemon=True)
        self.pod_prefix = f'"{pod_prefix}'
        self.stop_event = threading.Event()
        self.samples = []
        self.url = f"/api/v1/nodes/{NODE}/proxy/metrics/cadvisor"

    def run(self):
        while not self.stop_event.is_set():
            try:
                text = kubectl("get", "--raw", self.url, check=False, timeout=15).stdout
                cpu_total = None
                mem_total = None
                for line in text.splitlines():
                    is_cpu = line.startswith("container_cpu_usage_seconds_total{")
                    is_mem = line.startswith("container_memory_working_set_bytes{")
                    if not (is_cpu or is_mem):
                        continue
                    if f'namespace="{NS}"' not in line or 'container="app"' not in line:
                        continue
                    if self.pod_prefix not in line:
                        continue
                    parts = line.rsplit(" ", 2)
                    try:
                        value = float(parts[-2])
                    except (ValueError, IndexError):
                        continue
                    if is_cpu:
                        cpu_total = (cpu_total or 0.0) + value
                    else:
                        mem_total = (mem_total or 0.0) + value
                if cpu_total is not None:
                    self.samples.append((time.time(), cpu_total, mem_total or 0.0))
            except Exception:
                pass
            self.stop_event.wait(2)

    def stop(self):
        self.stop_event.set()
        self.join(timeout=5)

    def steady_state(self, started_epoch, ended_epoch):
        """Returns (cpu_avg_cores, cpu_max_cores, mem_avg_mb, mem_max_mb) over the steady window."""
        lo = started_epoch + 10
        hi = max(lo + 15, ended_epoch - 5)
        rates, mems = [], []
        for (t0, c0, m0), (t1, c1, m1) in zip(self.samples, self.samples[1:]):
            if t0 < lo or t1 > hi or t1 <= t0:
                continue
            # Ignore counter resets caused by a pod recreation during the window.
            if c1 < c0:
                continue
            rates.append((c1 - c0) / (t1 - t0))
            mems.append((m0 + m1) / 2 / 1024 / 1024)
        if not rates:
            # Fall back to all samples if the steady window had no pairs.
            for (t0, c0, _), (t1, c1, _) in zip(self.samples, self.samples[1:]):
                if t1 > t0 and c1 >= c0:
                    rates.append((c1 - c0) / (t1 - t0))
            mems = [mem / 1024 / 1024 for _, _, mem in self.samples]
        if not rates:
            return None, None, None, None
        return (
            round(sum(rates) / len(rates), 4),
            round(max(rates), 4),
            round(sum(mems) / len(mems), 2) if mems else None,
            round(max(mems), 2) if mems else None,
        )


def submit_job(stack, workload, vus, rep, attempt=1):
    job_name = f"k6-{stack['key']}-{workload['name'].replace('-', '')}-r{rep}-a{attempt}"
    manifest = f"""
apiVersion: batch/v1
kind: Job
metadata:
  name: {job_name}
  namespace: {NS}
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      nodeSelector:
        kubernetes.io/hostname: {NODE}
      containers:
        - name: k6
          image: grafana/k6:latest
          imagePullPolicy: IfNotPresent
          command: ["k6", "run", "--no-usage-report", "--quiet", "/scripts/{workload['script']}"]
          env:
            - name: BASE_URL
              value: "http://{stack['service']}"
            - name: TOKEN
              value: "{TOKEN}"
            - name: VUS
              value: "{vus}"
            - name: DURATION
              value: "{DURATION}"
          resources:
            requests:
              cpu: 250m
              memory: 128Mi
            limits:
              cpu: "1"
              memory: 256Mi
          volumeMounts:
            - name: scripts
              mountPath: /scripts
      volumes:
        - name: scripts
          configMap:
            name: k6-scripts
"""
    kubectl("delete", "job", job_name, "-n", NS, "--ignore-not-found", check=False)
    kubectl("apply", "-f", "-", input_data=manifest)

    deadline = time.time() + 360
    while time.time() < deadline:
        proc = kubectl(
            "-n", NS, "get", "job", job_name,
            "-o", "jsonpath={.status.succeeded} {.status.failed}",
            check=False,
        )
        parts = (proc.stdout or "").split()
        succeeded = parts[0] if parts else ""
        failed = parts[1] if len(parts) > 1 else ""
        if succeeded and succeeded != "0":
            return job_name, True
        if failed and failed != "0":
            return job_name, False
        time.sleep(2)

    return job_name, False


def parse_k6_summary(logs):
    for line in reversed(logs.splitlines()):
        line = line.strip()
        if line.startswith("{") and '"requests"' in line:
            return json.loads(line)
    raise RuntimeError(f"no k6 summary JSON in logs:\n{logs[-800:]}")


def run_once(stack, workload, vus, rep):
    before_clicks = click_count(stack) if workload["name"] == "redirect-hot" else None
    started = iso_now()
    started_epoch = time.time()

    sampler = CadvisorSampler(f"{stack['release']}-webapp-")
    sampler.start()
    try:
        for attempt in range(1, 4):
            job_name, ok = submit_job(stack, workload, vus, rep, attempt)
            if ok:
                break
            logs = kubectl("logs", "-n", NS, f"job/{job_name}", "--tail=60", check=False).stdout
            kubectl("delete", "job", job_name, "-n", NS, "--ignore-not-found", check=False)
            if attempt == 3:
                raise RuntimeError(f"k6 job failed for {stack['key']}/{workload['name']}: {logs[-500:]}")
            print(f"  retrying {stack['key']}/{workload['name']} r{rep} after failure: {logs.strip()[-200:]}")
    finally:
        ended_epoch = time.time()

    # cAdvisor's housekeeping interval is ~10 s; keep sampling a little longer so the
    # final counter delta is captured before the steady-state window is evaluated.
    time.sleep(12)
    sampler.stop()

    finished = iso_now()
    logs = kubectl("logs", "-n", NS, f"job/{job_name}").stdout
    k6 = parse_k6_summary(logs)
    kubectl("delete", "job", job_name, "-n", NS, "--ignore-not-found", check=False)
    cpu_avg, cpu_max, mem_avg, mem_max = sampler.steady_state(started_epoch, ended_epoch)

    drain_seconds = None
    clicks_delta = None
    if before_clicks is not None:
        expected = max(0, int(k6.get("requests", 0)) - int(k6.get("bad_responses", 0)))
        t0 = time.time()
        while time.time() - t0 < 120:
            delta = click_count(stack) - before_clicks
            if delta >= expected:
                clicks_delta = delta
                drain_seconds = round(time.time() - t0, 2)
                break
            time.sleep(2)
        if clicks_delta is None:
            clicks_delta = click_count(stack) - before_clicks

    return {
        "stack": stack["key"],
        "workload": workload["name"],
        "rep": rep,
        "vus": vus,
        "started_at": started,
        "finished_at": finished,
        "k6": k6,
        "app_cpu_avg_cores": cpu_avg,
        "app_cpu_max_cores": cpu_max,
        "app_mem_avg_mb": mem_avg,
        "app_mem_max_mb": mem_max,
        "cpu_samples": len(sampler.samples),
        "clicks_delta": clicks_delta,
        "click_drain_seconds": drain_seconds,
    }


def write_summary(records, out_dir):
    out_dir.mkdir(parents=True, exist_ok=True)
    fields = [
        "stack", "workload", "rep", "vus", "requests", "rps", "failed_rate",
        "p50_ms", "p95_ms", "p99_ms", "avg_ms", "max_ms", "bad_responses",
        "app_cpu_avg_cores", "app_cpu_max_cores", "app_mem_avg_mb", "app_mem_max_mb",
        "clicks_delta", "click_drain_seconds",
    ]
    with (out_dir / "summary.csv").open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for record in records:
            row = {field: record.get(field) for field in fields}
            for field in ("requests", "p50_ms", "p95_ms", "p99_ms", "avg_ms", "max_ms", "bad_responses", "rps"):
                row[field] = record["k6"].get(field)
            writer.writerow(row)


def main():
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    (RESULTS_DIR / "raw").mkdir(exist_ok=True)
    ensure_configmap()

    env_info = {
        "namespace": NS,
        "node": NODE,
        "duration": DURATION,
        "reps": REPS,
        "started_at": iso_now(),
        "nodes": kubectl("get", "nodes", "-o", "wide").stdout,
        "pods": kubectl("-n", NS, "get", "pods", "-o", "wide").stdout,
        "images": kubectl("-n", NS, "get", "deploy", "-o",
                          "jsonpath={range .items[*]}{.metadata.name}{\"\\t\"}{.spec.template.spec.containers[0].image}{\"\\n\"}{end}").stdout,
    }
    (RESULTS_DIR / "environment.json").write_text(json.dumps(env_info, indent=2))

    records = []
    for wkey in SELECTED:
        workload = WORKLOADS[wkey]
        vus = int(os.environ.get(workload["vus_env"], workload["vus_default"]))
        for rep in range(1, REPS + 1):
            for stack in STACKS:
                label = f"{stack['key']}/{workload['name']} rep {rep}/{REPS}"
                print(f"[{iso_now()}] running {label} ({vus} VUs, {DURATION})", flush=True)
                record = run_once(stack, workload, vus, rep)
                raw_path = RESULTS_DIR / "raw" / f"{stack['key']}-{workload['name']}-r{rep}.json"
                raw_path.write_text(json.dumps(record, indent=2))
                records.append(record)
                write_summary(records, RESULTS_DIR)
                k6 = record["k6"]
                print(
                    f"  -> {k6['requests']} reqs, {k6['rps']:.1f} rps, p50 {k6['p50_ms']:.1f} ms, "
                    f"p95 {k6['p95_ms']:.1f} ms, p99 {k6['p99_ms']:.1f} ms, bad {k6['bad_responses']}, "
                    f"cpu avg {record['app_cpu_avg_cores']} / max {record['app_cpu_max_cores']} cores, "
                    f"mem avg {record['app_mem_avg_mb']} MB",
                    flush=True,
                )
                if record["click_drain_seconds"] is not None:
                    print(
                        f"  -> click drain: {record['clicks_delta']} clicks persisted "
                        f"({record['click_drain_seconds']}s after run)",
                        flush=True,
                    )
                time.sleep(3)

    env_info["finished_at"] = iso_now()
    (RESULTS_DIR / "environment.json").write_text(json.dumps(env_info, indent=2))
    print(f"Done. Results in {RESULTS_DIR}", flush=True)


if __name__ == "__main__":
    main()
