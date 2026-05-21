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
- `etl-platform/manage-project.sh` must be present and executable.
- A local Kubernetes cluster must already be configured for the platform.
- A kubeconfig must be available to the admin console container.
- Docker daemon access is required because `manage-project.sh` may build or inspect local images.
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

DOCKER_SOCKET_HOST_PATH=<path-to-host-docker-socket>
DOCKER_SOCKET_CONTAINER_PATH=<path-for-docker-socket-inside-container>
```

For a sibling checkout layout, `ETL_PLATFORM_HOST_PATH` commonly points to the neighboring `etl-platform` directory. Keep that choice in `.env`, not in tracked source files.

These variables are specifically about connecting the admin console to the main platform:

- `ETL_PLATFORM_HOST_PATH`: the host checkout of `etl-platform`
- `ETL_PLATFORM_CONTAINER_PATH`: where that checkout is mounted inside the admin container
- `ETL_PLATFORM_ROOT`: set by Compose from `ETL_PLATFORM_CONTAINER_PATH`; used by `server.py` when it calls `./manage-project.sh`
- `KUBE_CONFIG_HOST_PATH`: where the host kubeconfig directory lives
- `KUBE_CONFIG_CONTAINER_SOURCE`: read-only mount of the host kubeconfig directory
- `KUBE_CONFIG_CONTAINER_PATH`: writable kubeconfig copy used by `kubectl` in the container
- `KUBE_CONFIG_REWRITE_LOCAL_API`: whether to rewrite host-local API server addresses for container access
- `KUBE_LOCAL_API_HOST`: replacement host used for local Kubernetes API access from the container
- `DOCKER_SOCKET_HOST_PATH`: host Docker socket used by the main platform script
- `DOCKER_SOCKET_CONTAINER_PATH`: Docker socket path exposed inside the admin container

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
- the configured Docker socket so `manage-project.sh` can use Docker when needed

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
- Completed Job Pods with phase `Succeeded` are shown in detail output but are excluded from health scoring.
- Status values are `healthy`, `degraded`, `paused`, `offline`, and `unknown`.
- Component rows are grouped by the `manage-project.sh start` stage order.
- Clicking a component row expands an inline detail panel.
- The detail panel shows namespace, Pod count, ready count, measured status, matching Pods, and recent logs.
- `상태 조회` refreshes Pod status.
- `로그 조회` reads recent logs with `kubectl logs --all-containers`.
- `시작` runs `./manage-project.sh start <component>` inside the mounted platform checkout.
- `중지` runs `./manage-project.sh stop <component>` after browser confirmation.
- `stop` delegates to the main platform script and may clean runtime resources according to that script's behavior.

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

## Troubleshooting

If the page loads but status, logs, start, or stop fails, check the platform connection first:

```bash
docker compose exec admin-console test -x "$ETL_PLATFORM_ROOT/manage-project.sh"
docker compose exec admin-console kubectl config current-context
docker compose exec admin-console kubectl get pods -A
```

If `kubectl` cannot reach the cluster from inside the container, review:

- `KUBE_CONFIG_HOST_PATH`
- `KUBE_CONFIG_CONTAINER_SOURCE`
- `KUBE_CONFIG_CONTAINER_PATH`
- `KUBE_CONFIG_REWRITE_LOCAL_API`
- `KUBE_LOCAL_API_HOST`

If `manage-project.sh` cannot run, review:

- `ETL_PLATFORM_HOST_PATH`
- `ETL_PLATFORM_CONTAINER_PATH`
- whether the mounted checkout is the real `etl-platform` repository
- whether `manage-project.sh doctor` passes in the main platform repository

## Files

- `index.html`: UI shell and templates
- `styles.css`: responsive console layout
- `app.js`: browser state, status refresh, detail panels, command calls
- `server.py`: static server, kubeconfig preparation, and local API for `kubectl` and `manage-project.sh`
- `Dockerfile`: container image with Python, kubectl, helm, Docker CLI, and shell tools
- `docker-compose.yml`: container runtime wired to `.env`
- `.env.example`: environment variable template for linking this console to `etl-platform`
