# Pelacak bahasa tampilan (ID / EN / 中文)

Keputusan pemilik 30 November 2026: aplikasi bisa berbahasa Indonesia (bawaan), Inggris, dan Mandarin.
Tombol bahasa selalu terlihat dan bisa diganti kapan saja.

## Cara kerja (untuk pengembang)

- Teks sumber di kode tetap bahasa Indonesia. Bungkus teks tampilan dengan `t('Teks Indonesia')` dari
  `useBahasa()` (`apps/web/app/lib/bahasa.tsx`).
- Di luar komponen React (mis. pesan galat di `api-clients`), pakai `tr('Teks Indonesia')`.
- Tambahkan terjemahan EN dan 中文 di berkas area yang sesuai di `apps/web/app/lib/kamus/` (digabung oleh
  `lib/kamus.ts`). Kuncinya adalah teks Indonesia yang persis sama.
- Kata yang artinya bergantung konteks diberi penanda di kuncinya: `t('Masuk||uang')` (Money in) berbeda
  dari `t('Masuk')` (Sign in). Bagian `||...` tidak pernah tampil. Yang sudah ada: `Masuk||uang`,
  `Keluar||uang`, `Aktif||sakelar`, `Selesai||jam`.
- Pemindai `node apps/web/scripts/cek-terjemahan.mjs [--detail] [--ketat]` mencari teks JSX yang belum
  dibungkus. Tandai baris yang sengaja tidak diterjemahkan dengan komentar `i18n-abaikan`.
- Teks yang belum ada di kamus otomatis tampil dalam bahasa Indonesia, jadi tidak pernah kosong.
- Variabel ditulis `{nama}`: `t('Lihat detail {nama}', { nama })`.
- Format tanggal dan angka memakai `localeIntl(bahasa)`.
- Pilihan bahasa disimpan di cookie `dd_bahasa` selama 1 tahun dan berlaku untuk tamu maupun akun yang sudah login.
- Akun yang login: pilihan juga disimpan di tabel `preferensi_bahasa` (`PUT /me/language`). Di perangkat
  lain tanpa cookie, bahasa akun dipakai setelah login. Cookie di perangkat itu tetap menang.
- Pesan server (notifikasi aplikasi, WhatsApp, email) memakai bahasa akun penerima: `teks('...')` di API,
  kamus di `apps/api/src/bahasa/kamus-server.ts`. Tanpa bahasa akun atau tanpa tabel: bahasa Indonesia.
- Tes `app/lib/bahasa.test.tsx` menolak entri kamus yang kosong, yang variabelnya berbeda, yang Mandarinnya
  tanpa aksara Han, kunci `t()`/`tr()` yang tidak ada di kamus, dan kunci sama yang terjemahannya beda antar
  berkas area. `apps/api/src/bahasa/kamus-server.spec.ts` memeriksa hal yang sama untuk kamus server.

## Tahap 1 (selesai, 30 November 2026)

| Area | Berkas |
| :--- | :--- |
| Fondasi | `lib/bahasa.tsx`, `lib/kamus.ts`, `components/pilih-bahasa.tsx` |
| Tombol bahasa | Header situs publik; halaman login; header member (di HP: baris "Studio utama"); header staf |
| Situs publik | Header, footer, beranda (hero, pengantar, keunggulan, kelas populer, testimoni, paket) |
| Member | Navigasi atas, bawah, dan laci; menu profil; halaman Teman dan chat; editor foto profil |
| Login | Halaman login lengkap (sebelumnya berbahasa Inggris, kini bawaan bahasa Indonesia) |

## Tahap 2 sampai 5 (selesai, 30 November 2026)

Inventaris tertutup tahap 1 berisi 287 berkas yang belum memakai `t()`. Semuanya sudah dikerjakan.

| Tahap | Isi | Status |
| :--- | :--- | :--- |
| 2 | Beranda member, jadwal, paket, booking, pesanan dan pembayaran | Selesai |
| 3 | Daftar akun, lupa/reset password, aktivasi, pass check-in, lokasi, kontak, bantuan, syarat, privasi, halaman galat | Selesai |
| 4 | Bahasa tersimpan di akun (tabel baru `preferensi_bahasa`); notifikasi aplikasi, WhatsApp, dan email per penerima | Selesai |
| 5 | Workspace staf dan komponen bersama | Selesai |

Bukti saat penutupan:
- Pemindai: `0 teks belum diterjemahkan di 0 dari 310 berkas.`
- Kamus web per area: `dasar`, `publik`, `member-akun`, `member-kelas`, `member-transaksi`, `staf-umum`,
  `staf-beranda`, `staf-keuangan`, `staf-keuangan-lain`, `staf-master`.
- Web: tsc bersih; vitest 215 berkas, 1475 tes lulus.
- API: tsc bersih; jest unit 1528 lulus. Satu-satunya yang gagal adalah smoke test AppModule, yang memang
  butuh `.env`.
- Stack nyata (MySQL 8.4 + API + web):
  - `bahasa-dan-login` lulus 3/3, termasuk bahasa akun tersimpan di database dan ikut ke perangkat kedua.
    Saat tabel `preferensi_bahasa` belum dibuat, login dan ganti bahasa tetap berjalan; API hanya mencatat
    satu peringatan.
  - `teman-chat`: notifikasi ajakan ke akun berbahasa Mandarin tertulis `好友邀请` di tabel `notification`.
    Kontrol negatif: tanpa bahasa akun, yang tertulis `Ajakan berteman`.
  - `ingat-saya-foto-profil` lulus.
  - SQL di `docs/DEPLOY.md` dijalankan apa adanya, lalu `prisma db push` melaporkan skema sudah sinkron.

## Sengaja tidak diterjemahkan

- Isi yang ditulis staf atau member: konten CMS (slide, halaman publik), catatan, alasan, isi chat, nama
  paket, kelas, dan cabang. Juga template WhatsApp/email yang sudah diubah staf: penerima EN/中文 mendapat
  teks bawaan yang diterjemahkan, sedangkan penerima bahasa Indonesia mendapat versi staf.
- Pesan WhatsApp siap kirim ke studio (dibaca staf), dan pesan WhatsApp S&K yang disalin staf untuk member
  (selalu bahasa Indonesia, tidak ikut bahasa tampilan staf).
- Alasan dan log audit yang tersimpan, kode alasan seperti `DUPLICATE_PURCHASE`, judul metadata halaman,
  dan nama merek.
- Format uang tetap `Rp1.200.000` di semua bahasa. Jam di pengingat kelas tetap format 07.00.
- 14 template email yang tidak pernah dikirim sistem tetap bahasa Indonesia.

## Syarat & Ketentuan (1 Desember 2026)

Ke-16 pasal tampil dalam EN dan 中文 di `/terms` dan di layar persetujuan akun. Di atas pasal ada catatan:
terjemahan disediakan untuk kemudahan, dan bila ada perbedaan makna yang berlaku versi bahasa Indonesia
(UU 24/2009). Persetujuan member tetap dicatat terhadap versi `VERSI_SYARAT` yang sama.

## Batasan

- Bahasa diterapkan di browser setelah halaman dimuat. Pengguna EN/中文 bisa melihat teks Indonesia sekejap
  saat membuka halaman pertama kali. Membaca cookie di server akan membuat semua halaman dinamis (tidak bisa di-cache).
- Terjemahan Mandarin dibuat tanpa penutur asli dan perlu diperiksa sebelum dipromosikan ke member.
