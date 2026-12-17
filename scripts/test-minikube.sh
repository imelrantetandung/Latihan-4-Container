#!/usr/bin/env bash
set -Eeuo pipefail

# Hanya untuk runner GitHub sementara. Jangan ajukan sertifikat publik saat CI.
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
mkdir -p build
curl -fLsS --retry 4 https://github.com/kubernetes/minikube/releases/download/v1.39.0/minikube-linux-amd64 -o build/minikube
echo 'b738496da01be06bbaf80c688f57ce25acd3849fbb518155f3a88e03ef555aa4  build/minikube' | sha256sum -c -
chmod +x build/minikube
build/minikube start --driver=docker --cpus=2 --memory=2700mb \
    --ports=127.0.0.1:8080:30080 --ports=127.0.0.1:8443:30443
build/minikube image load rakbaca:test
kube() { build/minikube kubectl -- "$@"; }
diagnostics() {
    kube get pods,svc,pvc -o wide || true
    kube get events --sort-by=.metadata.creationTimestamp | tail -30 || true
    kube logs deployment/caddy --tail=30 || true
    kube logs deployment/rakbaca --all-containers --tail=30 || true
}
trap diagnostics ERR

sed -e 's|__APP_IMAGE__|rakbaca:test|g' -e "s/__REVISION__/$GITHUB_SHA/g" k8s/rakbaca.yaml > build/rakbaca.yaml
sed -e 's/__PUBLIC_IP__/127.0.0.1/g' -e "s/__REVISION__/$GITHUB_SHA/g" \
    -e '/^        tls {$/,/^        }$/c\        tls internal' k8s/https.yaml > build/https.yaml
kube apply -f build/rakbaca.yaml -f build/https.yaml
kube rollout status deployment/rakbaca --timeout=180s
kube rollout status deployment/caddy --timeout=180s
kube exec deployment/caddy -- cat /data/caddy/pki/authorities/local/root.crt > build/ca.pem
web() {
    curl -fsS --max-time 10 --cacert build/ca.pem --connect-to 127.0.0.1:443:127.0.0.1:8443 "$@"
}
web --retry 6 --retry-all-errors --retry-delay 3 -c build/cookies https://127.0.0.1/api/buku | jq -e 'length > 0'
web -b build/cookies -H 'Content-Type: application/json' -d '{"buku_id":1,"nama_peminjam":"Tes CI"}' https://127.0.0.1/api/pinjam
kube rollout restart deployment/rakbaca
kube rollout status deployment/rakbaca --timeout=120s
web --retry 6 --retry-all-errors --retry-delay 2 -b build/cookies https://127.0.0.1/api/peminjaman | jq -e '.[0].nama_peminjam == "Tes CI"'
kube get pods,svc,pvc -o wide
echo "Minikube, HTTPS lokal dan persistensi SQLite berhasil diuji." >> "$GITHUB_STEP_SUMMARY"
