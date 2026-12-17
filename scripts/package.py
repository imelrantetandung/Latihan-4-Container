"""Buat template CloudFormation tanpa mengirim kredensial ke EC2."""
import base64
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def render(image, revision):
    if not re.fullmatch(r"docker\.io/[a-z0-9][a-z0-9_-]*/rakbaca@sha256:[0-9a-f]{64}", image):
        raise ValueError("Gunakan digest image publik Docker Hub untuk rakbaca")
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("SHA commit tidak valid")
    manifests = "\n---\n".join(read(f"k8s/{name}.yaml").rstrip() for name in ("rakbaca", "https"))
    manifests = manifests.replace("__APP_IMAGE__", image).replace("__REVISION__", revision)
    script = read("scripts/bootstrap.sh").replace("__MANIFESTS__", manifests)
    payload = script.encode("utf-8")
    if len(payload) > 16384:
        raise ValueError("UserData EC2 melebihi 16 KiB")
    template = read("infra/ec2.yaml").replace("__USER_DATA__", base64.b64encode(payload).decode("ascii"))
    return template, script


if __name__ == "__main__":
    template, script = render(*sys.argv[1:])
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    (build / "ec2.yaml").write_text(template, encoding="utf-8", newline="\n")
    (build / "user-data.sh").write_text(script, encoding="utf-8", newline="\n")
    print(f"UserData EC2 berukuran {len(script.encode('utf-8'))} byte")
