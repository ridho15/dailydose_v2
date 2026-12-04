# Checklist Arsitektur Produksi (Aturan 14)

Setiap desain SaaS / PaaS / sistem IT enterprise, dan setiap perubahan infrastruktur, wajib menjawab 16 kata
kunci di bawah ini. Status hanya boleh **Ada** bila ada buktinya (berkas, konfigurasi, atau catatan uji);
selain itu **Sebagian**, **Belum**, atau **Belum diverifikasi**. Perbarui tabel status setiap kali kondisinya
berubah, dengan tanggal dan buktinya.

## Arti dan kriteria minimum

| Kata kunci | Arti singkat | Kriteria minimum agar dianggap terpenuhi |
|---|---|---|
| PITR (Point-in-Time Recovery) | Memulihkan database ke detik tertentu sebelum kejadian | Backup penuh + binlog yang disimpan terpisah dari server DB; prosedur replay tertulis; RPO tercatat |
| LTR (Long-Term Retention) | Menyimpan backup jangka panjang | Backup bulanan/tahunan di lokasi lain (offsite), terenkripsi, dengan masa simpan yang ditetapkan |
| Failover | Pindah otomatis/cepat ke cadangan saat komponen utama mati | Cadangan siap pakai untuk DB dan aplikasi, prosedur pindah tertulis, waktu pindah terukur |
| Redundancy | Tidak ada komponen tunggal yang bila mati menghentikan layanan | Minimal 2 instance untuk komponen kritis, atau alasan tertulis kenapa satu cukup |
| Fault Tolerant | Sistem tetap jalan (mungkin terbatas) saat sebagian gagal | Kegagalan layanan pendukung (WA, email, storage, OCR) tidak menggagalkan transaksi utama; ada uji untuk itu |
| IaC (Infrastructure as Code) | Infrastruktur didefinisikan dalam kode yang di-versioning | Server, jaringan, DNS, firewall, dan container bisa dibuat ulang dari repo |
| CI/CD | Tes dan deploy otomatis | Setiap perubahan dites otomatis; deploy dari pipeline, bukan manual; bisa rollback |
| Observability | Bisa melihat kondisi sistem dari luar | Health check, log terpusat, metrik, dan alert ke orang yang bertugas |
| Containerization | Aplikasi dikemas dalam container | Image dibangun dari Dockerfile di repo, berjalan sebagai user non-root |
| Secret Management | Rahasia (password, token, kunci) dikelola aman | Tidak ada rahasia di kode; disimpan di secret store atau env server; ada prosedur rotasi |
| DR plan (Disaster Recovery) | Rencana pemulihan saat bencana (server hilang, data rusak) | RTO dan RPO tertulis, langkah pemulihan, siapa melakukan apa, kontak darurat |
| DR Exercise | Latihan menjalankan DR plan | Latihan restore minimal tiap 3-6 bulan, hasil dan waktu tercatat, temuan ditindaklanjuti |
| WAF (Web Application Firewall) | Menyaring serangan web sebelum sampai ke aplikasi | WAF aktif di depan domain publik (mis. di CDN/reverse proxy) dengan aturan yang tercatat |
| Anti Malware | Memeriksa berkas berbahaya | Semua berkas unggahan pengguna dipindai sebelum disimpan/dibuka staf |
| Security Test | Pengujian keamanan | Tes otorisasi otomatis, audit dependensi/SAST di CI, dan uji penetrasi berkala |
| Zero Trust | Tidak ada akses yang dipercaya otomatis | Setiap permintaan diautentikasi dan diotorisasi; akses server/DB minimum dan tercatat; MFA untuk akun berhak tinggi |

## Status Daily Dose Pilates (diperbarui 30 November 2026)

Dinilai dari isi repo. Hal yang ada di luar repo (pengaturan hosting, CDN, server) belum diverifikasi.

| Kata kunci | Status | Bukti | Gap / tindak lanjut |
|---|---|---|---|
| PITR | Sebagian | Binlog ROW + GTID, retensi 3 hari (`docker-compose.yml`); `scripts/ops/backup-offsite.sh binlog` mengirim binlog terenkripsi ke offsite; `scripts/ops/pulih-titik-waktu.sh` teruji 30 Nov 2026 di lingkungan uji (mengembalikan data ke detik sebelum penghapusan) | Pasang cron dan bucket di server produksi; RPO = jarak pengiriman binlog (usulan 1 jam) |
| LTR | Sebagian | `backup-offsite.sh full` menyalin dump terenkripsi ke `daily/` dan, tiap tanggal 1, ke `monthly/`; retensi lewat lifecycle bucket (35 hari / 3 tahun), lihat `docs/sdlc/03-DR-RUNBOOK.md` | Bucket offsite dan cron belum dipasang di produksi |
| Failover | Belum | Satu server; API wajib satu instance (penjadwal dan sesi WhatsApp tertaut di memori, `docs/DEPLOY.md`) | Server/DB cadangan dan prosedur pindah |
| Redundancy | Belum | MySQL tunggal, API tunggal | Replika DB; bila API ingin lebih dari satu instance, penjadwal dan sesi WhatsApp perlu dipisah dulu |
| Fault Tolerant | Sebagian | Tabel tambahan opsional (`bacaOpsional`) tidak menjatuhkan aplikasi; kegagalan WhatsApp/notifikasi tidak menggagalkan transaksi; tiap job penjadwal terisolasi | Server tunggal tetap titik gagal tunggal |
| IaC | Sebagian | `Dockerfile`, `docker-compose.yml`, `docker-compose.staging.yml`, `infra/` | Provisioning server, firewall, DNS belum dalam kode |
| CI/CD | Ada | `.github/workflows/ci.yml` (typecheck, tes, OpenAPI drift, migrasi, seed, Playwright), `.github/workflows/deploy.yml` (tes, build image ke GHCR, deploy) | Prosedur rollback belum tertulis; status hijau pipeline terakhir belum diverifikasi |
| Observability | Sebagian | Health (`apps/api/src/health`), status penjadwal di Kesehatan Sistem, audit log; job penjadwal gagal 3x berturut-turut memberi tahu Super Owner (aplikasi + WhatsApp); `.github/workflows/pantau-produksi.yml` mengecek web dan API produksi tiap 30 menit | Log terpusat dan metrik; pemantau produksi belum dijalankan dari GitHub (belum diverifikasi) |
| Containerization | Ada | `Dockerfile` multi-stage `node:24-bookworm-slim`, berjalan sebagai user non-root `dailydose` (`USER dailydose`) | - |
| Secret Management | Sebagian | Rahasia di env server dan GitHub Secrets; repo hanya berisi `.env*.example` berisi placeholder; sesi WhatsApp dienkripsi (`WA_SESSION_KEY`) | Secret store/vault dan prosedur rotasi |
| DR plan | Sebagian | `docs/sdlc/03-DR-RUNBOOK.md`: RPO 1 jam / RTO 4 jam (usulan), prosedur restore penuh dan PITR, langkah pemasangan | Target RPO/RTO perlu disetujui pemilik; penanggung jawab dan kontak darurat belum diisi |
| DR Exercise | Sebagian | `scripts/ops/uji-restore.sh`; latihan pertama 30 Nov 2026 di lingkungan uji tercatat di runbook (menemukan dan memperbaiki `mysqlbinlog` yang tidak ada di image MySQL) | Latihan dengan backup produksi sungguhan belum dilakukan |
| WAF | Belum diverifikasi | Tidak ada konfigurasi WAF di repo | Pastikan WAF aktif di CDN/reverse proxy domain produksi |
| Anti Malware | Sebagian | Bukti bayar dipindai ClamAV di produksi (`apps/api/src/packages/proof-providers.ts`) dan dicek jenis berkasnya dari magic bytes | Pemindaian unggahan lain (nota pengeluaran, selfie, bukti koreksi) belum diverifikasi |
| Security Test | Sebagian | Tes otorisasi default-deny (`apps/api/src/identity/route-access.spec.ts`), tes rute Petugas Check-in, checklist SEC-01..SEC-10; `pnpm audit --prod --audit-level=high` di CI dan deploy (30 Nov 2026: 0 high, 0 critical, 5 moderate) | SAST dan uji penetrasi belum ada |
| Zero Trust | Sebagian | Semua rute wajib sesi kecuali `@Public()`; kapabilitas dicek per cabang di server; cookie sesi HttpOnly | Akses SSH/DB minimum dan tercatat; MFA untuk Super Owner/Owner belum ada |

## Prioritas yang disarankan

1. **Pasang backup offsite di server produksi** (bucket, `/etc/dailydose/backup.env`, cron) sesuai
   `docs/sdlc/03-DR-RUNBOOK.md`, lalu jalankan `scripts/ops/uji-restore.sh` dengan backup produksi dan catat hasilnya.
2. **Jalankan pemantau produksi** sekali lewat Actions > Pantau produksi > Run workflow, pastikan hijau.
3. **WAF**: pastikan aktif di depan domain produksi.
4. **Zero Trust**: MFA untuk Super Owner/Owner, akses SSH/DB minimum.
5. **Failover/Redundancy**: replika DB; pisahkan penjadwal dan sesi WhatsApp bila API ingin lebih dari satu instance.
