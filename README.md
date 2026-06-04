# ETL Platform Admin Console

Browser-first admin console for the local `etl-platform` Kubernetes runtime.

## Preview

![ETL Platform Admin Console first screen](./docs/admin-console-home.png)

## Critical Dependency

This repository is a strongly coupled sub-project of `etl-platform`.

It is not a standalone simulator, not an alternative deployment system, and not useful without the main `etl-platform` repository and its Kubernetes runtime. The UI, status checks, logs, start actions, and stop actions all assume that the real platform exists and is managed by `etl-platform/manage-project.sh`.

If `etl-platform` is missing, not provisioned, or not reachable from the configured kube context, this console can only serve static HTML. It cannot create the platform by itself, and most controls will fail.

The intended relationship is:

```text
etl-platform
  owns Kubernetes manifests, Helm charts, custom images, data setup, and manage-project.sh

etl-platform-admin-console
  provides a browser control surface that calls kubectl and manage-project.sh against etl-platform
```

## What This Console Controls

The console follows the same component model and startup order as `etl-platform/manage-project.sh`:

```text
Stage 0   KEDA
Stage 1   MinIO
Stage 1.5 Kafka and Kafka UI
Stage 1.6 Vector log shipper
Stage 2   Nessie and Spark Operator
Stage 2.5 Hive Metastore
Stage 3   Trino and Spark Thrift Server
Stage 3.6 Flink Kafka-to-Iceberg bridge
Stage 4   Airflow and Superset
Stage 5   Sample data and DB links
Stage 6   Monitoring
```

The local platform itself is still owned by `etl-platform`. Use that repository for first-time bootstrap and full validation:

```bash
./manage-project.sh doctor
./manage-project.sh bootstrap
./manage-project.sh provision --yes --no-cache
./manage-project.sh status
./manage-project.sh validate
```

Use this admin console after the main platform repository exists and the local Kubernetes context can reach it.

## Required Environment

- The main `etl-platform` repository must exist on the host.
- A local Kubernetes cluster must already be configured for the platform.
- A kubeconfig must be available to the admin console container.
- The platform must already be provisioned by the main repository before this console can safely start components.
- For OrbStack-style local Kubernetes, kubeconfig API URLs that point at `127.0.0.1` or `localhost` must be rewritten to a container-reachable host such as `k8s.orb.local`.

## Configuration Model

All machine-specific paths are intentionally kept out of source code.

The admin console must be connected to `etl-platform` through environment variables. In Docker mode, those values are usually stored in a local `.env` file. This `.env` file is ignored by git and should describe the relationship between this sub-project, the main platform checkout, and the host kubeconfig.

Start from the template:

```bash
cp .env.example .env
```

Then fill the required values for your machine:

```dotenv
ADMIN_BIND_HOST=0.0.0.0
ADMIN_PORT=8765

ETL_PLATFORM_HOST_PATH=<path-to-etl-platform-on-host>
ETL_PLATFORM_CONTAINER_PATH=<path-for-etl-platform-inside-container>

KUBE_CONFIG_HOST_PATH=<path-to-host-kubeconfig-directory>
KUBE_CONFIG_CONTAINER_SOURCE=<read-only-kubeconfig-directory-inside-container>
KUBE_CONFIG_CONTAINER_PATH=<writable-kubeconfig-file-inside-container>
KUBE_CONFIG_REWRITE_LOCAL_API=true
KUBE_LOCAL_API_HOST=k8s.orb.local
```

For a sibling checkout layout, `ETL_PLATFORM_HOST_PATH` commonly points to the neighboring `etl-platform` directory. Keep that choice in `.env`, not in tracked source files.

These variables are specifically about connecting the admin console to the main platform:

- `ETL_PLATFORM_HOST_PATH`: the host checkout of `etl-platform`
- `ETL_PLATFORM_CONTAINER_PATH`: where that checkout is mounted inside the admin container
- `ETL_PLATFORM_ROOT`: set by Compose from `ETL_PLATFORM_CONTAINER_PATH`; used by `server.py` to read platform manifests and SQL files
- `KUBE_CONFIG_HOST_PATH`: where the host kubeconfig directory lives
- `KUBE_CONFIG_CONTAINER_SOURCE`: read-only mount of the host kubeconfig directory
- `KUBE_CONFIG_CONTAINER_PATH`: writable kubeconfig copy used by `kubectl` in the container
- `KUBE_CONFIG_REWRITE_LOCAL_API`: whether to rewrite host-local API server addresses for container access
- `KUBE_LOCAL_API_HOST`: replacement host used for local Kubernetes API access from the container

## Run With Docker

Docker Compose is the normal way to run this project.

```bash
docker compose up --build -d
```

Open:

[http://127.0.0.1:8765/index.html](http://127.0.0.1:8765/index.html)

Check the container:

```bash
docker compose ps
```

Stop it:

```bash
docker compose down
```

Docker Compose mounts:

- the main `etl-platform` checkout at the configured container path
- the host kubeconfig directory at the configured read-only container source path

## Local Debug Mode

Local Python execution is only for quick debugging. It is not the default run path.

```bash
export ETL_PLATFORM_ROOT=<path-to-etl-platform>
python3 server.py
```

Open:

[http://127.0.0.1:8765/index.html](http://127.0.0.1:8765/index.html)

## Current Behavior

- The page serves a static UI plus local API from `server.py`.
- Browser state such as namespaces and global values is stored in `localStorage`.
- Component status is measured by the server using `kubectl get pods`.
- Start and stop actions use admin-console's own `kubectl` control adapter instead of calling `etl-platform/manage-project.sh`.
- The control adapter can scale existing platform workloads, apply selected kubectl-managed manifests such as Kafka, Vector, and Flink, ensure the MinIO `iceberg-data` bucket, and sync MinIO credentials for Nessie.
- The control adapter does not bootstrap Helm repositories, install CRDs, rebuild local images, run full validation, or replace `manage-project.sh provision`.
- Completed Job Pods with phase `Succeeded` are shown in detail output but are excluded from health scoring.
- Status values are `healthy`, `degraded`, `paused`, `offline`, and `unknown`.
- Component rows are grouped by the main platform startup stage order.
- Clicking a component row expands an inline detail panel.
- The detail panel shows namespace, Pod count, ready count, measured status, matching Pods, and recent logs.
- `상태 조회` refreshes Pod status.
- `로그 조회` reads recent logs with `kubectl logs --all-containers`.
- `시작` performs a component-specific admin start through `kubectl`.
- `중지` performs a component-specific admin stop through `kubectl` after browser confirmation.

## Component Control Scope

The admin console intentionally exposes lightweight day-2 local controls only:

```text
keda            scale KEDA deployments
minio           scale MinIO and ensure iceberg-data bucket
kafka           apply Kafka manifests and wait for broker/UI
vector          apply Vector manifest and wait for DaemonSet
nessie          ensure MinIO bucket/secret and scale Nessie
spark           scale Spark Operator and Spark Thrift Server
hive-metastore  scale Hive Metastore
trino           scale Trino
flink           sync SQL ConfigMap, apply Flink manifests, submit SQL runner
airflow         scale Airflow DB/Redis and app deployments
superset        scale Superset DB/Redis and app deployments
monitoring      scale Prometheus/Grafana workloads
```

These controls assume the main platform has already been deployed. If required images, Helm releases, namespaces, RBAC, CRDs, or chart-managed resources are missing, run the appropriate command in the main `etl-platform` repository first.


## Troubleshooting

If the page loads but status, logs, start, or stop fails, check the platform connection first:

```bash
docker compose exec admin-console kubectl config current-context
docker compose exec admin-console kubectl get pods -A
```

If `kubectl` cannot reach the cluster from inside the container, review:

- `KUBE_CONFIG_HOST_PATH`
- `KUBE_CONFIG_CONTAINER_SOURCE`
- `KUBE_CONFIG_CONTAINER_PATH`
- `KUBE_CONFIG_REWRITE_LOCAL_API`
- `KUBE_LOCAL_API_HOST`

If component start fails because resources or images are missing, review:

- `ETL_PLATFORM_HOST_PATH`
- `ETL_PLATFORM_CONTAINER_PATH`
- whether the mounted checkout is the real `etl-platform` repository
- whether `manage-project.sh doctor`, `bootstrap`, `provision`, or `rebuild-images` should be run in the main platform repository

## Files

- `index.html`: UI shell and templates
- `styles.css`: responsive console layout
- `app.js`: browser state, status refresh, detail panels, command calls
- `server.py`: static server, kubeconfig preparation, and local API for admin `kubectl` controls
- `Dockerfile`: container image with Python, kubectl, helm, and shell tools
- `docker-compose.yml`: container runtime wired to `.env`
- `.env.example`: environment variable template for linking this console to `etl-platform`
