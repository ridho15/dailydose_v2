# QA/UAT: Honor ditransfer mengurangi Kas payroll simpanan dan Dana aktual

Rencana dan Delta-PRD: `docs/sdlc/plans/2026-11-30-honor-ditransfer-kas-dana.md`, disetujui 30 November 2026.

| Butir | Nilai |
| :--- | :--- |
| Commit yang diuji | `e3c99a0b` (kode aplikasi). Spec Playwright, tes modal, dan dokumen ini menyusul di commit berikutnya; kode aplikasi tidak berubah lagi. |
| Stack nyata | MySQL 8.4.13 (Docker, skema `prisma db push`, seed `SEED_PROFILE=minimal`), API `dist/main.js` hasil `nest build`, web `next dev` port 32120, Chromium `/opt/pw-browsers/chromium` |
| Penguji | Claude (penulis kode). **Belum ada peninjau independen.** Ini fitur uang, jadi tinjauan pihak lain wajib sebelum DITERIMA PENUH. |

## Data uji yang dilacak (QA-13..QA-16)

Data uji: instruktur Devi mengajar dua kelas, masing-masing 1 jam dengan check-in terverifikasi.
- Green Garden: 10 Nov, tarif Rp200.000/jam.
- Orange Groves PIK 2: 12 Nov, tarif Rp150.000/jam.

Sumber independen untuk nominal yang diharapkan adalah tarif × jam, yaitu Rp200.000 dan Rp150.000. Transfer dicatat lewat UI dengan tanggal 30 November 2026.

| Jalur | Green Garden | PIK 2 | Total | Bukti |
| :--- | ---: | ---: | ---: | :--- |
| Hitungan sistem `GET /instructor-payouts` (`perCabang`) | 200.000 | 150.000 | 350.000 | spec: `expect(devi.perCabang)` |
| DB `pembayaran_honor` | – | – | 350.000, `dibayarPada` 2026-11-30 05:00:00.000 | `SELECT` di bawah |
| DB `pembayaran_honor_cabang` | 200.000 | 150.000 | 350.000 (2 baris) | `SELECT` di bawah |
| API `finance/owner-month` honorDitransferRp (selisih sesudah − sebelum) | 200.000 | 150.000 | 350.000 | spec: loop per cabang |
| Layar beranda Owner, kolom Honor ditransfer | Rp 200.000 | Rp 150.000 | Rp 350.000 | `docs/sdlc/qa/2026-11-30-honor-ditransfer-beranda-owner.png` |
| Layar, Dana aktual (omzet 1.730.000 − 200.000) | Rp 1.530.000 | −Rp 150.000 | Rp 1.380.000 | screenshot yang sama |
| Layar, Laba (tidak berubah) | Rp 1.730.000 | Rp 0 | Rp 1.730.000 | screenshot dan `expect(c.profitRp).toBe(a.profitRp)` |

```text
$ docker exec dd-e2e-mysql mysql ... -e "select ... from pembayaran_honor; select ... from pembayaran_honor_cabang ..."
10000000-...-000000000003  2026-11  350000  2026-11-30 05:00:00.000
Daily Dose Green Garden          200000  2026-11-30 05:00:00.000  2026-11
Daily Dose Orange Groves PIK 2   150000  2026-11-30 05:00:00.000  2026-11
```

**Catatan data uji.** Kas payroll simpanan bernilai negatif (−Rp 350.000) karena DB uji tidak punya modal paket terjual (masuk Rp 0). Ini sifat data uji, bukan cacat.

## Bagian A: QA teknis

| Test ID | Skenario | Status | Bukti | Commit | Terverifikasi oleh |
| :--- | :--- | :---: | :--- | :--- | :--- |
| QA-03 | Klik simpan berulang / pesan tunggal | [x] | Simpan diblokir saat `sibuk`; tes vitest "galat server ..." memeriksa `getAllByRole('alert')` = 1 untuk 4 galat berturut-turut | e3c99a0b | Claude, 30 Nov 2026 |
| QA-04 | Confirm Modal: Esc + kunci loading | [x] | Vitest `pembayaran-honor-modal.test.tsx`: Esc menutup modal; saat menyimpan Esc diabaikan (dicek setelah animasi keluar 800 ms), klik simpan kedua tidak mengirim ulang (1 panggilan), input tanggal nonaktif. Kontrol negatif: `busy` dan pengecekan `sibuk` di `onClose` dihapus → tes gagal; dipulihkan → lulus | e3c99a0b + tes | Claude, 30 Nov 2026 |
| QA-06 | RBAC | [x] | Jest: Admin tanpa `finance:export` ditolak FORBIDDEN (`pembayaran-honor.service.spec`); Owner satu cabang hanya menjumlah cabangnya (`ringkasan-keuangan.service.spec` "Owner satu cabang ...", filter `branchId in ['mk']`) | e3c99a0b | Claude, 30 Nov 2026 |
| QA-07 | 401 | [x] | Vitest: 401 → "Sesi Anda berakhir. Masuk lagi, lalu ulangi pencatatan." | e3c99a0b | Claude, 30 Nov 2026 |
| QA-08 | Zero data-loss DB | [x] | Hanya `CREATE TABLE pembayaran_honor_cabang` (aditif). `pembayaran_honor` tidak diubah. SQL DEPLOY.md sama dengan `prisma migrate diff` | e3c99a0b | Claude, 30 Nov 2026 |
| QA-09 | Input tak sah ditolak 422 | [x] | Jest: `2026-12-02` FUTURE, `2026-10-31` BEFORE_PERIOD, `2026-11-31` dan `30/11/2026` INVALID. Playwright: POST nyata `tanggalTransfer=2026-12-01` → 422 | e3c99a0b | Claude, 30 Nov 2026 |
| QA-13 | Persistensi | [x] | Playwright: simpan → baca ulang API → baca DB → muat ulang halaman, nilai sama | e3c99a0b | Claude, 30 Nov 2026 |
| QA-14 | Rekonsiliasi total | [x] | Σ rincian = jumlahRp (DB dan jest). Total Honor ditransfer di layar Rp 350.000 = `SUM(jumlahRp)` | e3c99a0b | Claude, 30 Nov 2026 |
| QA-15 | Lintas halaman | [x] | Status pembayaran honor (Rp 350.000), API ringkasan, beranda Owner: semuanya 200.000/150.000 | e3c99a0b | Claude, 30 Nov 2026 |
| QA-16 | Tepi: zona waktu, tabel belum ada, data lama | [x] | Jest: transfer 1 Des 12.00 WIB masuk Desember, bawaan tanggal pada 30 Nov 20.00 UTC = 1 Des WIB, tabel belum ada → angka lama / 503, transfer lama tanpa rincian → peringatan. Negatif tampil "−Rp" (screenshot) | e3c99a0b | Claude, 30 Nov 2026 |

## Bagian B: Kriteria selesai

| Kriteria | Hasil | Bukti |
| :--- | :---: | :--- |
| 1. Transfer 30 Nov: dana aktual dan kas cabang turun persis sebesar porsinya, laba tetap | Terpenuhi | jest "November: dana aktual ..." dan Playwright |
| 2. Σ rincian per instruktur = jumlahRp | Terpenuhi | jest `transfer-honor` "merinci honor per cabang", jest `pembayaran-honor` "menyimpan rincian ...", DB |
| 3. Belum dicatat → tidak mengurangi | Terpenuhi | jest "mulai November ..." (keluar 0, terhutang 400.000) |
| 4. Tanggal Desember masuk Desember | Terpenuhi | jest "Desember: transfer bertanggal Desember ..." |
| 5. Saldo awal memakai honor ditransfer | Terpenuhi | jest: saldo awal Des = masuk Nov − 370.000 |
| 6. Tabel belum dibuat → tetap jalan | Terpenuhi | jest "tabel rincian belum dibuat ..." dan 503 `PAYOUT_UNAVAILABLE` |
| Kontrol negatif | Terpenuhi | Mengembalikan rumus dana aktual dan kas ke versi lama → 5 tes jest gagal; dipulihkan → lulus |

## Bagian C: UAT

| ID | Skenario untuk pemilik | Status |
| :--- | :--- | :---: |
| UAT-04 | Catat transfer honor nyata di staging, lalu cocokkan Dana aktual cabang dengan mutasi rekening bulan itu | Belum diverifikasi (butuh data dan mutasi nyata) |

**Hasil: DITERIMA BERSYARAT.** Alasannya:
- Belum ada peninjau independen untuk fitur uang.
- UAT-04 dengan data nyata belum dijalankan.
