# API persetujuan untuk agen Lorium (LRMagent)

Kontrak endpoint dan variabel env: `docs/DEPLOY.md`, bagian "Agen persetujuan Lorium (LRMagent)".

## Fase 0: audit singkat

Pengajuan yang menunggu keputusan manusia (sumber: `apps/api/src/packages/kotak-tindakan.service.ts`):

| Jenis kotak | Tabel | Diputus lewat | Jenis agen |
| --- | --- | --- | --- |
| `PEMBATALAN` | `session_adjust_request`, `reasonCode = LATE_CANCELLATION` | `PembatalanTerlambatService.putuskan` (`POST /bookings/late-cancellations/:id/:decision`) | `cancel` |
| `RESCHEDULE` | `ubah_jadwal`, `status = PENDING` | `ReschedulesService.decide` (`POST /reschedules/:id/:decision`) | `reschedule` |
| `PENYESUAIAN` | `session_adjust_request`, kode lain | `LedgerService.decideAdjustment` (`POST /session-adjustments/:id/:decision`) | `session_adjustment` |
| `TRANSFER`, `PENJUALAN_LANGSUNG` | `pembelian` | verifikasi pembayaran | tidak dibuka (uang, bukti transfer) |

`antrean-tertinggal` hanya pengingat (bukan keputusan); `penyesuaian-bukti` membuat pengajuan penyesuaian, bukan memutus.

## Delta-PRD

- Tujuan: agen Lorium dapat membaca pengajuan pending dan memutusnya dengan efek yang identik dengan keputusan manusia.
- Agen memakai hak satu akun pemilik (`AGENT_APPROVAL_ACTOR_USER_ID`); cakupan cabang dan pemisahan tugas mengikuti akun itu
  (sama dengan `KotakTindakanService.cakupan`).
- Penyimpangan dari kontrak awal: jalur memakai base path API `/api/v1`; tambahan `booking.status`, `booking.isGuestSeat`,
  `reasonCode` opsional saat reject (wajib untuk `session_adjustment`); `version` berupa string hex.

### Keamanan (SEC)

| ID | Status | Bukti |
| --- | --- | --- |
| SEC-01 | Terpenuhi | Token khusus dibandingkan waktu-konstan (`safeEqual`); otorisasi domain dicek ulang di service domain dengan principal akun pemilik; id di luar cakupan 404. Token bukan sesi, rute lain 401 (tes `token agen bukan sesi`). |
| SEC-02 | Terpenuhi | Semua query Prisma (berparameter); `$queryRaw` hanya di service reschedule yang sudah ada (template berparameter). Badan divalidasi, kolom asing ditolak (`bacaPerintah`). |
| SEC-03 | Tidak berlaku | JSON saja, tanpa HTML. |
| SEC-04 | Terpenuhi | Tanpa cookie; pengecualian cek `Origin` hanya untuk `/api/v1/agent/approvals/`, yang mewajibkan Bearer token. |
| SEC-05 | Terpenuhi | Token ≥ 32 karakter dari env; 10 token salah per IP per 15 menit, 120 baca dan 30 keputusan per menit. Penghitung di memori proses (hilang saat restart). |
| SEC-06 | Terpenuhi | `ProblemDetailsFilter` tanpa stack trace; `Cache-Control: no-store`. |
| SEC-07 | Terpenuhi | Token hanya di env/secret server dan LRMagent; contoh env kosong. |
| SEC-08 | Tidak berubah | Tanpa dependensi baru. |
| SEC-09 | Terpenuhi | Audit `agent_approval.*` per keputusan (aktor "Lorium atas persetujuan …", `code`, catatan/alasan, id pengajuan) di samping audit domain. Token tidak dicatat. Catatan: audit agen ditulis setelah transaksi domain selesai; bila penulisannya gagal, keputusan tetap berlaku dan galat masuk log API. |
| SEC-10 | Tidak berlaku | Tanpa unggah berkas atau pengambilan URL. |

## Keterlacakan

| Kebutuhan | Tes (`apps/api/src/agent/agent-approvals.spec.ts`) |
| --- | --- |
| Token wajib, mati bila tidak diatur, terbatas pada rute ini | `404 saat token belum diatur…`, `401 tanpa token…`, `token agen bukan sesi…` |
| Bentuk daftar pending | `memuat tiga jenis pengajuan dengan bentuk kontrak` |
| Approve/reject lewat service domain | `approve pembatalan…`, `reject pembatalan…`, `reject reschedule…`, `approve penyesuaian sesi…` |
| 409 tidak pending / versi berbeda | `409 bila pengajuan sudah tidak pending…`, `409 bila expectedVersion berbeda…` |
| Audit agen | `approve pembatalan…` (isi audit), `reject pembatalan…` |
| Batas laju | `401 … 429 setelah 10 percobaan salah…`, `batas 30 keputusan per menit` |

## Bukti (11 Desember 2026)

- `jest --selectProjects unit --testPathPatterns agent-approvals`: 17/17 lulus. Kontrol negatif (audit agen dan cek
  `expectedVersion` dimatikan): 5 tes gagal, lalu kembali 17/17 setelah dipulihkan.
- Unit penuh: 1574/1575 lulus; satu kegagalan `dashboard.service.spec.ts` (status verifikasi selfie) juga gagal di `main`
  tanpa perubahan ini. `tsc --noEmit` (typecheck) bersih; `app.module.spec.ts` (DI) lulus dengan env dari `.env.example`.
- API hasil `nest build` dijalankan dengan `NODE_ENV=production` terhadap MariaDB lokal (`prisma db push`, data uji):
  401 tanpa token, token agen di `/me` 401 `SESSION_REVOKED`, daftar 200 dengan `Cache-Control: no-store` dan tiga jenis,
  409 `REQUEST_VERSION_MISMATCH`, approve pembatalan (booking `CANCELLED`, ledger +1, saldo 4→5), 409 `REQUEST_NOT_PENDING`,
  approve reschedule (booking pindah slot, `bookedCount` 1→0 dan 0→1), reject penyesuaian (422 tanpa `reasonCode`, lalu
  `REJECTED`), 422 `UNKNOWN_FIELD`. Tabel `audit_log` berisi audit domain dan `agent_approval.*` dengan
  aktor "Lorium atas persetujuan Reyner" dan kode A12/A14. POST tanpa header `Origin` diterima di jalur agen.

## Belum diverifikasi

- MySQL 8 produksi (uji nyata memakai MariaDB lokal), proxy Next (`/api/v1/:path*`), dan server produksi.
- Batas laju hanya dites di unit; penghitung di memori per proses API.
- Pemanggilan dari LRMagent sungguhan.
