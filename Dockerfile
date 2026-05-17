FROM python:3.12-slim

ARG TARGETARCH
ARG KUBECTL_VERSION=v1.33.0
ARG HELM_VERSION=v3.17.3

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      bash \
      ca-certificates \
      curl \
      docker.io \
      gawk \
      jq \
      tar \
      gzip \
    && rm -rf /var/lib/apt/lists/*

RUN set -eux; \
    case "${TARGETARCH:-amd64}" in \
      amd64) arch="amd64"; helm_arch="amd64" ;; \
      arm64) arch="arm64"; helm_arch="arm64" ;; \
      *) echo "unsupported arch: ${TARGETARCH:-unknown}" >&2; exit 1 ;; \
    esac; \
    curl -fsSL "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${arch}/kubectl" -o /usr/local/bin/kubectl; \
    chmod +x /usr/local/bin/kubectl; \
    curl -fsSL "https://get.helm.sh/helm-${HELM_VERSION}-linux-${helm_arch}.tar.gz" -o /tmp/helm.tgz; \
    tar -xzf /tmp/helm.tgz -C /tmp; \
    mv "/tmp/linux-${helm_arch}/helm" /usr/local/bin/helm; \
    chmod +x /usr/local/bin/helm; \
    rm -rf /tmp/helm.tgz "/tmp/linux-${helm_arch}"

WORKDIR /app
COPY index.html styles.css app.js server.py README.md docker-entrypoint.sh ./
RUN chmod +x /app/docker-entrypoint.sh

ENV BIND_HOST=0.0.0.0
ENV PORT=8765
ENV ETL_PLATFORM_ROOT=/workspace/etl-platform
ENV KUBECONFIG=/root/.kube/config

EXPOSE 8765

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["python", "server.py"]
