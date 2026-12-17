#!/usr/bin/env bash
set -Eeuo pipefail

stack=rakbaca-minikube
export AWS_PAGER=""
: "${GITHUB_SHA:?SHA commit belum tersedia}"
: "${IMAGE:?Digest image belum tersedia}"
: "${GITHUB_STEP_SUMMARY:?Lokasi ringkasan belum tersedia}"

python3 scripts/package.py "$IMAGE" "$GITHUB_SHA"
bash -n build/user-data.sh
aws cloudformation validate-template --template-body file://build/ec2.yaml >/dev/null

# Pertahankan AMI dan subnet stack lama agar pembaruan aplikasi tidak
# mengganti instance dan menghapus volume SQLite.
params=()
if info=$(aws cloudformation describe-stacks --stack-name "$stack" --output json 2>&1); then
    jq -e '.Stacks[0].Outputs[] | select(.OutputKey=="InstanceId")' <<< "$info" >/dev/null ||
        { echo "Cek status stack $stack di CloudFormation sebelum melanjutkan."; exit 1; }
elif [[ $info == *"does not exist"* ]]; then
    subnet=$(aws ec2 describe-subnets --filters Name=default-for-az,Values=true \
        Name=map-public-ip-on-launch,Values=true Name=state,Values=available \
        --query 'sort_by(Subnets, &AvailabilityZone)[0]' --output json)
    vpc_id=$(jq -er '.VpcId // empty' <<< "$subnet") ||
        { echo "Subnet publik VPC default tidak tersedia di region ini."; exit 1; }
    subnet_id=$(jq -er '.SubnetId' <<< "$subnet")
    ami=$(aws ec2 describe-images --owners 099720109477 --filters \
        'Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*' \
        Name=state,Values=available --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
    [[ $ami == ami-* ]] || { echo "AMI Ubuntu 24.04 tidak ditemukan."; exit 1; }
    params=(--parameter-overrides "VpcId=$vpc_id" "SubnetId=$subnet_id" "UbuntuAmi=$ami")
else
    echo "$info" >&2
    exit 1
fi

aws cloudformation deploy --stack-name "$stack" --template-file build/ec2.yaml \
    --no-fail-on-empty-changeset "${params[@]}"
instance=$(aws cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue | [0]" --output text)
describe() {
    aws ec2 describe-instances --instance-ids "$instance" --output text \
        --query "Reservations[0].Instances[0].$1"
}
if [[ $(describe State.Name) == stopped ]]; then
    aws ec2 start-instances --instance-ids "$instance"
fi
aws ec2 wait instance-running --instance-ids "$instance"
ip=$(describe PublicIpAddress)
[[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "EC2 tidak memiliki IP publik."; exit 1; }
echo "EC2 $instance aktif. Menunggu Minikube dan sertifikat untuk $ip."
{
    echo "## RakBaca"
    echo "Stack \`$stack\` · EC2 \`$instance\` · IP \`$ip\`"
    echo
    echo "Image \`$IMAGE\`"
} >> "$GITHUB_STEP_SUMMARY"

# curl memeriksa rantai kepercayaan dan kecocokan IP pada sertifikat.
for attempt in {1..90}; do
    if body=$(curl --connect-timeout 4 --max-time 8 -fsS -D build/headers "https://$ip/health") &&
        [[ $body == OK ]] && grep -Eiq "^x-rakbaca-revision: ${GITHUB_SHA}[[:space:]]*$" build/headers; then
        curl -fsS --max-time 10 "https://$ip/api/buku" | jq -e 'type == "array" and length > 0' >/dev/null
        redirect=$(curl -sS --max-time 10 -o /dev/null -w '%{redirect_url}' "http://$ip/")
        [[ $redirect == "https://$ip/" ]] || { echo "Pengalihan HTTPS gagal."; exit 1; }
        echo "### [Buka RakBaca](https://$ip/) · [Health](https://$ip/health)" >> "$GITHUB_STEP_SUMMARY"
        echo "HTTPS, revisi, katalog, dan redirect HTTP berhasil diverifikasi di https://$ip/"
        exit 0
    fi
    echo "Menunggu deployment ($attempt/90)"
    sleep 12
done
echo "HTTPS atau revisi belum siap. Cek EC2 > Monitor and troubleshoot > Get system log."
aws ec2 get-console-output --latest --instance-id "$instance" --query Output --output text | tail -80 || true
exit 1
