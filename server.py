#!/usr/bin/env python3
"""Local server for the ETL Platform admin console."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ROOT = Path(__file__).resolve().parent
ETL_PLATFORM_ROOT = Path(os.environ.get("ETL_PLATFORM_ROOT", "../etl-platform")).expanduser()
PORT = int(os.environ.get("PORT", "8765"))
BIND_HOST = os.environ.get("BIND_HOST", "127.0.0.1")
KUBE_CONFIG_SOURCE = os.environ.get("KUBE_CONFIG_SOURCE")
KUBECONFIG = os.environ.get("KUBECONFIG")
KUBE_CONFIG_REWRITE_LOCAL_API = os.environ.get("KUBE_CONFIG_REWRITE_LOCAL_API", "true")
KUBE_LOCAL_API_HOST = os.environ.get("KUBE_LOCAL_API_HOST", "k8s.orb.local")
COMPONENT_MATCHES = {
    "keda": ["keda"],
    "minio": ["minio"],
    "kafka": ["kafka"],
    "vector": ["vector"],
    "nessie": ["nessie"],
    "spark": ["spark-operator", "sparkoperator"],
    "spark-thrift": ["spark-thrift", "thrift"],
    "hive-metastore": ["hive-metastore", "metastore"],
    "trino": ["trino"],
    "flink": ["flink"],
    "airflow": ["airflow"],
    "superset": ["superset"],
    "sample-data": ["iceberg-nessie-restore"],
    "monitoring": ["grafana", "prometheus"],
}
ALLOWED_COMMANDS = {"start", "stop", "status"}
COMPONENT_RESOURCES = {
    "keda": {
        "namespace": "keda",
        "deployments": ["keda-admission-webhooks", "keda-operator", "keda-operator-metrics-apiserver"],
    },
    "minio": {"namespace": "minio", "deployments": ["minio"]},
    "nessie": {"namespace": "nessie", "deployments": ["nessie"]},
    "spark": {
        "namespace": "spark",
        "deployments": ["spark-operator-controller", "spark-operator-webhook", "spark-thrift-server"],
    },
    "spark-thrift": {"namespace": "spark", "deployments": ["spark-thrift-server"]},
    "hive-metastore": {"namespace": "hive-metastore", "deployments": ["hive-metastore"]},
    "trino": {"namespace": "trino", "deployments": ["trino"]},
    "airflow": {
        "namespace": "airflow",
        "statefulsets": ["airflow-postgresql", "airflow-redis"],
        "deployments": [
            "airflow-api-server",
            "airflow-dag-processor",
            "airflow-scheduler",
            "airflow-statsd",
            "airflow-triggerer",
            "airflow-worker",
        ],
    },
    "superset": {
        "namespace": "superset",
        "statefulsets": ["superset-postgresql", "superset-redis-master"],
        "deployments": ["superset", "superset-worker"],
    },
    "monitoring": {
        "namespace": "monitoring",
        "statefulsets": ["prometheus-prometheus-kube-prometheus-prometheus"],
        "deployments": [
            "prometheus-grafana",
            "prometheus-kube-prometheus-operator",
            "prometheus-kube-state-metrics",
        ],
    },
}


def prepare_kubeconfig() -> None:
    if not KUBE_CONFIG_SOURCE or not KUBECONFIG:
        return

    source = Path(KUBE_CONFIG_SOURCE).joinpath("config")
    target = Path(KUBECONFIG)
    if not source.exists():
        return

    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)

    if KUBE_CONFIG_REWRITE_LOCAL_API != "true":
        return

    config = target.read_text(encoding="utf-8")
    config = config.replace("https://127.0.0.1:", f"https://{KUBE_LOCAL_API_HOST}:")
    config = config.replace("https://localhost:", f"https://{KUBE_LOCAL_API_HOST}:")
    target.write_text(config, encoding="utf-8")


def run_kubectl(args: list[str], context: str | None, timeout: int = 20) -> subprocess.CompletedProcess[str]:
    command = ["kubectl"]
    if context:
        command.extend(["--context", context])
    command.extend(args)
    return subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)


def result_output(result: subprocess.CompletedProcess[str]) -> str:
    return "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)


def platform_file(*parts: str) -> str:
    return str(ETL_PLATFORM_ROOT.joinpath(*parts))


def kubectl_step(
    args: list[str],
    context: str | None,
    output: list[str],
    timeout: int = 60,
    ok_codes: set[int] | None = None,
) -> bool:
    result = run_kubectl(args, context, timeout)
    ok = result.returncode in (ok_codes or {0})
    rendered = result_output(result)
    prefix = "$ kubectl " + " ".join(args)
    output.append(prefix if not rendered else f"{prefix}\n{rendered}")
    return ok


def scale_kind(kind: str, namespace: str, names: list[str], replicas: int, context: str | None, output: list[str]) -> bool:
    ok = True
    for name in names:
        ok = kubectl_step(["scale", kind, name, f"--replicas={replicas}", "-n", namespace], context, output) and ok
    return ok


def wait_kind(kind: str, namespace: str, names: list[str], context: str | None, output: list[str], timeout: str = "180s") -> bool:
    ok = True
    for name in names:
        ok = kubectl_step(["rollout", "status", f"{kind}/{name}", "-n", namespace, f"--timeout={timeout}"], context, output, timeout=240) and ok
    return ok


def apply_file(path: str, context: str | None, output: list[str]) -> bool:
    return kubectl_step(["apply", "-f", path], context, output, timeout=120)


def ensure_minio_bucket(context: str | None, output: list[str]) -> bool:
    return kubectl_step(
        [
            "exec",
            "-n",
            "minio",
            "deploy/minio",
            "--",
            "bash",
            "-c",
            "mc alias set local http://localhost:9000 admin password --quiet && mc mb local/iceberg-data --ignore-existing",
        ],
        context,
        output,
        timeout=120,
    )


def sync_minio_creds_for_nessie(context: str | None, output: list[str]) -> bool:
    get_secret = run_kubectl(["get", "secret", "minio", "-n", "minio", "-o", "json"], context)
    if get_secret.returncode != 0:
        output.append(result_output(get_secret) or "MinIO secret not found.")
        return False

    secret = json.loads(get_secret.stdout)
    secret["metadata"]["name"] = "minio-creds"
    secret["metadata"]["namespace"] = "nessie"
    for key in ["annotations", "creationTimestamp", "resourceVersion", "uid", "managedFields"]:
        secret["metadata"].pop(key, None)

    apply = subprocess.run(
        ["kubectl", *(["--context", context] if context else []), "apply", "-f", "-"],
        input=json.dumps(secret),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    output.append("$ kubectl apply -f - # sync minio-creds into nessie\n" + result_output(apply))
    return apply.returncode == 0


def apply_flink_sql_config(context: str | None, output: list[str]) -> bool:
    sql_path = platform_file("flink", "sql", "k8s_logs_to_iceberg.sql")
    create = subprocess.run(
        [
            "kubectl",
            *(["--context", context] if context else []),
            "create",
            "configmap",
            "flink-k8s-logs-sql",
            f"--from-file=k8s_logs_to_iceberg.sql={sql_path}",
            "-n",
            "flink",
            "--dry-run=client",
            "-o",
            "yaml",
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if create.returncode != 0:
        output.append(result_output(create))
        return False

    apply = subprocess.run(
        ["kubectl", *(["--context", context] if context else []), "apply", "-f", "-"],
        input=create.stdout,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    output.append("$ kubectl create configmap flink-k8s-logs-sql ... | kubectl apply -f -\n" + result_output(apply))
    return apply.returncode == 0


def ensure_platform_root(output: list[str]) -> bool:
    if ETL_PLATFORM_ROOT.exists():
        return True
    output.append(f"etl-platform checkout not found at {ETL_PLATFORM_ROOT}")
    return False


def start_component(component_id: str, context: str | None) -> tuple[int, str]:
    output = [f"Admin control start: {component_id}"]
    if not ensure_platform_root(output):
        return 2, "\n\n".join(output)

    ok = True
    if component_id == "kafka":
        ok = apply_file(platform_file("kafka", "kafka.yaml"), context, output) and ok
        ok = apply_file(platform_file("kafka", "kafka-ui.yaml"), context, output) and ok
        ok = wait_kind("statefulset", "kafka", ["kafka"], context, output) and ok
        ok = wait_kind("deployment", "kafka", ["kafka-ui"], context, output) and ok
    elif component_id == "vector":
        ok = apply_file(platform_file("vector", "vector.yaml"), context, output) and ok
        ok = wait_kind("daemonset", "vector", ["vector"], context, output) and ok
    elif component_id == "flink":
        ok = apply_flink_sql_config(context, output) and ok
        kubectl_step(["delete", "job", "flink-k8s-logs-sql-runner", "-n", "flink", "--ignore-not-found"], context, output)
        ok = apply_file(platform_file("flink", "flink.yaml"), context, output) and ok
        ok = wait_kind("deployment", "flink", ["flink-jobmanager", "flink-taskmanager"], context, output) and ok
        kubectl_step(["wait", "--for=condition=complete", "job/flink-k8s-logs-sql-runner", "-n", "flink", "--timeout=180s"], context, output, timeout=220)
    elif component_id == "sample-data":
        kubectl_step(["delete", "sparkapplication", "iceberg-nessie-restore", "-n", "spark", "--ignore-not-found"], context, output)
        ok = apply_file(platform_file("spark", "init-data-job.yaml"), context, output) and ok
    else:
        resources = COMPONENT_RESOURCES.get(component_id)
        if not resources:
            output.append(f"Unsupported admin component: {component_id}")
            return 2, "\n\n".join(output)

        namespace = resources["namespace"]
        ok = scale_kind("statefulset", namespace, resources.get("statefulsets", []), 1, context, output) and ok
        ok = scale_kind("deployment", namespace, resources.get("deployments", []), 1, context, output) and ok

        if component_id == "minio":
            ok = wait_kind("deployment", "minio", ["minio"], context, output) and ok
            ok = ensure_minio_bucket(context, output) and ok
            ok = sync_minio_creds_for_nessie(context, output) and ok
        elif component_id == "nessie":
            ok = ensure_minio_bucket(context, output) and ok
            ok = sync_minio_creds_for_nessie(context, output) and ok

        ok = wait_kind("statefulset", namespace, resources.get("statefulsets", []), context, output) and ok
        ok = wait_kind("deployment", namespace, resources.get("deployments", []), context, output) and ok

    return (0 if ok else 1), "\n\n".join(output)


def stop_component(component_id: str, context: str | None) -> tuple[int, str]:
    output = [f"Admin control stop: {component_id}"]
    ok = True
    if component_id == "vector":
        ok = kubectl_step(["delete", "daemonset", "vector", "-n", "vector", "--ignore-not-found"], context, output, timeout=120) and ok
    elif component_id == "flink":
        kubectl_step(["delete", "job", "flink-k8s-logs-sql-runner", "-n", "flink", "--ignore-not-found"], context, output)
        ok = scale_kind("deployment", "flink", ["flink-jobmanager", "flink-taskmanager"], 0, context, output) and ok
    elif component_id == "sample-data":
        ok = kubectl_step(["delete", "sparkapplication", "iceberg-nessie-restore", "-n", "spark", "--ignore-not-found"], context, output) and ok
    elif component_id == "kafka":
        ok = scale_kind("deployment", "kafka", ["kafka-ui"], 0, context, output) and ok
        ok = scale_kind("statefulset", "kafka", ["kafka"], 0, context, output) and ok
    else:
        resources = COMPONENT_RESOURCES.get(component_id)
        if not resources:
            output.append(f"Unsupported admin component: {component_id}")
            return 2, "\n\n".join(output)
        namespace = resources["namespace"]
        ok = scale_kind("deployment", namespace, resources.get("deployments", []), 0, context, output) and ok
        ok = scale_kind("statefulset", namespace, resources.get("statefulsets", []), 0, context, output) and ok
    return (0 if ok else 1), "\n\n".join(output)


def pod_ready(container_statuses: list[dict]) -> str:
    ready = sum(1 for status in container_statuses if status.get("ready"))
    total = len(container_statuses)
    return f"{ready}/{total}" if total else "0/0"


def pod_restarts(container_statuses: list[dict]) -> int:
    return sum(int(status.get("restartCount", 0)) for status in container_statuses)


def pod_is_ready(pod: dict) -> bool:
    ready, total = pod["ready"].split("/")
    return pod["phase"] == "Running" and ready == total


def pod_row(item: dict) -> dict:
    statuses = item.get("status", {}).get("containerStatuses", [])
    return {
        "name": item.get("metadata", {}).get("name", ""),
        "phase": item.get("status", {}).get("phase", "Unknown"),
        "ready": pod_ready(statuses),
        "restarts": pod_restarts(statuses),
    }


def matches_component(component_id: str, pod_name: str) -> bool:
    terms = COMPONENT_MATCHES.get(component_id, [component_id])
    normalized = pod_name.lower()
    return any(term in normalized for term in terms)


def spark_application_status(context: str | None) -> dict | None:
    result = run_kubectl(["get", "sparkapplication", "iceberg-nessie-restore", "-n", "spark", "-o", "json"], context)
    if result.returncode != 0:
        return None

    application = json.loads(result.stdout)
    state = application.get("status", {}).get("applicationState", {}).get("state", "UNKNOWN")
    if state in {"COMPLETED", "RUNNING", "SUBMITTED", "SUCCEEDING"}:
        status = "healthy"
    elif state in {"FAILED", "FAILING"}:
        status = "degraded"
    elif state in {"PENDING", "SUBMISSION_FAILED"}:
        status = "paused"
    else:
        status = "offline"

    return {
        "name": application.get("metadata", {}).get("name", "iceberg-nessie-restore"),
        "state": state,
        "status": status,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/components/"):
            self.handle_api(parsed)
            return
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/components/"):
            self.handle_api(parsed)
            return
        self.send_json(404, {"error": "Unknown API route"})

    def handle_api(self, parsed) -> None:
        parts = [unquote(part) for part in parsed.path.strip("/").split("/")]
        if len(parts) != 4 or parts[0] != "api" or parts[1] != "components":
            self.send_json(404, {"error": "Unknown API route"})
            return

        component_id = parts[2]
        action = parts[3]
        query = parse_qs(parsed.query)
        namespace = query.get("namespace", [""])[0]
        context = query.get("context", [""])[0] or None

        if action == "command":
            self.handle_command(component_id)
            return

        if not namespace:
            self.send_json(400, {"error": "namespace is required"})
            return

        if action == "status":
            self.handle_status(component_id, namespace, context)
        elif action == "logs":
            pod = query.get("pod", [""])[0]
            tail = query.get("tail", ["160"])[0]
            self.handle_logs(namespace, context, pod, tail)
        else:
            self.send_json(404, {"error": "Unknown component action"})

    def read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if not length:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def handle_command(self, component_id: str) -> None:
        try:
            body = self.read_json_body()
        except json.JSONDecodeError:
            self.send_json(400, {"error": "Invalid JSON body"})
            return

        command_name = body.get("command", "")
        if command_name not in ALLOWED_COMMANDS:
            self.send_json(400, {"error": "command must be one of: start, stop, status"})
            return

        try:
            context = body.get("context") or None
            if command_name == "start":
                return_code, output = start_component(component_id, context)
            elif command_name == "stop":
                return_code, output = stop_component(component_id, context)
            else:
                return_code, output = 0, "Status is measured by the /status endpoint."
        except subprocess.TimeoutExpired as error:
            self.send_json(504, {"error": f"{command_name} timed out", "stdout": error.stdout or "", "stderr": error.stderr or ""})
            return

        self.send_json(
            200 if return_code == 0 else 502,
            {
                "component": component_id,
                "command": command_name,
                "returnCode": return_code,
                "output": output,
            },
        )

    def handle_status(self, component_id: str, namespace: str, context: str | None) -> None:
        result = run_kubectl(["get", "pods", "-n", namespace, "-o", "json"], context)
        if result.returncode != 0:
            self.send_json(502, {"error": result.stderr.strip() or result.stdout.strip()})
            return

        payload = json.loads(result.stdout)
        pods = [pod_row(item) for item in payload.get("items", []) if matches_component(component_id, item.get("metadata", {}).get("name", ""))]
        if not pods and component_id in {"airflow", "superset", "monitoring"}:
            pods = [pod_row(item) for item in payload.get("items", [])]

        spark_application = spark_application_status(context) if component_id == "sample-data" else None
        active_pods = [pod for pod in pods if pod["phase"] != "Succeeded"]
        failed = any(pod["phase"] == "Failed" for pod in active_pods)
        ready = sum(1 for pod in active_pods if pod_is_ready(pod))
        status = "offline"
        if failed:
            status = "degraded"
        elif pods and not active_pods:
            status = "healthy"
        elif active_pods and ready == len(active_pods):
            status = "healthy"
        elif active_pods and ready > 0:
            status = "degraded"
        elif active_pods:
            status = "paused"

        if spark_application:
            status = spark_application["status"]

        response = {"component": component_id, "namespace": namespace, "status": status, "pods": pods}
        if spark_application:
            response["sparkApplication"] = spark_application

        self.send_json(200, response)

    def handle_logs(self, namespace: str, context: str | None, pod: str, tail: str) -> None:
        if not pod:
            self.send_json(400, {"error": "pod is required"})
            return

        tail = tail if tail.isdigit() else "160"
        result = run_kubectl(["logs", "-n", namespace, pod, "--all-containers=true", f"--tail={tail}"], context)
        if result.returncode != 0:
            self.send_json(502, {"error": result.stderr.strip() or result.stdout.strip()})
            return
        self.send_json(200, {"pod": pod, "logs": result.stdout})


if __name__ == "__main__":
    prepare_kubeconfig()
    server = ThreadingHTTPServer((BIND_HOST, PORT), Handler)
    print(f"Serving status console on http://{BIND_HOST}:{PORT}/index.html")
    server.serve_forever()
