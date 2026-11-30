# Honor ditransfer mengurangi Kas payroll simpanan dan Dana aktual

Status: **DISETUJUI 30 November 2026** (K-1 a, K-2 a, K-3/K-4 setuju). Basis: commit `e66e7ba8` (branch `perbaikan_arsitektur`).

## Fase 0: audit singkat

Catatan rute: `docs/sdlc/PROJECT-MAP.md` **tidak ada** di repo (hanya `docs/sdlc/templates/PROJECT-MAP-TEMPLATE.md`). Audit dibatasi pada berkas yang disebut di brief. Skill `app-setup-blueprint-promax` ada di `.claude/skills/`.

| Temuan | Bukti (file:baris) |
| :--- | :--- |
| Laba = omzet + minuman − modal − pengeluaran. Honor tidak ikut. | `apps/api/src/packages/ringkasan-keuangan.service.ts:235` |
| Dana aktual = omzet + minuman − pengeluaran. Honor yang ditransfer tidak dikurangkan. | `ringkasan-keuangan.service.ts:236` |
| Kas payroll "keluar" = honor terhutang dari kelas selesai (`payrollPerCabang`), baik untuk bulan ini maupun di loop saldo awal | `ringkasan-keuangan.service.ts:368` (bulan ini); `:350-363` (loop sejak `MULAI_MODAL_PAKET` = 2026-11, `modal-sesi.service.ts:37`) |
| `ringkasan()` menjumlah honor per instruktur lintas cabang. Select koreksi tidak mengambil `branchId`. | `transfer-honor.service.ts:124`, `:155` (`select: { detail, targetUserId }`), `:195-201` |
| Koreksi jam selalu ditulis dengan `branchId` kelasnya. Pembaca per cabang sudah ada. | `koreksi-jam.service.ts:301` (tulis), `:96-136` (`koreksiHonorDalamRentang`) |
| `dibayarPada` diisi dengan waktu sistem, tanpa rincian per cabang, dan tanpa transaksi | `pembayaran-honor.service.ts:163`, `:166` (`createMany` saja) |
| Pola tabel opsional tersedia | `apps/api/src/foundation/tabel-opsional.ts:23` (`bacaOpsional`), `:52` (`tabelOpsionalAda`) |
| **Batas bulan keuangan memakai tengah malam UTC, bukan WIB** | `finance-range.ts:25` (`new Date(\`${value}T00:00:00.000Z\`)`) |
| Modal sudah punya Esc dan pengunci loading (`busy`), tetapi pembayaran-honor belum mengirim `busy` | `apps/web/app/components/app-feedback.tsx:349`, `:417`; `apps/web/app/workspace/kas/pembayaran-honor.tsx:200-205` |
| Label beranda Owner "Payroll instruktur (dibayar)" padahal nilainya honor terhutang | `apps/web/app/workspace/owner-home.tsx:317` |
| Teks penjelasan dana aktual menyebut honor "tidak dikurangkan" | `owner-home.tsx:377-378` |

### Tiga temuan yang memengaruhi rancangan

1. **Batas waktu (bug tersembunyi bila tidak ditangani).** Bulan keuangan dihitung per tengah malam UTC. Transfer pada 1 Desember pukul 06.00 WIB sama dengan 30 November 23.00 UTC, sehingga akan masuk November. Ini melanggar kriteria 4.
   Usulan: `dibayarPada` disimpan sebagai **pukul 12.00 WIB (05.00 UTC) pada tanggal transfer**, sehingga tanggal UTC sama dengan tanggal WIB. Jam pencatatan yang sebenarnya tetap ada di audit log (`createdAt`).
2. **Rumus "Honor terhutang belum ditransfer" di brief mencampur bulan.** Rumusnya "payroll bulan itu − honor ditransfer bulan itu".
   - Contoh: honor Oktober Rp10 juta ditransfer 5 November, dan payroll November Rp12 juta. Hasilnya Rp2 juta "terhutang", padahal honor November belum dibayar sama sekali (seharusnya Rp12 juta).
   - Usulan: terhutang = payroll bulan itu − rincian pembayaran **untuk periode honor bulan itu**, apa pun tanggal transfernya. Lihat keputusan K-1.
3. **Baris `pembayaran_honor` lama tanpa rincian.**
   - Bila commit `e66e7ba8` sudah di-deploy dan sudah ada transfer yang dicatat, baris itu tidak punya rincian per cabang, sehingga tidak ikut mengurangi kas atau dana.
   - Rincian per cabang tidak bisa dihitung ulang dengan pasti, karena honor bisa berubah setelah dibayar.
   - Usulan: baris lama diabaikan, dan jumlahnya ditampilkan sebagai peringatan. Lihat keputusan K-2.

## Delta-PRD

### Tujuan (satu kalimat)
Honor instruktur yang dicatat sudah ditransfer mengurangi Kas payroll simpanan dan Dana aktual per cabang, pada bulan tanggal transfernya, tanpa mengubah Laba.

### Kebutuhan fungsional baru
| ID | Kebutuhan | Gagal / tepi (No Happy Path) | Kriteria terima |
| :--- | :--- | :--- | :--- |
| F-HT-01 | Saat mencatat transfer, sistem menyimpan rincian honor per cabang per instruktur, dalam satu transaksi bersama baris `pembayaran_honor` | Tabel rincian belum dibuat → 503 `PAYOUT_UNAVAILABLE` (tidak ada pencatatan sebagian). Transaksi gagal → bukti dihapus dan tidak ada baris tersimpan. P2002 → 409. | Σ rincian per instruktur = `jumlahRp` persis (kriteria 2) |
| F-HT-02 | Field `tanggalTransfer` (YYYY-MM-DD, WIB) di POST `/instructor-payouts`, bawaan hari ini (WIB) | Format salah → 422 `tanggalTransfer/INVALID`. Masa depan → 422 `FUTURE`. Sebelum tanggal 1 bulan honor → 422 `BEFORE_PERIOD`. | Divalidasi di klien dan server |
| F-HT-03 | Honor ditransfer per cabang (Σ rincian dengan `dibayarPada` di rentang bulan) mengurangi Dana aktual cabang | Tabel belum ada → 0, dan layar tetap jalan seperti sekarang (kriteria 6) | Kriteria 1, 3, 4 |
| F-HT-04 | Kas payroll keluar = honor ditransfer, untuk bulan ini dan di loop saldo awal | Sama seperti F-HT-03 | Kriteria 1, 5 |
| F-HT-05 | Laba tidak berubah | – | Kontrol negatif: laba sebelum = sesudah |
| F-HT-06 | UI: tanggal transfer wajib di modal. Label menjadi "Honor ditransfer". Baris "Honor terhutang belum ditransfer" ditambahkan. | Tanggal kosong atau tidak sah → tombol simpan menolak dengan pesan sebab dan solusi | Tes vitest + Playwright |

### Koreksi tanpa `branchId`
- Koreksi tanpa cabang dimasukkan ke cabang dengan honor kelas terbesar milik instruktur itu (sesuai brief). Nilai seri dipecah menurut `branchId` terkecil secara leksikal, supaya hasilnya deterministik.
- Bila instruktur sama sekali tidak punya honor kelas di bulan itu, pencatatannya ditolak dengan 409 `PAYOUT_REJECTED` issue `NO_BRANCH`. Lebih baik ditolak daripada uangnya dibebankan ke cabang yang ditebak.
- Data produksi seharusnya tidak pernah masuk ke cabang ini, karena koreksi selalu ditulis dengan `branchId` (`koreksi-jam.service.ts:301`).

### Migrasi DB (aditif, zero data-loss)
- Tabel `pembayaran_honor` tidak diubah sama sekali.
- Tabel baru, tanpa relasi Prisma (pola proyek):

```sql
CREATE TABLE `pembayaran_honor_cabang` (
    `id` CHAR(36) NOT NULL,
    `pembayaranHonorId` CHAR(36) NOT NULL,
    `periode` CHAR(7) NOT NULL,
    `instructorId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `jumlahRp` INTEGER NOT NULL,
    `dibayarPada` DATETIME(3) NOT NULL,
    UNIQUE INDEX `pembayaran_honor_cabang_bayar_cabang_key`(`pembayaranHonorId`, `branchId`),
    INDEX `pembayaran_honor_cabang_dibayarPada_branchId_idx`(`dibayarPada`, `branchId`),
    INDEX `pembayaran_honor_cabang_periode_idx`(`periode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

- Index `periode` ditambahkan untuk K-1 (terhutang per periode honor).
- Unique `(pembayaranHonorId, branchId)` mencegah rincian ganda.
- Rollback: `DROP TABLE pembayaran_honor_cabang`, karena tabel ini baru dan tidak dibaca modul lain. Tanpa tabel ini, kode kembali ke perilaku sekarang; pencatatan transfer baru menjadi 503.
- Urutan deploy: SQL dulu, baru image.

### Matriks Verifikasi Data (PRD 4.1), field baru dan field yang berubah
| Field (API → layar) | Sumber | Rumus | Format | Kosong/tepi |
| :--- | :--- | :--- | :--- | :--- |
| `cabang[].honorDitransferRp` → beranda Owner, tabel per cabang | `pembayaran_honor_cabang` | Σ `jumlahRp` dengan `branchId` = cabang dan `dibayarPada` ∈ [awal bulan, awal bulan berikut) (UTC, lihat temuan 1) | Rp id-ID | Tabel belum ada atau tanpa transfer → Rp 0 |
| `cabang[].danaAktualRp` | Turunan | omzet + minuman − pengeluaran − `honorDitransferRp` | Rp id-ID, merah bila negatif | Bisa negatif |
| `cabang[].profitRp` | Turunan, **tidak berubah** | omzet + minuman − modal − pengeluaran | Rp id-ID | – |
| `kasPayroll.cabang[].keluarPayrollRp` → label "Honor ditransfer" | = `honorDitransferRp` bulan itu | Σ rincian bulan itu | Rp id-ID | Rp 0 |
| `kasPayroll.cabang[].saldoAwalRp` | Loop sejak 2026-11 | Σ (modal terjual − honor ditransfer − pembalikan modal) bulan-bulan sebelumnya | Rp id-ID | Bulan < 2026-11 → kas tidak berlaku |
| `kasPayroll.cabang[].honorTerhutangRp` (baru) → "Honor terhutang belum ditransfer" | `payrollPerCabang` dan `pembayaran_honor_cabang` | Lihat K-1 | Rp id-ID | Bisa negatif bila honor turun setelah dibayar; ditampilkan apa adanya dengan tanda − |

### Titik verifikasi per tahap (PRD 4.2)
- **Simpan:** tes jest memeriksa isi panggilan `$transaction`, yaitu baris induk dan rincian dengan Σ = jumlah.
- **Baca:** tes jest memeriksa `ringkasanBulanan` sebelum dan sesudah pencatatan.
- **Tampil:** Playwright membandingkan angka di layar dengan respons API, lalu dengan `SELECT SUM(jumlahRp)` di DB uji.

### Keamanan (SEC)
- Endpoint tetap memakai `finance:export` (POST) dan `finance:read` (ringkasan). Owner cabang hanya melihat cabangnya, karena filter `ids` dipakai juga untuk tabel baru.
- Semua query lewat Prisma (berparameter). Tidak ada rahasia baru.
- Field `tanggalTransfer` divalidasi dengan regex dan tanggal kalender.

## Rencana

### Pemeriksaan asumsi
| Asumsi | Bukti | Status |
| :--- | :--- | :---: |
| `payrollPerCabang` tetap jadi sumber "payroll bulan itu" | `ringkasan-keuangan.service.ts:288` | Terbukti |
| Σ per cabang bilangan bulat tanpa pembulatan | `calculateSlotFee` mengembalikan `feeRp` bilangan bulat; rincian = penjumlahan, bukan pembagian | Terbukti saat T-01 (tes) |
| Playwright stack nyata (MySQL + API + web) bisa dijalankan di container | `docker` tersedia; ada `e2e/real/db-helper.ts`, `playwright.real.config.ts` | Asumsi belum terbukti; risiko di T-08 |
| Tidak ada baris `pembayaran_honor` di produksi | Tidak bisa dicek dari sini | Asumsi belum terbukti (K-2) |

### Tugas
| No | Tugas | Berkas | Bergantung | Risiko → mitigasi |
| :--- | :--- | :--- | :--- | :--- |
| T-01 | `ringkasan()`: tambah `perCabang: {branchId, jumlahRp}[]` per instruktur (honor terverifikasi + koreksi dengan `branchId`) dan fallback koreksi | `transfer-honor.service.ts` + spec | – | Berkas KlikBCA ikut berubah → tidak: field tambahan saja, `totalRp` tetap |
| T-02 | Model Prisma `PembayaranHonorCabang` + SQL di DEPLOY.md | `schema.prisma`, `docs/DEPLOY.md` | – | – |
| T-03 | `catat()`: validasi `tanggalTransfer`, `dibayarPada` = 12.00 WIB, `$transaction` induk + rincian, cek kedua tabel | `pembayaran-honor.service.ts` + spec, controller (field body) | T-01, T-02 | Transaksi gagal → bukti dihapus (pola yang ada) |
| T-04 | `honorDitransferPerCabang(ids, range)` (+ per periode untuk K-1), `honorDitransferRp`, dana aktual, kas keluar, loop saldo awal, `honorTerhutangRp` | `ringkasan-keuangan.service.ts` + spec | T-02 | Loop saldo awal menambah satu query per bulan → kecil (sejak 2026-11) |
| T-05 | Klien: tipe baru, `tanggalTransfer` di FormData, pesan galat 422 baru | `keuangan-client.ts` | T-03, T-04 | – |
| T-06 | Modal: input tanggal (wajib, bawaan hari ini WIB, `min`/`max`), `busy={sibuk}` | `kas/pembayaran-honor.tsx` + test | T-05 | – |
| T-07 | Label "Honor ditransfer", kolom/baris "Honor terhutang belum ditransfer", teks rumus dana aktual | `kas-payroll-simpanan.tsx`, `owner-home.tsx` + test | T-05 | Lihat K-3 |
| T-08 | Playwright alur penuh di stack nyata + lacak satu data (layar = API = DB) | `apps/web/e2e/real/honor-ditransfer.spec.ts` (baru) | T-01..T-07 | Stack gagal jalan → laporkan "belum diverifikasi", jangan diganti tes mock diam-diam |
| T-09 | PRD (keputusan + 4.1), QA-UAT-MATRIX berisi hasil nyata, Evidence Gate, commit, push | `docs/PRD.md`, `docs/sdlc/qa/2026-11-30-honor-ditransfer-QA-UAT.md` (baru) | semua | – |

### Keterlacakan
| Kriteria | Tugas | Tes | QA |
| :--- | :--- | :--- | :--- |
| 1 dana aktual, kas keluar, laba tetap | T-03, T-04 | jest `ringkasan-keuangan.service.spec` "transfer 30 Nov", Playwright | QA-13, QA-14 |
| 2 Σ rincian = jumlahRp | T-01, T-03 | jest `transfer-honor` + `pembayaran-honor` | QA-14 |
| 3 belum ditransfer tidak mengurangi | T-04 | jest kontrol negatif | QA-14 |
| 4 tanggal Desember masuk Desember | T-03, T-04 | jest batas 1 Des 06.00 WIB | QA-16 |
| 5 saldo awal memakai honor ditransfer | T-04 | jest saldo awal Desember | QA-14 |
| 6 tabel belum ada | T-03, T-04 | jest `bacaOpsional` / 503 | QA-16 |
| 422 masa depan / sebelum bulan | T-03, T-06 | jest + vitest | QA-16 |

## Keputusan yang perlu Anda setujui

- **K-1, definisi "Honor terhutang belum ditransfer":**
  - **(a, rekomendasi)** payroll bulan itu − rincian pembayaran **untuk periode honor bulan itu**;
  - (b) rumus brief: payroll bulan itu − honor ditransfer bulan itu (mencampur bulan, lihat temuan 2).
- **K-2, baris `pembayaran_honor` lama tanpa rincian:**
  - **(a, rekomendasi)** diabaikan, dengan peringatan jumlahnya di Status pembayaran honor;
  - (b) dibuatkan rincian dari hitungan honor saat ini lewat skrip satu kali (nilainya bisa berbeda dari saat dibayar).
- **K-3, lingkup `owner-home.tsx`.** Brief membatasi berkas ini ke "label/teks saja", tetapi baris "Honor terhutang belum ditransfer" adalah tampilan angka baru.
  - Usulan: angka itu ditampilkan di tabel `kas-payroll-simpanan.tsx`, yang memang dirender di beranda Owner (`owner-home.tsx:382`).
  - Dengan begitu `owner-home.tsx` hanya diubah label dan teksnya.
- **K-4, berkas di luar daftar brief yang tetap dibutuhkan:**
  - spec Playwright baru `apps/web/e2e/real/honor-ditransfer.spec.ts` (mungkin juga `e2e/real/db-helper.ts` untuk seed);
  - berkas QA baru di `docs/sdlc/qa/`;
  - rencana ini.

## Persetujuan tercatat
| Dokumen | Versi | Penyetuju | Tanggal | Kutipan |
| :--- | :--- | :--- | :--- | :--- |
| Delta-PRD dan rencana ini | basis `e66e7ba8` | Pemilik produk | 30 Nov 2026 | K-1 "Per periode honor (Recommended)"; K-2 "Abaikan + peringatan (Recommended)"; K-3/K-4 "Setuju, mulai kerjakan (Recommended)" |

## Gerbang tujuan tercapai (30 November 2026)

```text
Tujuan: honor ditransfer mengurangi kas payroll simpanan dan dana aktual per cabang pada bulan tanggal transfer, laba tetap
Kriteria selesai 1-6: terpenuhi | bukti: jest (API 1494/1494), Playwright stack nyata e2e/real/honor-ditransfer.spec.ts (2x lulus), DB SELECT
Keterlacakan: 7 butir, 7 punya tugas, 7 punya tes
Persetujuan: pemilik produk, 30 Nov 2026, basis e66e7ba8
Perubahan rencana: 1 (Playwright memakai executablePath /opt/pw-browsers/chromium lewat config lokal tak di-commit, karena versi browser bawaan proyek tidak terpasang); tidak mengubah tujuan
Kesimpulan: tujuan tercapai; UAT-04 dengan data nyata dan tinjauan independen masih terbuka
```
