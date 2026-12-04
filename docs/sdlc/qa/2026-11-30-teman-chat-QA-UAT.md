# QA/UAT: Teman dan chat member

Fitur ini mengikuti spesifikasi Limitless Fitness (`docs/prompts/fitur-teman-dan-chat.md` di repo limitless-fitness, branch `claude/practical-pasteur-djqigp`), disesuaikan dengan keputusan pemilik 30 November 2026:
- **Syarat ajakan:** sekelas, yaitu check-in di kelas yang sama, dalam 7 hari terakhir. Daily Dose tidak punya check-in/check-out gym.
- **Cakupan:** lengkap.
- **Penanganan laporan:** Manager, Owner, dan Super Owner.

## Lingkungan uji

| Butir | Nilai |
| :--- | :--- |
| Stack nyata | MySQL 8.4 (Docker), skema `prisma db push`, seed minimal, API `nest build` + `dist/main.js`, web `next dev` |
| Browser | Chromium `/opt/pw-browsers/chromium` lewat config lokal yang tidak di-commit |
| Penguji | Claude (penulis kode). Belum ada peninjau independen. |

## Bukti per kriteria (spesifikasi Limitless "Pengujian wajib")

| No | Skenario | Hasil | Bukti |
| :--- | :--- | :---: | :--- |
| 1 | Hanya member sekelas (7 hari) yang menyalakan "tampilkan" yang terlihat. Member tersembunyi tidak melihat siapa pun. Respons tanpa foto, HP, dan email. Staf tidak tampil. | Lulus | Jest integrasi MySQL `sosial-member.integration.spec.ts` tes 1 |
| 2 | Alur lengkap: ajak, notifikasi, pesan ditolak sebelum berteman, terima, kirim, belum dibaca, buka chat menandai dibaca | Lulus | Tes integrasi 2 dan Playwright `e2e/real/teman-chat.spec.ts` (2 browser) |
| 3 | Tidak bisa mengajak yang tidak sekelas. Penolakan tidak diberitahukan. Ajakan ulang diabaikan 30 hari, termasuk setelah dibatalkan. | Lulus | Tes integrasi 3 |
| 4 | Saling mengajak langsung berteman. Ajakan milik orang lain → 404. Batas 30 ajakan per hari. | Lulus | Tes integrasi 4 |
| 5 | Blokir dua arah. Laporan menyimpan pesan, memblokir, dan memberi tahu Manager cabang dan Super Owner, bukan Manager cabang lain. Admin ditolak. Manager menandai selesai dengan audit. | Lulus | Tes integrasi 5 dan Playwright (Manager Green Garden menandai selesai) |
| 6 | Hapus teman: riwayat tetap ada, pesan baru ditolak | Lulus | Tes integrasi 6 |
| 7 | Tabel belum dibuat: halaman tetap jalan, aksi 503 | Lulus | `sosial-member.service.spec.ts` |
| 8 | Rute API punya bukti otorisasi; izin baru dipegang Super Owner | Lulus | `route-access.spec.ts`, `capability-coverage.spec.ts` (suite unit 1497/1497) |

## Kontrol negatif

| Mutasi | Hasil |
| :--- | :--- |
| Jendela sekelas 7 → 30 hari | 2 tes integrasi gagal |
| Filter `tampil: true` dibuang | Awalnya **tidak tertangkap**, karena member tersembunyi belum punya baris. Kasus "pernah menyalakan lalu mematikan" ditambahkan; sekarang 1 tes gagal. |

## Lacak data (layar = API = database)

Playwright membandingkan langkah-langkah ini dengan database:
- switch tersimpan di `sosial_member.tampil`;
- ajakan tersimpan di `pertemanan` (PENDING lalu ACCEPTED, cabang dan kelas tercatat);
- 2 baris `pesan_member`, dengan `dibacaPada` terisi setelah chat dibuka;
- `laporan_member` berisi 2 pesan bukti, `blokir_member` 1 baris, pertemanan terhapus;
- laporan berstatus HANDLED dengan catatan Manager.

Member yang mencoba `GET /member-reports` dijawab 403. Pesan ke member yang memblokir dijawab 404.

## Tampilan

Screenshot berikut sudah diperiksa:
- `2026-11-30-teman-sekelas-390.png`
- `2026-11-30-teman-chat-390.png`

Pemeriksaan pertama menemukan kolom ketik pesan tertutup navigasi bawah ponsel. Masalah itu sudah diperbaiki (kolom ketik sticky di atas navigasi bawah) dan diperiksa ulang.

## Belum dikerjakan / belum diverifikasi

- Tombol "N member sekelas" di Beranda member (spesifikasi Limitless) belum dibuat. Fitur ini bisa dibuka dari tab **Teman** di menu.
- Badge jumlah laporan terbuka di menu staf belum ada. Jumlahnya tampil di halaman Laporan member.
- Tampilan pada lebar 320 px, tema gelap, dan zoom 200% belum diperiksa.
- Tinjauan independen untuk fitur yang menyangkut keamanan member belum dilakukan.

**Hasil: DITERIMA BERSYARAT.**
