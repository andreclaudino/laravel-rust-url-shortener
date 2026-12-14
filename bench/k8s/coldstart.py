#!/usr/bin/env python3
"""Measure cold start (pod recreation -> Ready) for the three stacks in Kubernetes.

For each stack, deletes the webapp pod (Deployment strategy is Recreate) and records:
  - pod_created_to_ready_s: metadata.creationTimestamp -> Ready condition lastTransitionTime
  - container_started_to_ready_s: container running.startedAt -> Ready lastTransitionTime
Both include scheduling/pull/init time (first) and the readiness probe interval (second).

Usage: python3 bench/k8s/coldstart.py [output.json] [reps]
"""
import datetime as dt
import json
import os
import pathlib
import subprocess
import statistics
import sys
import time

NS = os.environ.get("NS", "laravel-rust-lab")
ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "bench" / "results" / "coldstart.json"
REPS = int(sys.argv[2]) if len(sys.argv) > 2 else 5
STACKS = [
    {"key": "rust", "release": "shortener-rust"},
    {"key": "php", "release": "shortener-php"},
    {"key": "axum", "release": "shortener-axum"},
]


def kubectl(*args, check=True, timeout=60):
    proc = subprocess.run(["kubectl", *args], capture_output=True, text=True, timeout=timeout)
    if check and proc.returncode != 0:
        raise RuntimeError(f"kubectl {' '.join(args)} failed: {proc.stderr[:300]}")
    return proc.stdout


def get_pods(release):
    raw = kubectl(
        "-n", NS, "get", "pods",
        "-l", f"app.kubernetes.io/instance={release},app.kubernetes.io/component=web",
        "-o", "json",
    )
    return json.loads(raw)["items"]


def parse_ts(value):
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def ready_transition(pod):
    for condition in pod.get("status", {}).get("conditions", []) or []:
        if condition.get("type") == "Ready" and condition.get("status") == "True":
            return condition.get("lastTransitionTime")
    return None


def restart_pod(stack):
    release = stack["release"]
    old_pods = get_pods(release)
    old_uids = {pod["metadata"]["uid"] for pod in old_pods}
    for pod in old_pods:
        kubectl("-n", NS, "delete", "pod", pod["metadata"]["name"], "--wait=false", check=False)

    deadline = time.time() + 150
    new_pod = None
    while time.time() < deadline:
        for pod in get_pods(release):
            if pod["metadata"]["uid"] not in old_uids:
                new_pod = pod
                break
        if new_pod and ready_transition(new_pod) and new_pod.get("status", {}).get("phase") == "Running":
            break
        time.sleep(0.25)

    if not new_pod or not ready_transition(new_pod):
        raise RuntimeError(f"pod for {release} did not become ready in time")

    created = parse_ts(new_pod["metadata"]["creationTimestamp"])
    ready_at = parse_ts(ready_transition(new_pod))
    started_at = None
    for status in new_pod.get("status", {}).get("containerStatuses", []) or []:
        if status.get("name") == "app":
            try:
                started_at = parse_ts(status["state"]["running"]["startedAt"])
            except (KeyError, TypeError):
                started_at = None

    return {
        "stack": stack["key"],
        "pod": new_pod["metadata"]["name"],
        "created_to_ready_s": round((ready_at - created).total_seconds(), 2),
        "started_to_ready_s": round((ready_at - started_at).total_seconds(), 2) if started_at else None,
        "restarts_at_ready": sum(status.get("restartCount", 0) for status in new_pod.get("status", {}).get("containerStatuses", []) or []),
    }


def main():
    results = {}
    for stack in STACKS:
        samples = []
        for rep in range(1, REPS + 1):
            sample = restart_pod(stack)
            sample["rep"] = rep
            samples.append(sample)
            print(
                f"{stack['key']} rep {rep}/{REPS}: created->ready {sample['created_to_ready_s']}s, "
                f"started->ready {sample['started_to_ready_s']}s",
                flush=True,
            )
            time.sleep(4)

        created = [s["created_to_ready_s"] for s in samples]
        started = [s["started_to_ready_s"] for s in samples if s["started_to_ready_s"] is not None]
        results[stack["key"]] = {
            "samples": samples,
            "created_to_ready_median_s": round(statistics.median(created), 2),
            "started_to_ready_median_s": round(statistics.median(started), 2) if started else None,
        }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"namespace": NS, "reps": REPS, "stacks": results}, indent=2) + "\n")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
