# Runbook Disaster Recovery (DR) Daily Dose Pilates

Bagian dari aturan 14 (PITR, LTR, DR plan, DR Exercise). Skrip ada di `scripts/ops/`.

## Target

| Ukuran | Target usulan | Dasar |
|---|---|---|
| RPO (data maksimum yang boleh hilang) | 1 jam | Binlog dikirim ke offsite tiap jam |
| RTO (waktu maksimum sampai layanan pulih) | 4 jam | Server baru + restore + replay binlog + uji singkat |

Target ini usulan dan perlu disetujui pemilik. Bila RPO harus lebih kecil, kirim binlog lebih sering
(mis. tiap 15 menit).

## Komponen

| Skrip | Fungsi | Jadwal |
|---|---|---|
| `backup-offsite.sh full` | Dump penuh terenkripsi (AES-256) ke `daily/`, salinan bulanan ke `monthly/` tiap tanggal 1 | Harian 02.17 WIB |
| `backup-offsite.sh binlog` | Binlog tertutup ke `binlog/` (bahan PITR) | Tiap jam |
| `uji-restore.sh` | Latihan DR: pulihkan backup terbaru ke MySQL sementara, ukur waktu, hitung isi tabel | Tiap 3 bulan, dan setelah perubahan skema besar |
| `pulih-titik-waktu.sh` | PITR: backup penuh + replay binlog sampai detik tertentu, hasilnya berkas dump | Saat insiden |

Retensi offsite diatur di bucket (lifecycle rule), bukan di skrip: `daily/` dan `binlog/` 35 hari,
`monthly/` 3 tahun (LTR). Salinan lokal di server dihapus setelah 7 hari.

## Pemasangan di server produksi (sekali)

1. Buat bucket S3-kompatibel di penyedia/lokasi lain dari server produksi (mis. Cloudflare R2, Wasabi,
   AWS S3). Aktifkan lifecycle rule di atas. Buat kunci akses yang hanya boleh menulis dan membaca bucket ini.
2. Buat `/etc/dailydose/backup.env` (pemilik root, `chmod 600`):
   ```
   BACKUP_S3_BUCKET=<nama bucket>
   BACKUP_S3_ENDPOINT=<endpoint S3 penyedia, kosongkan untuk AWS>
   AWS_ACCESS_KEY_ID=<kunci akses>
   AWS_SECRET_ACCESS_KEY=<rahasia akses>
   AWS_DEFAULT_REGION=auto
   BACKUP_PASSPHRASE=<openssl rand -base64 48>
   ```
   Simpan juga `BACKUP_PASSPHRASE` di pengelola kata sandi pemilik. Tanpa kunci ini backup tidak bisa dibuka.
3. Jalankan sekali dari folder repo di server, lalu pastikan berkas muncul di bucket:
   ```
   scripts/ops/backup-offsite.sh full
   scripts/ops/backup-offsite.sh binlog
   ```
4. Pasang cron root (`crontab -e`), sesuaikan folder repo:
   ```
   17 19 * * * cd /opt/dailydose && scripts/ops/backup-offsite.sh full   >> /var/log/dailydose-backup.log 2>&1
   7  *  * * * cd /opt/dailydose && scripts/ops/backup-offsite.sh binlog >> /var/log/dailydose-backup.log 2>&1
   ```
   (19.17 UTC = 02.17 WIB.) Retensi binlog di MySQL 3 hari (`docker-compose.yml`) memberi ruang bila
   pengiriman sempat gagal beberapa jam.
5. Jalankan `scripts/ops/uji-restore.sh` dan isi baris pertama Catatan latihan di bawah.

## Prosedur pemulihan

### A. Server hilang/rusak (restore penuh)

1. Siapkan server baru, pasang Docker, clone repo, salin `.env.production` dan `/etc/dailydose/backup.env`
   dari pengelola kata sandi.
2. `docker compose up -d mysql`, tunggu sehat.
3. Pulihkan ke titik waktu terakhir yang tersedia:
   `scripts/ops/pulih-titik-waktu.sh "<sekarang UTC>"`. Hasilnya `/var/backups/dailydose/pitr/pulih_<waktu>.sql.gz`.
4. Impor: `gunzip < <berkas> | docker compose exec -T mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'`.
5. `docker compose up -d`, cek halaman login, Beranda owner, dan satu pembelian terakhir yang diketahui.
6. Arahkan DNS ke server baru. Catat waktu mulai dan selesai (RTO aktual).

### B. Data terhapus/rusak karena kesalahan (PITR)

1. Tentukan titik waktu **sebelum** kejadian dalam UTC (dari audit log atau laporan staf).
2. `scripts/ops/pulih-titik-waktu.sh "YYYY-MM-DD HH:MM:SS"`. Periksa hitungan tabel yang dicetak.
3. Bila hanya sebagian data yang rusak, ambil baris yang dibutuhkan dari berkas hasil (impor ke database
   terpisah, salin barisnya). Bila seluruh database harus dikembalikan: hentikan aplikasi
   (`docker compose stop app`), backup dulu keadaan sekarang (`backup-offsite.sh full`), lalu impor berkas hasil.
4. Transaksi setelah titik waktu tidak ikut kembali: catat dan input ulang secara manual.

## Catatan latihan (DR Exercise)

| Tanggal | Lingkungan | Backup | Hasil | Waktu pulih | Catatan |
|---|---|---|---|---|---|
| 30 Nov 2026 | Uji (MySQL 8.4 dengan konfigurasi binlog/GTID produksi, S3 tiruan) | Dump harian + 5 binlog | Berhasil: restore penuh; PITR ke detik sebelum penghapusan mengembalikan data yang terhapus; kunci salah ditolak | 11 detik (data uji kecil) | Ditemukan dan diperbaiki: image `mysql:8.4` tidak memuat `mysqlbinlog` (replay memakai `percona/percona-server:8.4.11-12`). Belum dijalankan dengan data dan server produksi. |
