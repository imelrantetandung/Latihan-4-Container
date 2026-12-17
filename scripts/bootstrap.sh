#!/bin/bash
set -Eeuo pipefail

# cloud-init berjalan sekali. Pada setiap boot, ambil versi UserData terbaru
# dari IMDSv2, termasuk setelah pembaruan stack menghentikan dan memulai EC2.
if [[ ${1:-} != deploy ]]; then
    cat > /usr/local/sbin/rakbaca-boot <<'BOOT'
#!/bin/bash
set -Eeuo pipefail
umask 077
meta=http://169.254.169.254/latest
token=$(curl -fsS --retry 5 -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 120' "$meta/api/token")
header="X-aws-ec2-metadata-token: $token"
curl -fsS --retry 5 -H "$header" "$meta/user-data" -o /run/rakbaca-deploy.sh
ip=$(curl -fsS --retry 5 -H "$header" "$meta/meta-data/public-ipv4")
[[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
umask 022
exec bash /run/rakbaca-deploy.sh deploy "$ip"
BOOT
    chmod 0755 /usr/local/sbin/rakbaca-boot
    cat > /etc/systemd/system/rakbaca.service <<'UNIT'
[Unit]
Description=Deploy RakBaca on Minikube
Wants=network-online.target
After=network-online.target cloud-final.service docker.service
StartLimitIntervalSec=1800
StartLimitBurst=3

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/rakbaca-boot
RemainAfterExit=yes
Restart=on-failure
RestartSec=30
TimeoutStartSec=20min
StandardOutput=journal+console
StandardError=journal+console

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
    systemctl enable --now --no-block rakbaca.service
    exit 0
fi

ip=$2
echo "Menyiapkan RakBaca di $ip"
if ! command -v docker >/dev/null; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o Acquire::Retries=4 update
    apt-get -o DPkg::Lock::Timeout=180 -o Acquire::Retries=4 install -y docker.io ca-certificates
fi
systemctl enable --now docker
usermod -aG docker ubuntu

version=v1.39.0
checksum=b738496da01be06bbaf80c688f57ce25acd3849fbb518155f3a88e03ef555aa4
if ! echo "$checksum  /usr/local/bin/minikube" | sha256sum -c --status; then
    curl -fLSs --retry 5 "https://github.com/kubernetes/minikube/releases/download/$version/minikube-linux-amd64" -o /run/minikube
    echo "$checksum  /run/minikube" | sha256sum -c -
    install -m 0755 /run/minikube /usr/local/bin/minikube
    rm -f /run/minikube
fi

cd /home/ubuntu
mini() { runuser -u ubuntu -- /usr/local/bin/minikube "$@"; }
kube() { mini kubectl -- "$@"; }
mini start --driver=docker --cpus=2 --memory=2700mb \
    --ports=0.0.0.0:80:30080 --ports=0.0.0.0:443:30443

trap 'kube get pods,pvc,svc -o wide; kube get events --sort-by=.metadata.creationTimestamp | tail -20' ERR
sed "s/__PUBLIC_IP__/$ip/g" <<'MANIFESTS' | kube apply -f -
__MANIFESTS__
MANIFESTS
kube rollout status deployment/rakbaca --timeout=240s
kube rollout status deployment/caddy --timeout=240s
kube get pods,pvc,svc -o wide
echo "RakBaca aktif. Memeriksa sertifikat untuk $ip"
for attempt in {1..60}; do
    if reply=$(curl --connect-timeout 3 --max-time 5 -fsS --connect-to "$ip:443:127.0.0.1:443" "https://$ip/health") && [[ $reply == OK ]]; then
        echo "HTTPS siap di https://$ip"
        exit 0
    fi
    echo "Menunggu HTTPS ($attempt/60)"
    sleep 5
done
kube logs deployment/caddy --tail=30
exit 1
