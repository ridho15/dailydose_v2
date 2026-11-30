# Pelacak bahasa tampilan (ID / EN / 中文)

Keputusan pemilik 30 November 2026: aplikasi bisa berbahasa Indonesia (bawaan), Inggris, dan Mandarin.
Tombol bahasa selalu terlihat dan bisa diganti kapan saja.

## Cara kerja (untuk pengembang)

- Teks sumber di kode tetap bahasa Indonesia. Bungkus teks tampilan dengan `t('Teks Indonesia')` dari
  `useBahasa()` (`apps/web/app/lib/bahasa.tsx`).
- Tambahkan terjemahan EN dan 中文 di `apps/web/app/lib/kamus.ts`. Kuncinya adalah teks Indonesia yang persis sama.
- Teks yang belum ada di kamus otomatis tampil dalam bahasa Indonesia, jadi tidak pernah kosong.
- Variabel ditulis `{nama}`: `t('Lihat detail {nama}', { nama })`.
- Format tanggal dan angka memakai `localeIntl(bahasa)`.
- Pilihan bahasa disimpan di cookie `dd_bahasa` selama 1 tahun dan berlaku untuk tamu maupun akun yang sudah login.
- Tes `app/lib/bahasa.test.tsx` menolak entri kamus yang kosong, yang variabelnya berbeda, atau yang Mandarinnya tanpa aksara Han.

## Tahap 1 (selesai, 30 November 2026)

| Area | Berkas |
| :--- | :--- |
| Fondasi | `lib/bahasa.tsx`, `lib/kamus.ts`, `components/pilih-bahasa.tsx` |
| Tombol bahasa | Header situs publik; halaman login; header member (di HP: baris "Studio utama"); header staf |
| Situs publik | Header, footer, beranda (hero, pengantar, keunggulan, kelas populer, testimoni, paket) |
| Member | Navigasi atas, bawah, dan laci; menu profil; halaman Teman dan chat; editor foto profil |
| Login | Halaman login lengkap (sebelumnya berbahasa Inggris, kini bawaan bahasa Indonesia) |

## Belum diterjemahkan (inventaris tertutup, dihitung dari kode pada tahap 1)

Total 287 berkas `.tsx` belum memakai `t()`: 90 untuk member/publik dan 197 untuk staf/internal.

| Kelompok | Folder | Berkas |
| :--- | :--- | ---: |
| member/publik | `account` | 16 |
| member/publik | `activate-account` | 2 |
| member/publik | `bookings` | 8 |
| member/publik | `check-in-pass` | 2 |
| member/publik | `checkout` | 2 |
| member/publik | `classes` | 15 |
| member/publik | `components/customer` | 3 |
| member/publik | `components/public` | 7 |
| member/publik | `contact` | 2 |
| member/publik | `error.tsx` | 1 |
| member/publik | `forgot-password` | 2 |
| member/publik | `help` | 3 |
| member/publik | `locations` | 4 |
| member/publik | `not-found.tsx` | 1 |
| member/publik | `orders` | 4 |
| member/publik | `packages` | 4 |
| member/publik | `page.tsx` | 1 |
| member/publik | `privacy` | 1 |
| member/publik | `purchases` | 5 |
| member/publik | `register` | 2 |
| member/publik | `reset-password` | 2 |
| member/publik | `schedule` | 2 |
| member/publik | `terms` | 1 |
| staf/internal | `app-navigation.tsx` | 1 |
| staf/internal | `assignments` | 2 |
| staf/internal | `audit` | 2 |
| staf/internal | `branches` | 4 |
| staf/internal | `check-in` | 2 |
| staf/internal | `check-in-scanner` | 1 |
| staf/internal | `components/actions.tsx` | 1 |
| staf/internal | `components/admin` | 9 |
| staf/internal | `components/ambil-selfie.tsx` | 1 |
| staf/internal | `components/app-feedback.tsx` | 1 |
| staf/internal | `components/app-loading.tsx` | 1 |
| staf/internal | `components/auth` | 2 |
| staf/internal | `components/booking` | 1 |
| staf/internal | `components/forms` | 3 |
| staf/internal | `components/forms.tsx` | 1 |
| staf/internal | `components/foto-profil.tsx` | 1 |
| staf/internal | `components/kirim-qr-whatsapp.tsx` | 1 |
| staf/internal | `components/notification-center.tsx` | 1 |
| staf/internal | `components/pilih-bukti.tsx` | 1 |
| staf/internal | `components/qr-kehadiran.tsx` | 1 |
| staf/internal | `components/shared-package-members-dialog.tsx` | 1 |
| staf/internal | `components/target-cabang.tsx` | 1 |
| staf/internal | `components/top-bar-slot.tsx` | 1 |
| staf/internal | `components/verification-status-banner.tsx` | 1 |
| staf/internal | `customers` | 5 |
| staf/internal | `dashboard.tsx` | 1 |
| staf/internal | `finance` | 4 |
| staf/internal | `guide` | 2 |
| staf/internal | `health` | 2 |
| staf/internal | `identity-verifications` | 5 |
| staf/internal | `instructors` | 6 |
| staf/internal | `kiosk` | 2 |
| staf/internal | `layout.tsx` | 1 |
| staf/internal | `ledger` | 11 |
| staf/internal | `loading.tsx` | 1 |
| staf/internal | `master` | 8 |
| staf/internal | `notification-management` | 2 |
| staf/internal | `notifications` | 2 |
| staf/internal | `operations` | 2 |
| staf/internal | `package-promotions` | 3 |
| staf/internal | `public-content-management` | 3 |
| staf/internal | `session-context.tsx` | 1 |
| staf/internal | `sign-in` | 1 |
| staf/internal | `ui.tsx` | 1 |
| staf/internal | `users` | 8 |
| staf/internal | `vouchers` | 3 |
| staf/internal | `workspace` | 82 |

## Usulan tahap berikutnya (menunggu persetujuan pemilik)

| Tahap | Isi | Alasan urutan |
| :--- | :--- | :--- |
| 2 | Beranda member (`account`), Jadwal (`classes`, `schedule`), Paket (`packages`), Booking (`bookings`), Pesanan dan pembayaran (`orders`, `checkout`, `purchases`, `components/customer`) | Alur harian member |
| 3 | Daftar akun, lupa/reset password, aktivasi, pass check-in, lokasi, kontak, bantuan, syarat, privasi, halaman galat | Sisa halaman publik dan member |
| 4 | Pesan galat dari API (saat ini bahasa Indonesia dari server), notifikasi aplikasi, email, dan WhatsApp | Butuh bahasa tersimpan di akun (kolom baru) |
| 5 | Workspace staf (197 berkas) | Staf Indonesia; prioritas terendah |

**Batasan tahap 1:**
- Bahasa diterapkan di browser setelah halaman dimuat. Pengguna EN/中文 bisa melihat teks Indonesia sekejap
  saat membuka halaman pertama kali. Membaca cookie di server akan membuat semua halaman dinamis (tidak bisa di-cache).
- Konten CMS yang ditulis staf (mis. slide hero) tampil apa adanya. Pengecualiannya teks bawaan yang ada di kamus.
