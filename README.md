# RakBaca · Latihan 4 Container

RakBaca adalah aplikasi peminjaman buku berbasis Node.js 24, Express, dan SQLite. Pengunjung bisa mencari buku, meminjam, melihat riwayat pinjaman aktif per sesi, dan mengembalikan buku.

[![GitHub Actions](https://github.com/imelrantetandung/Latihan-4-Container/actions/workflows/deploy.yaml/badge.svg)](https://github.com/imelrantetandung/Latihan-4-Container/actions/workflows/deploy.yaml)

## Menjalankan deployment

1. Buat repository **public** bernama `rakbaca` di [Docker Hub](https://hub.docker.com/repositories). Buat [personal access token](https://app.docker.com/settings/personal-access-tokens) dengan izin **Read & Write**.
2. Masukkan konfigurasi berikut di **Settings → Secrets and variables → Actions** pada repository GitHub. Pisahkan tab [Variables](https://github.com/imelrantetandung/Latihan-4-Container/settings/variables/actions) dan [Secrets](https://github.com/imelrantetandung/Latihan-4-Container/settings/secrets/actions). Simpan token dan kunci hanya di Secrets.

| Jenis | Nama | Nilai |
| --- | --- | --- |
| Variable | `DOCKERHUB_USERNAME` | Username Docker Hub huruf kecil, tanpa nama repository |
| Secret | `DOCKERHUB_TOKEN` | Token Docker Hub dengan izin menulis image |
| Variable | `AWS_REGION` | Opsional, bawaan `us-east-1` |
| Variable | `AUTO_DEPLOY` | Isi `true` jika setiap push ke `main` harus menerapkan perubahan ke AWS |

3. Pilih **satu** cara untuk menghubungkan AWS.
   - **AWS Academy Learner Lab** — Jalankan lab, buka AWS Details, lalu tampilkan kredensial AWS CLI. Salin nilai masing-masing ke tiga repository secrets bernama `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, dan `AWS_SESSION_TOKEN`. Perbarui ketiganya jika sesi kedaluwarsa. Gunakan region yang diizinkan lab.
   - **AWS dengan OIDC** — Isi variable `AWS_ROLE_ARN` dengan ARN role yang mempercayai [GitHub OIDC](https://github.com/aws-actions/configure-aws-credentials#oidc). Batasi trust ke `repo:imelrantetandung/Latihan-4-Container:ref:refs/heads/main` dan audience `sts.amazonaws.com`. Kosongkan ketiga secret AWS di atas.
4. Buka [Actions → RakBaca](https://github.com/imelrantetandung/Latihan-4-Container/actions/workflows/deploy.yaml), pilih **Run workflow**, pilih branch **main**, biarkan opsi **Hanya unggah image** tidak dicentang, lalu klik **Run workflow**. AWS harus mengizinkan operasi CloudFormation dan EC2 untuk membuat serta memperbarui stack, membaca AMI dan subnet, serta mengelola instance, disk dan security group. Region harus memiliki VPC default dengan subnet publik.
5. Tunggu job **deploy** berhasil. Di **Summary**, buka tautan **Buka RakBaca**. URL berbentuk `https://IP-PUBLIK/`. Workflow memeriksa kepercayaan sertifikat, versi commit di `/health`, data `/api/buku`, dan pengalihan HTTP ke HTTPS.

Jika hanya Docker Hub yang siap, centang **Hanya unggah image** saat menjalankan workflow. Push biasa tanpa `AUTO_DEPLOY=true` hanya menjalankan pengujian dan menyimpan image sebagai artefak `rakbaca-image` selama tujuh hari. Hasil **build** yang hijau hanya membuktikan pengujian di runner. Untuk membuktikan deployment publik, lihat hasil **deploy** dan buka tautan HTTPS.

## Cara kerja

```mermaid
flowchart LR
  A[GitHub Actions] -->|build dan push| D[Docker Hub]
  A -->|CloudFormation| E[EC2 Ubuntu]
  E -->|startup| M[Minikube]
  M -->|pull dengan digest| D
  P[Browser] -->|80 dan 443| C[Caddy di Minikube]
  C <-->|ACME HTTP-01| L[Let's Encrypt]
  C --> S[Service RakBaca]
  S --> R[Pod Node.js]
  R --> B[(PVC SQLite)]
```

- [Workflow](.github/workflows/deploy.yaml) menguji aplikasi, membangun image Linux, dan menjalankan uji Minikube pada runner sementara. HTTPS pengujian menggunakan CA internal. Workflow meminjam buku dan memeriksa ulang datanya sesudah pod dibuat kembali. [Contoh hasil pengujian Minikube](https://github.com/imelrantetandung/Latihan-4-Container/actions/runs/50073952890/job/154376527191) tersedia di log langkah uji Minikube.
- [Dockerfile](app/Dockerfile) menjalankan Node.js sebagai pengguna non-root. Untuk deployment, image dikirim dengan tag SHA commit dan ditarik menggunakan digest SHA-256 dari Docker Hub. Data lokal, `node_modules` dan kunci akses tidak disertakan.
- [Template CloudFormation](infra/ec2.yaml) membuat satu EC2 Ubuntu 24.04 `t3.medium`, disk gp3 30 GiB, dan security group untuk TCP 80 dan 443. Port SSH dan API Kubernetes tidak dibuka ke publik.
- [Pembuat paket](scripts/package.py) mengisi image dan revisi di YAML, lalu menyematkannya dalam UserData. [Skrip startup](scripts/bootstrap.sh) mengambil IP publik melalui IMDSv2, menginstal Docker dan Minikube, lalu menerapkan manifes. Token GitHub, Docker Hub, dan AWS tetap di runner.
- [Manifes aplikasi](k8s/rakbaca.yaml) memakai satu replika, strategi `Recreate`, Service internal, pemeriksaan `/health`, dan PVC untuk SQLite. Endpoint penambahan buku memerlukan `ADMIN_KEY` dan dinonaktifkan secara bawaan.
- [Manifes HTTPS](k8s/https.yaml) menghubungkan port 80 dan 443 EC2 ke NodePort 30080 dan 30443. Caddy mengajukan dan memperbarui [sertifikat IP publik Let's Encrypt dengan profil shortlived](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability/). Sertifikat dan kunci disimpan di PVC terpisah. Tidak perlu domain.

## Menjalankan secara lokal

Gunakan Node.js 24. Dari direktori utama jalankan perintah berikut, lalu buka [localhost:3000](http://localhost:3000).

```sh
npm ci --prefix app
npm test --prefix app
npm start --prefix app
```

Dengan Docker yang menggunakan Linux containers, alternatifnya jalankan perintah berikut.

```sh
docker build -t rakbaca:test app
docker run --rm -p 127.0.0.1:3000:3000 -v rakbaca-data:/data rakbaca:test
```

Untuk memakai artefak GitHub Actions, ekstrak ZIP, jalankan `docker load -i rakbaca.tar.gz`, lalu jalankan perintah `docker run` di atas.

## Verifikasi dan pemecahan masalah

| Gejala | Pemeriksaan |
| --- | --- |
| Job deploy dilewati | Jalankan workflow manual dari main dan pastikan opsi khusus unggah image tidak dicentang. |
| Docker Hub menolak push atau pull | Cek username, izin token, dan visibilitas public repository `rakbaca`. |
| AWS mengembalikan ExpiredToken | Mulai ulang lab jika diperlukan, perbarui tiga secret sesi AWS, lalu jalankan ulang job yang gagal. |
| Stack gagal dibuat | Buka CloudFormation → `rakbaca-minikube` → Events. Periksa izin, kuota, region, dan subnet publik. |
| HTTPS belum aktif | Buka EC2 → Instances → pilih instance → Actions → Monitor and troubleshoot → Get system log. Periksa log Minikube, status pod, PVC, dan log Caddy. Pastikan trafik internet TCP 80 dan 443 bisa masuk. |

Untuk dokumentasi tugas, simpan tautan YAML GitHub, tag image Docker Hub, ringkasan job deploy, EC2 yang sedang berjalan, status pod pada system log, dan tangkapan layar aplikasi beserta informasi sertifikat. Hindari menampilkan kredensial.

## Biaya dan penyimpanan

EC2, disk, serta IPv4 publik dapat memakai kredit atau menimbulkan biaya. [Pembaruan UserData](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ec2-instance.html#cfn-ec2-instance-userdata) dapat memulai ulang EC2. Aplikasi berhenti sementara dan alamat IP publik bisa berubah. Gunakan URL terbaru di Summary. Bila menyalakan kembali EC2 secara manual, cek alamat IPv4 publik di konsol EC2.

PVC bertahan ketika pod diganti di node yang sama. Data SQLite dan sertifikat tersimpan pada disk instance. **Menghapus stack akan menghapus disk dan data tersebut.** Setelah demonstrasi, simpan data yang masih diperlukan, nonaktifkan `AUTO_DEPLOY`, lalu pilih **CloudFormation → rakbaca-minikube → Delete** di region yang digunakan. Periksa bahwa penghapusan selesai, termasuk bila proses deployment tadi gagal.
