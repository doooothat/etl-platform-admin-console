#!/usr/bin/env bash
set -euo pipefail

mkdir -p /root/.kube

if [[ -f /host-kube/config ]]; then
  cp /host-kube/config /root/.kube/config
  sed -i \
    -e 's#https://127\.0\.0\.1:#https://k8s.orb.local:#g' \
    -e 's#https://localhost:#https://k8s.orb.local:#g' \
    /root/.kube/config
fi

exec "$@"
