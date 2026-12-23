# PRD: Daily Dose Pilates v2

Dokumen kebutuhan produk untuk sistem manajemen studio Daily Dose Pilates v2. Isinya diringkas dari
permintaan pemilik selama pengembangan Oktober sampai November 2026 dan dari perilaku sistem yang
sudah berjalan di branch `perbaikan_arsitektur`.

Dokumen terkait: [Architecture.md](./Architecture.md), [Rules.md](./Rules.md), [HANDOFF.md](./HANDOFF.md),
[DEPLOY.md](./DEPLOY.md), [FITUR_MODUL_DAN_FLOW_PER_ROLE.md](./FITUR_MODUL_DAN_FLOW_PER_ROLE.md).

> Bagian yang ditandai **Perlu konfirmasi** adalah asumsi yang diambil saat membangun fitur dan belum
> dikonfirmasi pemilik. Jangan diubah tanpa bertanya ke pemilik.

---

## 1. Latar belakang

Daily Dose Pilates menjalankan beberapa studio (cabang) pilates: Green Garden (GG), Muara Karang (MK),
Graha Family Surabaya (SBY), Untar Kampus 2 (UNTAR), dan Orange Groves PIK 2 (PIK). Sistem lama (V1,
Laravel, `dailydosepilates.com`) masih berjalan. V2 menggantikannya: website publik, aplikasi member,
dan workspace staf dalam satu aplikasi web.

Data V1 dipindahkan ke V2 dengan skrip migrasi (`apps/api/prisma/migrate-full-v1-to-v2.ts`, delta
`migrate-delta-catchup.ts`).

## 2. Pengguna dan peran

| Peran | Siapa | Inti kebutuhan |
| :--- | :--- | :--- |
| **Customer / Member** | Pelanggan studio | Beli paket, booking kelas sendiri, QR check-in, lihat sisa sesi, ulas instruktur |
| **Instruktur** | Pengajar | Jadwal sendiri, QR presensi, ketersediaan, payroll miliknya sendiri |
| **Admin** | Meja depan cabang | Roster kelas, check-in, booking dibantu, pembayaran, pengeluaran cabang |
| **Manager** | Kepala cabang | Seperti admin + memutus penyesuaian sesi, pembatalan terlambat, koreksi jam instruktur |
| **Owner** | Pemilik cabang tertentu | Laporan cabangnya (baca), memutus pembatalan terlambat |
| **Super Owner** | Pemilik utama | Semua cabang, Data Master, fee, modal, settlement, transfer honor |
| **Finance** | Keuangan | Laporan, ekspor, transfer honor instruktur |

Aturan kerahasiaan per peran ada di [Rules.md](./Rules.md#2-kerahasiaan-data-keuangan).

## 3. Kebutuhan fungsional

### 3.1 Website publik
- Landing page dalam bahasa Inggris. Hero dikelola dari CMS (disimpan sebagai `en-US`); FAQ tetap
  bahasa Indonesia.
- Halaman lokasi dengan foto cabang (diubah dari workspace/branches).
- Tombol WhatsApp CS: pilih cabang di pop-up yang sama, tanpa pindah halaman.

### 3.2 Akun member
- Daftar dan masuk dengan email/kata sandi atau **Login dengan Google**.
- Akun Google wajib melengkapi **nomor WhatsApp dan selfie** sebelum bisa membeli atau booking.
- Verifikasi identitas: **selfie saja** (tanpa KTP). Selfie ditolak berarti member mengulang foto.
- Admin/Manager bisa mereset kata sandi member (hanya akun berperan CUSTOMER).

### 3.3 Paket dan pembelian
- Paket punya jumlah sesi, masa berlaku (hari), harga, cabang (atau multi-cabang), dan tipe kelas.
- Paket berlaku di cabang paket itu **atau** cabang tempat dibeli.
- **Paket "Bawa Teman"** (mis. Double Trouble Deal): pemilik paket boleh menambah 1 kursi untuk teman
  (bukan member) di kelas yang sama. Kursi teman memakai 1 sesi paket. Bisa ditambahkan admin dari
  roster atau oleh member sendiri saat booking. Paket biasa ditolak bila nama yang sama dimasukkan dua
  kali di satu jadwal.
- **Paket Duet / Family** (dibuat developer lain): sesi paket dipakai bersama oleh member lain yang
  punya akun sendiri. Berbeda dari Bawa Teman.

### 3.4 Timetable dan kelas
- Staf membuat kelas per cabang (tipe kelas, studio/ruangan, instruktur, jam). Salin minggu, jadwal
  rutin, dan duplikat kelas tersedia.
- Form kelas **tidak memuat fee/honor apa pun**. Fee hanya dari Data Master.
- Kapasitas kelas = kapasitas cabang + tipe kelas dari **Data Master > Kuota & Kapasitas**; bila belum
  diatur, kapasitas bawaan tipe kelas dibatasi jumlah bed ruangan.
- Mengubah kapasitas di Data Master langsung menerapkan ke kelas yang belum berjalan, tidak pernah di
  bawah jumlah peserta terdaftar.
- Kelas berstatus Draf, Terbit, atau **Dikonfirmasi** bisa dibatalkan dari detail kelas (wajib alasan).
- Jadwal bentrok (instruktur atau ruangan) ditolak dengan rincian kelas yang bentrok.
- Angka "terisi" dihitung dari booking yang benar-benar ada (BOOKED, ATTENDED, NO_SHOW), bukan dari
  kolom penghitung lama.

### 3.5 Booking
- Member booking sendiri dari jadwal; admin bisa membantu dari roster kelas (tambah member satu tekan).
- Sesi **dipotong saat kelas selesai dan member hadir**, bukan saat booking.
- Pembatalan oleh staf (tombol X di roster/detail booking):
  - lebih dari batas H-12: langsung batal, sesi utuh;
  - kurang dari H-12 (atau booking yang terkunci Hadir sebelum kelas): menjadi **pengajuan** yang
    diputus Manager, Owner, atau Super Owner. Disetujui berarti sesi dikembalikan.
- Instruktur hanya melihat roster kelas yang ia ajar.

### 3.6 Check-in
- Staf memindai QR member di halaman Check-in. Memindai QR member dua kali di kelas yang sama mencatat
  kursi kedua (kursi teman).
- QR instruktur dipindai untuk presensi instruktur. **Hanya kelas yang presensi instrukturnya tercatat
  yang dibayar dan dihitung honornya.**
- QR bisa dikirim lewat WhatsApp (otomatis dan manual oleh admin).

### 3.7 Instruktur
- Halaman: Hari ini, Jadwal saya, Ketersediaan, Payroll.
- Payroll hanya data milik instruktur itu: kelas selesai yang sudah di-scan QR × fee, ditambah koreksi
  jam. Kelas yang belum di-scan tampil tanpa nominal ("Belum dihitung").
- Instruktur multi-cabang melihat semua cabangnya.
- Member mengulas instruktur (bintang + komentar) setelah kelas yang dihadiri; ulasan internal, dibaca
  Manager/Owner/Super Owner di Workspace > Ulasan.

### 3.8 Keuangan
- **Fee instruktur** diatur per instruktur × cabang × tipe kelas, dengan tanggal mulai berlaku, di
  detail instruktur (bagian "Fee per sesi") atau Data Master > Honor Instruktur. Belum diatur berarti
  fee bawaan Rp150.000 per jam.
- **Modal per sesi** diatur per cabang × tipe kelas (atau "semua tipe kelas") di Data Master > Modal per
  Sesi, dengan tanggal mulai berlaku.
- **Laba bulanan per cabang = omzet − modal paket terjual − pengeluaran cabang** (pembelian lunas mulai
  1 November 2026). Saat paket lunas, modal = sesi paket × modal per sesi cabang pembelian dan tipe
  kelas paket, tarif yang berlaku pada tanggal lunas; nilainya dibekukan di `modal_paket_terjual`
  sehingga perubahan tarif sesudahnya tidak mengubah bulan yang sudah lewat. Contoh pemilik: paket 20
  sesi Rp4.000.000, modal Rp80.000/sesi → modal Rp1.600.000, laba Rp2.400.000. Sesi terpakai dan sesi
  hangus tidak mengubah laba. Pembelian yang di-void membalik seluruh modalnya, dan refund membalik
  modal sisa sesinya, di bulan pembatalan/refund.
- Oktober 2026 dan sebelumnya tetap memakai aturan lama (sesi terpakai di kelas selesai × modal per
  sesi pada tanggal kelas) dan tidak dihitung ulang.
- **Kas payroll simpanan** per cabang (mulai November 2026): masuk = modal paket terjual, keluar =
  payroll instruktur + pembalikan modal. Payroll dibayar dari kas ini dan **tidak mengurangi laba**.
  Saldo awal, masuk, keluar, dan saldo akhir per cabang per bulan tampil di Beranda Owner dan halaman
  Keuangan.
- **Jurnal kas**: admin mencatat pengeluaran cabang; pengeluaran bisa ditandai "Dibayar oleh" Super Owner
  (uang pribadi, diganti saat settlement).
- **Settlement Super Owner**: porsi laba per cabang per Super Owner (persen, total 100%) + reimburse
  pengeluaran yang ia bayar.
- **Transfer honor KlikBCA**: Excel format Template MAT Multi Payroll berisi honor instruktur dari
  tanggal 1 sampai hari ini (pada tanggal 1: bulan lalu penuh). Rekening instruktur diisi di halaman
  yang sama. Berkas diolah Converter dan Checksum BCA sebelum diunggah.

### 3.9 Laporan
- Beranda Owner: omzet, modal paket terjual (bulan sebelum November 2026: modal sesi terpakai),
  payroll (dibayar dari kas payroll simpanan), pengeluaran, laba, kas payroll simpanan; total dan per
  cabang; tiga bulan terakhir.
- Laporan keuangan menurut rentang tanggal; tidak ada tutup buku.

## 4. Kebutuhan non-fungsional
- Bahasa antarmuka Indonesia (kecuali landing page Inggris).
- Zona waktu operasional Asia/Jakarta (WIB); laporan keuangan memakai batas hari UTC (lihat
  [Architecture.md](./Architecture.md#7-zona-waktu)).
- Semua perubahan penting tercatat di `audit_log`.
- Tampilan harus layak di ponsel (member dan admin meja depan).

## 5. Keputusan pemilik yang tercatat
1. **Database existing tidak boleh diubah.** Fitur baru memakai tabel baru tanpa relasi Prisma.
2. Fee instruktur hanya dari Data Master; admin tidak boleh tahu soal keuangan.
3. Honor dibayar hanya untuk kelas yang sudah di-scan QR instruktur.
4. Laba = omzet − modal − pengeluaran, bukan honor instruktur. Mulai pembelian yang lunas 1 November
   2026, modal diakui saat paket lunas (sesi paket × modal per sesi, dibekukan), dan payroll dibayar
   dari kas payroll simpanan per cabang (16 November 2026, menggantikan aturan pemakaian sesi dari
   1 November yang membuat November terlihat minus). Oktober 2026 dan sebelumnya tidak dihitung ulang.
5. Admin hanya boleh melihat omzet cabangnya sendiri; instruktur hanya fee dirinya sendiri.
6. Pembatalan kurang dari H-12 perlu persetujuan Manager atau Owner.
7. Paket tertentu boleh membawa teman; member juga bisa booking kursi teman sendiri. Jumlah teman per kelas diatur per paket di Data Master > Paket ("Maksimal teman per kelas", 0 sampai 5; 2 = datang bertiga) (17 November 2026).
8. Kursi teman memotong 1 sesi paket pemiliknya.
9. Batas pembatalan dan reschedule H-12 jam, semua cabang (diubah dari H-24 pada 5 November 2026; pembatalan staf kurang dari itu perlu persetujuan; member mengikuti
   batas yang sama).
10. Presensi member dilakukan dengan **staf memindai QR member**.
11. Login foto: menunggu gambar baru dari pemilik (lihat HANDOFF).
12. Penjualan tunai/kartu/manual staf wajib disetujui **Manager atau Super Owner**, dan bukan oleh
    orang yang mencatatnya (2 November 2026).
13. Kode unik transfer **tetap dihitung** sebagai omzet (2 November 2026).
14. Paket N hari yang aktif tanggal D berlaku **sampai 23.59 WIB tanggal D + N** (contoh: aktif 1
    November, 120 hari, berakhir 1 Maret 23.59 WIB) (2 November 2026).
16. Pembelian lunas hanya bisa dibatalkan (void) atau dipindah ke member lain oleh **Super Owner**,
    dengan kode alasan dan alasan minimal 20 karakter. Void membuat status pembelian CANCELLED (keluar
    dari omzet) dan paketnya tidak bisa dipakai; bila sesi sudah terpakai hanya void sebagian (sisa sesi
    dinolkan, omzet tetap). Semua tercatat di `pembelian_koreksi` dan audit log (11 November 2026).
17. Refund paket: sisa sesi dikembalikan prorata, harga final dibayar (setelah promo/voucher, tanpa kode
    unik) ÷ total sesi × sisa sesi. Diproses Admin, Manager, Owner, atau Super Owner di cabang pembelian,
    wajib bank, nomor dan nama rekening, alasan, dan bukti transfer; paket dinolkan; surat konfirmasi bisa
    dicetak (12 November 2026).
23. Honor instruktur bertingkat (30 November 2026): satu versi tarif instruktur (instruktur x cabang x tipe
    kelas x tanggal berlaku) boleh punya batas peserta. Customer hadir sampai batas itu memakai honor per jam
    biasa, di atas batas memakai honor per jam kedua. Customer hadir = booking yang hadir, ditambah kursi
    teman bila member pemiliknya hadir. Tanpa batas, honor tetap rata. Berlaku di semua perhitungan honor
    (payroll instruktur, ekspor KlikBCA, ringkasan Owner, laporan keuangan, kas payroll, koreksi jam).
24. Status pembayaran honor (30 November 2026): Super Owner/Finance mencatat transfer honor per bulan
    untuk instruktur terpilih dengan satu bukti transfer (wajib, foto/PDF). Nominal diambil dari hitungan
    sistem bulan itu dan disimpan; satu instruktur hanya bisa tercatat dibayar sekali per bulan. Bila honor
    berubah setelah dibayar (koreksi jam), selisihnya ditandai. Instruktur menerima notifikasi aplikasi dan
    WhatsApp, dan melihat status "Sudah ditransfer" di Payroll; bukti transfer hanya untuk Finance/Super Owner.
25. Honor ditransfer mengurangi kas dan dana aktual (30 November 2026): transfer honor yang dicatat di
    Status pembayaran honor wajib bertanggal (WIB, bawaan hari ini, tidak di masa depan, tidak sebelum
    tanggal 1 bulan honor) dan disimpan beserta rincian per cabang (tabel pembayaran_honor_cabang, satu
    transaksi). Pada bulan tanggal transfer itu, nominal per cabang mengurangi Dana aktual dan Kas payroll
    simpanan cabang (juga saldo awal bulan berikutnya); Laba tidak berubah. Honor terhutang belum
    ditransfer = payroll bulan itu − transfer untuk honor bulan itu, apa pun tanggal transfernya.
    Transfer yang tercatat sebelum rincian per cabang ada tidak mengurangi apa pun dan ditampilkan
    sebagai peringatan. Matriks verifikasi data: docs/sdlc/plans/2026-11-30-honor-ditransfer-kas-dana.md.
26. Teman dan chat member (30 November 2026, mengikuti fitur Limitless Fitness): member bisa mengajak
    berteman member lain yang check-in di kelas yang sama dalam 7 hari terakhir. "Tampilkan saya ke
    member lain" opt-in (bawaan mati) dan timbal balik; yang terlihat hanya nama, inisial, dan tahun
    bergabung (tanpa foto, nomor HP, email); staf tidak pernah tampil. Maksimal 30 ajakan per hari;
    saling mengajak langsung berteman; penolakan tidak diberitahukan dan ajakan ulang diabaikan 30 hari.
    Pesan teks (maksimal 1.000 karakter, 60 per menit) hanya antar teman; riwayat tetap bisa dibaca
    setelah berhenti berteman. Blokir menyembunyikan dua arah. Laporan (alasan 5 sampai 500 karakter,
    10 per menit) menyimpan 20 pesan terakhir, otomatis memblokir, dan memberi tahu Manager dan Owner
    cabang tempat mereka sekelas serta Super Owner; halaman Laporan member hanya untuk Manager, Owner,
    dan Super Owner (izin member-report:manage), tandai selesai wajib catatan tindakan.
27. Ingat saya (30 November 2026, direvisi hari yang sama): MEMBER selalu diingat. Login tidak hilang saat
    browser atau aplikasi ditutup dan diperpanjang otomatis setiap kali aplikasi dibuka, sampai
    AUTH_REFRESH_TTL_SECONDS sejak terakhir dibuka (produksi 1 tahun). STAF (admin, manager, owner, finance,
    instruktur, petugas check-in, super owner) wajib login lagi: cookie hilang saat browser ditutup, dan
    sesinya berakhir paling lama AUTH_STAFF_SESSION_SECONDS (bawaan 12 jam) sejak login walau browser
    tetap terbuka. Token akses 15 menit diperpanjang di latar belakang. Logout mencabut seluruh sesi
    perangkat itu walau token akses sudah habis.
    Revisi 12 Desember 2026: kotak "Ingat saya" di halaman login (password) untuk semua akun, tidak
    dicentang secara bawaan. Dicentang: cookie bertahan sampai AUTH_REFRESH_TTL_SECONDS dan sesi staf tidak
    kena batas 12 jam. Tidak dicentang: aturan di atas (member tetap selalu diingat). Penanda disimpan di
    server (awalan `i` pada `tokenFamilyHash`), tanpa kolom atau tabel baru. Login Google/HR Group tidak
    punya kotak ini. Di perangkat bersama, jangan centang "Ingat saya".
36. Persetujuan pembatalan kelas (23 Desember 2026): staf yang tidak berwenang memutus (Admin) hanya bisa
    langsung membatalkan kelas berpeserta 0 atau 1 (disetujui otomatis). Kelas dengan 2 peserta atau lebih,
    penuh atau belum, menjadi pengajuan (HTTP 202, tabel lepas `pengajuan_batal_kelas`): kelas tetap berjalan,
    peserta belum dikabari, dan Manager cabang, Owner pemilik cabang, serta Super Owner menerima notifikasi
    "Pembatalan kelas menunggu persetujuan" di kotak "Perlu tindakan" (`?tindakan=batal-kelas`). Penyetuju
    (kapabilitas `booking:late-cancel:decide`) membatalkan kelas berpeserta langsung dan memutus pengajuan:
    Setujui menjalankan pembatalan yang sama (booking dilepas, WhatsApp ke peserta dan instruktur), Tolak
    membiarkan kelas berjalan; pengaju dikabari. Satu pengajuan menunggu per kelas; keputusan diklaim atomik.
    Tanpa tabel, aturan lama berlaku (semua staf `class-slot:manage` membatalkan langsung).
35. Pembayaran DOKU per cabang (21 Desember 2026): tiap cabang (PT) memakai akun merchant DOKU sendiri
    untuk QRIS dan Virtual Account lewat DOKU Checkout, jadi uang langsung masuk ke rekening PT cabang itu.
    Hanya Super Owner yang mengisi Client ID dan Secret Key di halaman Cabang; Secret Key disimpan terenkripsi
    (AES-256-GCM, kunci env `DOKU_KEY`), tidak pernah dikirim balik ke browser atau ditulis ke audit log.
    Member membayar dari halaman pesanan (tab QRIS / Virtual Account, hanya muncul bila cabang aktif);
    nominal = nominal pesanan. Paket aktif otomatis lewat jalur verifikasi yang sama dengan admin, begitu
    notifikasi DOKU bertanda tangan sah (Client-Id menentukan cabang, HMAC atas badan mentah) atau cek status
    ke DOKU menyatakan SUCCESS. Nominal beda tidak mengaktifkan paket. Pembayaran setelah pesanan kedaluwarsa
    tidak diaktifkan otomatis, dicatat untuk ditinjau. QRIS contoh (palsu) di halaman pesanan dihapus.
    Kartu kredit belum. Tabel lepas `doku_cabang` dan `doku_transaksi`; tanpa tabel atau `DOKU_KEY`,
    hanya transfer bank.
34. Kunci pembatalan kurang dari 12 jam per cabang (16 Desember 2026, pertama dipakai di Untar): Owner
    atau Super Owner cabang menyalakan sakelar di halaman Cabang. Saat menyala, di bawah batas H-12 tidak
    ada jalan membatalkan: member tidak bisa mengajukan batal (kartu booking menampilkan aturannya), admin
    juga tidak bisa mengajukan atas nama member, termasuk izin sakit (galat `LATE_CANCELLATION_LOCKED`).
    Kelas tetap berjalan dan diselesaikan otomatis; sesi member yang tidak datang terpotong (NO_SHOW).
    Pembatalan sebelum H-12, ganti jadwal sebelum H-12, dan pindah jam di hari yang sama oleh admin tidak
    berubah. Pengajuan yang sudah masuk sebelum sakelar menyala tetap bisa diputus. Disimpan di tabel lepas
    `kunci_batal_cabang`; tanpa tabel, sakelar dianggap mati.
33. Finance cabang dan username staf (14 Desember 2026): akun Finance yang diberi cabang (kolom
    `user.preferredBranchId`) adalah Finance cabang: hanya melihat keuangan cabang itu (`finance:read`,
    `ledger:read`, tanpa `branch:all`), dan untuk awal tidak bisa mengubah data apa pun. Finance tanpa cabang
    tetap semua cabang dengan izin lama. Semua cek "Finance = semua cabang" di server kini mensyaratkan
    Finance tanpa cabang. Halaman baru Workspace > Laba cabang (`GET /finance/reports/branch-profit-detail`)
    menampilkan laba satu cabang satu bulan: pendapatan per paket (terjual, sesi, per sesi, modal), modal
    sesi, pengeluaran per kategori dan per item, dan fee instruktur per kelas. Laba = pendapatan paket +
    penjualan minuman − modal sesi − pengeluaran, memakai perhitungan yang sama dengan laporan laba; server
    mencocokkan setiap rincian dengan angka laba (`cocok`). Fee instruktur ditampilkan tetapi tidak
    mengurangi laba (keputusan 16 November 2026). Form Tambah Pengguna Baru punya kolom Username; email
    opsional bila username diisi, dan tanpa email kata sandi awal wajib. Tanpa tabel atau kolom baru.
32. Aset equipment (8 Desember 2026): Workspace > Aset equipment mencatat equipment per cabang (nama,
    merek, model, lokasi, kondisi, tanggal beli, catatan) dengan nomor aset dan stiker 50 x 30 mm berisi
    logo, nomor, QR, dan nama equipment seperti label yang sudah tertempel di studio. QR membuka detail aset
    di aplikasi (wajib login staf, aset cabang lain dijawab tidak ditemukan). Izin dicek di server:
    Admin dan Manager `asset:read` + `asset:create` (tambah saja, tidak melihat harga, tidak bisa ubah atau
    hapus); Owner dan Super Owner juga `asset:price` + `asset:manage`; Finance `asset:read` + `asset:price`
    (hanya mengisi harga). Harga tidak dikirim server ke akun tanpa `asset:price`. Hapus lunak, nomor tidak
    dipakai ulang, perubahan dicatat di audit log. Nomor otomatis = nomor angka tertinggi + 1 (5 digit),
    atau diisi manual. Cetak lewat jendela cetak browser, satu label per halaman 50 x 30 mm. Satu tabel
    baru `aset_peralatan` tanpa relasi. Asumsi yang belum dikonfirmasi pemilik: Manager disamakan dengan
    Admin, harga disembunyikan dari Admin dan Manager, ukuran stiker 50 x 30 mm.
31. Pantau chat member (6 Desember 2026): Super Owner bisa melihat semua percakapan dan pertemanan antar
    member di fitur Teman, termasuk isi chat (Workspace > Pantau chat member). Hanya Super Owner: izin
    `member-chat:monitor` dan peran SUPER_OWNER dicek di server, Owner/Manager/Admin ditolak 403. Daftar
    percakapan per pasangan member (jumlah pesan, pesan terakhir, status pertemanan, blokir), daftar
    pertemanan (berteman, menunggu, ditolak, dibatalkan), saring per member, halaman 30 baris dan isi chat
    50 pesan per halaman. Membuka chat tidak menandai pesan dibaca. Tanpa log audit (keputusan pemilik).
    Member diberi tahu lewat S&K pasal 15 (versi 2026-12-06, member diminta menyetujui ulang); tidak ada
    keterangan di halaman chat (keputusan pemilik). Tanpa tabel baru.
    Satu klik (7 Desember 2026): "Chat member" ada di menu utama Super Owner dan halaman langsung membuka
    tab "Aktif 24 jam": pasangan yang berkirim pesan dalam 24 jam terakhir, masing-masing dengan 5 pesan
    terbaru langsung terlihat tanpa membuka dialog.
30. Paket khusus instruktur (4 Desember 2026): Super Owner bisa membatasi paket supaya hanya bisa
    dipakai di kelas yang diajar instruktur tertentu (satu atau lebih). Kosong berarti semua instruktur
    (perilaku lama). Aturan dicek server di booking member, booking staf, walk-in, pindah jam, dan ubah
    jadwal (kode PACKAGE_INSTRUCTOR_MISMATCH); kelas tanpa instruktur tidak bisa dipakai paket khusus.
    Booking yang sudah ada tidak dibatalkan bila daftar instruktur paket diubah atau instruktur kelas
    diganti. Nama instruktur tampil di katalog dan detail paket publik supaya member tahu sebelum membeli.
    Data di tabel baru `paket_instruktur` tanpa relasi.
    Jadwal member (5 Desember 2026): bila semua paket aktif member yang bisa dipakai adalah paket khusus
    instruktur, halaman Jadwal dan "Kelas minggu ini" di beranda member hanya menampilkan kelas instruktur
    paket-paket itu, dengan keterangan nama instrukturnya. Disaring di server (`GET /me/class-schedule`,
    wajib login). Member tanpa paket aktif, atau yang punya minimal satu paket untuk semua instruktur,
    tetap melihat semua kelas; katalog publik tidak berubah.
29. Bahasa tampilan (30 November 2026): Indonesia (bawaan), Inggris, dan Mandarin (aksara sederhana).
    Tombol bahasa selalu terlihat di header dan halaman login, bisa diganti kapan saja, pilihan
    disimpan 1 tahun di browser dan, untuk akun yang login, di akun (tabel `preferensi_bahasa`) supaya
    ikut ke perangkat lain. Semua halaman member, publik, dan staf sudah diterjemahkan. Notifikasi
    aplikasi, WhatsApp, dan email memakai bahasa akun penerima (bawaan Indonesia). Pengecualian dan bukti
    di docs/sdlc/plans/2026-11-30-bahasa-tracker.md.
28. Foto profil (30 November 2026): setiap akun bisa mengunggah foto muka (kamera depan atau galeri;
    JPG/PNG/WEBP, minimal 160 x 160 piksel, maksimal 8 MB) sebagai foto profil. Terlihat oleh pemiliknya
    dan staf dengan izin data member/pengguna (untuk mengenali member di studio); tidak pernah oleh member
    lain. Foto profil tidak mengubah status verifikasi selfie.
22. Persetujuan otomatis transfer dari foto bukti (23 November 2026, keputusan pemilik setelah
    diberi tahu risikonya: foto bisa diedit). Disetujui otomatis hanya bila semua terpenuhi: transfer bank
    dengan nominal unik; foto (bukan PDF) belum pernah dipakai pesanan lain; teks foto (OCR lokal) memuat
    nominal unik persis; waktu transfer di foto tidak sebelum pesanan dibuat dan tidak sesudah bukti
    diunggah. Pembaruan 27 November 2026: OCR dibaca hingga 4 putaran (gambar asli dan gambar diperbesar,
    abu-abu, dibalik untuk mode gelap), salah baca angka dirapikan, tanggal tanpa tahun dikenali; bila jam
    tidak terbaca, tanggal di rentang pesanan cukup, dan bila tanggal juga tidak terbaca, tulisan
    "Berhasil"/"Sukses" cukup. Jam atau tanggal yang terbaca di luar rentang tetap ditolak. Selain itu
    bukti tetap diperiksa staf. Tercatat di audit log
    (`payment.auto_approved_from_proof`). Matikan dengan `AUTO_APPROVE_BUKTI=false`.
18. Paket perpanjangan masa aktif (16 November 2026): paket 0 sesi (ditandai "Perpanjangan masa
    aktif" di Data Master > Paket, harga diisi di sana, mis. Rp150.000) menambah 30 hari pada masa
    berlaku 1 paket member yang dipilih. Maksimal 3 kali per paket; pembelian ke-4 ditolak. Paket aktif:
    bisa dibeli member sendiri atau dicatat admin pada 14 hari terakhir masa berlaku (24 November 2026).
    Paket yang sudah kedaluwarsa tetapi masih bersisa sesi (25 November 2026): hanya dicatat admin
    (tombol "Perpanjang berbayar" di halaman paket member dan di Paket habis & renewal), wajib bukti
    pembayaran saat disetujui di antrean Pembayaran, lalu aktif lagi 30 hari dari hari disetujui. Paket
    tanpa sisa sesi atau yang dibekukan tidak bisa diperpanjang. Modal Rp0, jadi seluruh nilainya masuk
    laba. Void mengembalikan 30 hari itu.
15. Presensi instruktur lewat scan QR diterima mulai 45 menit sebelum kelas sampai 10 menit setelah
    kelas **mulai** (kelas 10.00 masih bisa scan 10.10). Scan setelah jam mulai tercatat sebagai anomali
    "Instruktur Check-in Terlambat" di Laporan Keuangan > Rekonsiliasi (5 November 2026).
19. Ganti jadwal member yang diajukan sebelum batas H-12 **langsung disetujui** bila kelas tujuan
    masih ada tempat; booking pindah saat itu juga dan tercatat di audit log
    (`reschedule.auto_approved`). Kurang dari H-12 member tetap tidak bisa ganti jadwal sendiri
    (22 November 2026).
20. Member boleh **mengajukan sendiri** pembatalan kurang dari H-12 dari kartu bookingnya ("Ajukan
    pembatalan"). Pengajuan memakai record yang sama dengan pengajuan staf (`session_adjust_request`,
    kode `LATE_CANCELLATION`), server memeriksa booking itu milik member, dan Manager, Owner, atau
    Super Owner memutuskannya di kotak masuk staf. Booking tetap terjadwal sampai diputus
    (22 November 2026).
21. QR kehadiran member dibuka **45 menit sebelum kelas** sampai kelas selesai, sama di semua jalur
    (QR tetap, pass per booking, catat manual). Instruktur tetap 45 menit sebelum sampai 10 menit
    setelah kelas mulai (22 November 2026).

## 6. Perlu konfirmasi (asumsi saat membangun)

Sudah dikonfirmasi pemilik pada 1 November 2026 (dipindah ke bagian 5): laba dikurangi pengeluaran,
kursi teman memotong 1 sesi, modal sesi mengikuti pemakaian, batas pembatalan H-24, presensi member
lewat scan QR oleh staf.

| # | Asumsi yang masih berlaku | Dipakai di |
| :--- | :--- | :--- |
| 1 | Fee dihitung per jam (dibulatkan, minimal 1 jam). Kelas 1 jam = 1 sesi. | `instructor-fee-calculator.ts` |
| 2 | Kapasitas dari Data Master menang atas jumlah bed ruangan. | `slot-kelas.service.ts` |
| 3 | Hanya untuk bulan sebelum November 2026: sesi "tidak hadir" (NO_SHOW) ikut dihitung modal karena sesinya tetap terpotong. | `modal-sesi.service.ts` |
| 4 | Hanya untuk bulan sebelum November 2026: modal sesi memakai tarif cabang dan tipe kelas **kelas yang dihadiri**. Mulai November: cabang pembelian dan tipe kelas paket. | `modal-sesi.service.ts` |
| 5 | "Payroll yang dibayar" untuk kas payroll simpanan = payroll instruktur bulan itu seperti di Beranda Owner (honor kelas selesai + koreksi jam), karena aplikasi belum mencatat tanggal transfer honor. | `ringkasan-keuangan.service.ts` |
| 6 | Batas bulan modal sama dengan batas bulan omzet (tanggal UTC, jam 07.00 WIB), supaya omzet dan modal satu pembayaran selalu di bulan yang sama. | `modal-sesi.service.ts` |
| 7 | Void sebagian (sesi sudah terpakai, sisa dinolkan tanpa uang kembali) diperlakukan seperti sesi hangus: tidak ada pembalikan modal. | `modal-sesi.service.ts` |
