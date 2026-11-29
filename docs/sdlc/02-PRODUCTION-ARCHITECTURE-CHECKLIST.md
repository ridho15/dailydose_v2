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

## Status Daily Dose Pilates (29 November 2026)

Dinilai dari isi repo. Hal yang ada di luar repo (pengaturan hosting, CDN, server) belum diverifikasi.

| Kata kunci | Status | Bukti | Gap / tindak lanjut |
|---|---|---|---|
| PITR | Sebagian | Binlog ROW, retensi 3 hari (`docker-compose.yml`: `--binlog-expire-logs-seconds=259200`); backup harian `mysqldump` (`docs/PANDUAN_OPERASIONAL_PRODUKSI.md` bagian Backup) | Binlog dan backup ada di server yang sama dengan DB; prosedur replay binlog belum tertulis dan belum diuji |
| LTR | Belum | Backup harian dihapus setelah 30 hari (`find ... -mtime +30 -delete`) di `/var/backups` server yang sama | Salinan offsite terenkripsi dengan retensi bulanan/tahunan |
| Failover | Belum | Satu server; API wajib satu instance (penjadwal dan sesi WhatsApp tertaut di memori, `docs/DEPLOY.md`) | Server/DB cadangan dan prosedur pindah |
| Redundancy | Belum | MySQL tunggal, API tunggal | Replika DB; bila API ingin lebih dari satu instance, penjadwal dan sesi WhatsApp perlu dipisah dulu |
| Fault Tolerant | Sebagian | Tabel tambahan opsional (`bacaOpsional`) tidak menjatuhkan aplikasi; kegagalan WhatsApp/notifikasi tidak menggagalkan transaksi; tiap job penjadwal terisolasi | Server tunggal tetap titik gagal tunggal |
| IaC | Sebagian | `Dockerfile`, `docker-compose.yml`, `docker-compose.staging.yml`, `infra/` | Provisioning server, firewall, DNS belum dalam kode |
| CI/CD | Ada | `.github/workflows/ci.yml` (typecheck, tes, OpenAPI drift, migrasi, seed, Playwright), `.github/workflows/deploy.yml` (tes, build image ke GHCR, deploy) | Prosedur rollback belum tertulis; status hijau pipeline terakhir belum diverifikasi |
| Observability | Sebagian | Endpoint health (`apps/api/src/health`), status penjadwal di halaman Kesehatan Sistem, audit log | Log terpusat, metrik, dan alert ke petugas |
| Containerization | Ada | `Dockerfile` multi-stage `node:24-bookworm-slim`, berjalan sebagai user non-root `dailydose` (`USER dailydose`) | - |
| Secret Management | Sebagian | Rahasia di env server dan GitHub Secrets; repo hanya berisi `.env*.example` berisi placeholder; sesi WhatsApp dienkripsi (`WA_SESSION_KEY`) | Secret store/vault dan prosedur rotasi |
| DR plan | Sebagian | Prosedur backup dan restore (`docs/PANDUAN_OPERASIONAL_PRODUKSI.md`, `docs/HANDOFF.md`) | RTO/RPO, langkah saat server hilang, penanggung jawab |
| DR Exercise | Belum | Tidak ada catatan latihan restore | Latihan restore pertama, catat waktu dan hasilnya |
| WAF | Belum diverifikasi | Tidak ada konfigurasi WAF di repo | Pastikan WAF aktif di CDN/reverse proxy domain produksi |
| Anti Malware | Sebagian | Bukti bayar dipindai ClamAV di produksi (`apps/api/src/packages/proof-providers.ts`) dan dicek jenis berkasnya dari magic bytes | Pemindaian unggahan lain (nota pengeluaran, selfie, bukti koreksi) belum diverifikasi |
| Security Test | Sebagian | Tes otorisasi default-deny semua rute (`apps/api/src/identity/route-access.spec.ts`), tes rute Petugas Check-in, checklist SEC-01..SEC-10 | Audit dependensi/SAST belum ada di CI; uji penetrasi belum ada |
| Zero Trust | Sebagian | Semua rute wajib sesi kecuali `@Public()`; kapabilitas dicek per cabang di server; cookie sesi HttpOnly | Akses SSH/DB minimum dan tercatat; MFA untuk Super Owner/Owner belum ada |

## Prioritas yang disarankan

1. **DR Exercise + LTR**: salin backup harian ke lokasi lain (offsite, terenkripsi), lalu lakukan satu latihan restore ke server kosong dan catat waktunya. Ini yang paling murah dan paling besar dampaknya bila server hilang.
2. **PITR**: kirim binlog ke lokasi yang sama dengan backup, tulis prosedur replay, dan uji sekali.
3. **Observability**: alert bila health check gagal atau job penjadwal gagal berturut-turut.
4. **Security Test**: tambahkan audit dependensi ke CI.
5. **WAF**: pastikan aktif di depan domain produksi.
