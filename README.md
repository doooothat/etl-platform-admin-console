# ETL Platform Admin Console

Browser-first admin console for the local `etl-platform` Kubernetes runtime.

This project is not a standalone simulator. It requires the original local Kubernetes environment from `/Users/smylere/work/etl-platform` to exist and be reachable. The console reads and controls that platform through `kubectl` and `manage-project.sh`.

## Required Environment

- Local Kubernetes cluster already configured for `etl-platform` workloads
- A valid kubeconfig, usually `~/.kube/config`
- The original platform repository at `../etl-platform`
- `../etl-platform/manage-project.sh`
- Docker daemon access when using Docker Compose, because `manage-project.sh` may build or inspect local images
- OrbStack-style local API server is supported; Docker mode rewrites kubeconfig API server URLs from `127.0.0.1` or `localhost` to `k8s.orb.local`

If the original K8s runtime or kubeconfig is missing, the UI can load, but status, logs, start, and stop actions will fail.

## Run Locally

```bash
python3 server.py
```

Open [http://127.0.0.1:8765/index.html](http://127.0.0.1:8765/index.html).

## Run With Docker

```bash
docker compose up --build
```

Docker Compose mounts:

- `../etl-platform` at `/workspace/etl-platform`
- `~/.kube` at `/host-kube`
- `/var/run/docker.sock` for Docker calls from `manage-project.sh`

Inside the container:

- `ETL_PLATFORM_ROOT=/workspace/etl-platform`
- `KUBECONFIG=/root/.kube/config`
- `docker-entrypoint.sh` copies `/host-kube/config` into `/root/.kube/config`
- Local kube API URLs are rewritten to `k8s.orb.local`

## Current Behavior

- The page serves a static UI plus local API from `server.py`.
- Browser state such as namespaces and global values is stored in `localStorage`.
- Component status is not manually edited. It is measured by the server using `kubectl get pods`.
- Status values are `healthy`, `degraded`, `paused`, `offline`, and `unknown`.
- Component rows are grouped by the `manage-project.sh start` stage order.
- Clicking a component row expands an inline detail panel.
- The detail panel shows namespace, Pod count, ready count, measured status, matching Pods, and recent logs.
- `상태 조회` refreshes Pod status.
- `로그 조회` reads recent logs with `kubectl logs --all-containers`.
- `시작` runs `./manage-project.sh start <component>`.
- `중지` runs `./manage-project.sh stop <component>` after browser confirmation.
- `stop` can clean PVCs because it delegates to the original platform script.

## Component Command Mapping

Most console components map directly to `manage-project.sh` component names:

```text
keda -> keda
minio -> minio
kafka -> kafka
vector -> vector
nessie -> nessie
spark -> spark
hive-metastore -> hive-metastore
trino -> trino
flink -> flink
airflow -> airflow
superset -> superset
monitoring -> monitoring
```

Temporary coarse mappings:

```text
spark-thrift -> spark
sample-data -> spark
```

Those should become dedicated actions later if the platform script exposes narrower commands.

## Files

- `index.html`: UI shell and templates
- `styles.css`: responsive console layout
- `app.js`: browser state, status refresh, detail panels, command calls
- `server.py`: static server plus local API for `kubectl` and `manage-project.sh`
- `Dockerfile`: container image with Python, kubectl, helm, Docker CLI, and shell tools
- `docker-compose.yml`: local container runtime with kubeconfig and platform repository mounts
- `docker-entrypoint.sh`: kubeconfig copy and local API host rewrite
