# Deploy produksi

Image aplikasi dibangun oleh GitHub Actions dan dikirim ke GHCR (`ghcr.io/ridho15/dailydose-v2-app`).
Server produksi tidak lagi membangun apa pun: ia hanya menarik image jadi lalu menjalankannya. Server ini dipakai
bersama banyak proyek lain, dan build 10 menit di sana membuat semuanya melambat.

## Cara deploy

**Lewat GitHub** (disarankan): Actions, Deploy production, Run workflow, pilih branch `perbaikan_arsitektur` atau `main`.

**Lewat tag rilis:**

```bash
git tag v2026.10.29
git push origin v2026.10.29
```

Push biasa ke branch **tidak** memicu deploy.

Urutannya: typecheck dan tes unit, bangun dan kirim image, lalu server menarik image itu dan menjalankannya.
Opsi saat menjalankan manual: `run_tests` (matikan hanya untuk perbaikan darurat) dan `deploy` (matikan untuk hanya
membangun dan mengirim image).

## Persiapan satu kali

1. **Secret repository yang sudah dipakai** (Settings, Secrets and variables, Actions): `SERVER_HOST`, `SERVER_USER`,
   `SERVER_SSH_KEY`, `SERVER_PORT` (opsional), `PROJECT_PATH` (bawaan `/var/www/dailydose_v2`).
2. **Client ID Google** sudah tersimpan di kode sebagai bawaan (`apps/web/app/lib/google-client-id.ts` dan
   `apps/api/src/identity/provider-adapters.ts`); nilainya publik. Variabel repository `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
   dan `GOOGLE_CLIENT_ID` di `.env.production` hanya perlu diisi bila ingin memakai Client ID lain, dan keduanya
   harus sama. Client secret tidak dipakai.
3. **Environment `production`** (Settings, Environments): dibuat otomatis pada deploy pertama. Tambahkan
   "Required reviewers" bila ingin persetujuan manual sebelum server disentuh.
4. **Paket GHCR**: dibuat otomatis oleh workflow dan bersifat privat. Server menariknya dengan token singkat dari
   workflow (`GITHUB_TOKEN`), lalu logout; tidak ada token permanen di server. Setelah image pertama terkirim,
   buka paket `dailydose-v2-app` di GitHub dan pastikan repositori ini terdaftar pada "Manage Actions access".

## Deploy pertama: lakukan bertahap

1. Jalankan workflow dengan `deploy` **dimatikan**. Ini hanya menguji tes dan build di GitHub, lalu mengirim image ke GHCR.
   Periksa tidak ada peringatan soal `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, dan paket `dailydose-v2-app` muncul di GitHub.
2. Pada jam sepi, jalankan lagi dengan `deploy` **dinyalakan** (atau tekan "Re-run" untuk job deploy).
3. Setelah aplikasi sehat, hapus image lama hasil build di server agar disk lega (cukup sekali):
   `docker rmi dailydose-v2-app:dev`
   (abaikan bila namanya berbeda; cek dengan `docker image ls | grep dailydose`).

Deploy pertama di server tetap perlu menarik image sekitar 1 GB; berikutnya hanya layer yang berubah.

## Yang terjadi di server

`update.sh --pull --tag sha-xxxxxxx` (dipanggil workflow):

1. Menyamakan berkas compose dan skrip dengan commit yang dideploy.
2. Menarik `ghcr.io/ridho15/dailydose-v2-app:sha-xxxxxxx`, menyimpan versi yang berjalan sebagai tag `previous`, lalu
   menandai versi baru sebagai `production`.
3. `docker compose up -d --remove-orphans --no-build` (tanpa build), lalu menunggu container sehat. Bila tidak sehat
   dalam 2 menit, skrip gagal dan job GitHub menjadi merah.
4. Mencatat tag di `.deployed-version` dan menyimpan hanya 3 versi `sha-*` terbaru.

## Tabel baru

Skema hanya disinkronkan otomatis pada start pertama (`docker-entrypoint.sh`, berkas penanda
`.bootstrapped_schema`). Tabel yang ditambahkan sesudahnya dibuat sekali secara manual, atau dengan satu kali deploy
memakai `FORCE_DB_SYNC=true`. Pernyataan di bawah hanya membuat tabel baru; tabel lama tidak disentuh.

`ulasan_instruktur` (ulasan member untuk instruktur, Oktober 2026):

```sql
CREATE TABLE `ulasan_instruktur` (
    `id` CHAR(36) NOT NULL,
    `bookingId` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `classSlotId` CHAR(36) NOT NULL,
    `instructorId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `rating` TINYINT NULL,
    `comment` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ulasan_instruktur_bookingId_key`(`bookingId`),
    INDEX `ulasan_instruktur_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `ulasan_instruktur_instructorId_createdAt_idx`(`instructorId`, `createdAt`),
    INDEX `ulasan_instruktur_branchId_createdAt_idx`(`branchId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`porsi_owner_cabang` dan `pembayar_pengeluaran` (settlement Super Owner di Jurnal kas, Oktober 2026):

```sql
CREATE TABLE `porsi_owner_cabang` (
    `id` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `ownerId` CHAR(36) NOT NULL,
    `porsiBp` INTEGER NOT NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `porsi_owner_cabang_branchId_ownerId_key`(`branchId`, `ownerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `pembayar_pengeluaran` (
    `id` CHAR(36) NOT NULL,
    `otherCostId` CHAR(36) NOT NULL,
    `dibayarOlehId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `pembayar_pengeluaran_otherCostId_key`(`otherCostId`),
    INDEX `pembayar_pengeluaran_dibayarOlehId_idx`(`dibayarOlehId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`rekening_instruktur` (rekening tujuan transfer honor untuk berkas KlikBCA Multi Payroll, Oktober 2026):

```sql
CREATE TABLE `rekening_instruktur` (
    `instructorId` CHAR(36) NOT NULL,
    `bankName` VARCHAR(64) NOT NULL,
    `swiftCode` VARCHAR(11) NOT NULL,
    `accountNumber` VARCHAR(34) NOT NULL,
    `accountName` VARCHAR(70) NOT NULL,
    `email` VARCHAR(191) NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`instructorId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`modal_sesi` (modal per sesi per cabang dan tipe kelas, dasar laba bulanan, Oktober 2026):

```sql
CREATE TABLE `modal_sesi` (
    `id` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `classTypeId` CHAR(36) NULL,
    `modalPerSesiRp` INTEGER NOT NULL,
    `effectiveDate` DATE NOT NULL,
    `createdById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `modal_sesi_branchId_classTypeId_effectiveDate_idx`(`branchId`, `classTypeId`, `effectiveDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`kapasitas_kelas_cabang` (kapasitas kelas per cabang dan tipe kelas dari Data Master, Oktober 2026):

```sql
CREATE TABLE `kapasitas_kelas_cabang` (
    `id` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `classTypeId` CHAR(36) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `kapasitas_kelas_cabang_branchId_classTypeId_key`(`branchId`, `classTypeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`paket_bawa_teman` dan `booking_teman` (paket yang boleh membawa teman, November 2026):

```sql
CREATE TABLE `paket_bawa_teman` (
    `packageId` CHAR(36) NOT NULL,
    `maksTeman` INTEGER NOT NULL DEFAULT 1,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`packageId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `booking_teman` (
    `bookingId` CHAR(36) NOT NULL,
    `packageId` CHAR(36) NOT NULL,
    `namaTeman` VARCHAR(128) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`bookingId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`paket_masa_jual` (tanggal "Mulai berlaku" dan "Berakhir" paket di katalog, 10 November 2026).
Tanpa tabel ini paket tetap tampil dan bisa dibeli seperti biasa; tanggalnya saja yang tidak tersimpan.

```sql
CREATE TABLE `paket_masa_jual` (
    `packageId` CHAR(36) NOT NULL,
    `mulai` DATE NULL,
    `berakhir` DATE NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`packageId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`pembelian_koreksi` (batalkan/pindah pembelian oleh Super Owner, 11 November 2026). Tanpa tabel ini
tombol koreksi gagal; laporan lain tetap jalan.

```sql
CREATE TABLE `pembelian_koreksi` (
    `id` CHAR(36) NOT NULL,
    `purchaseId` CHAR(36) NOT NULL,
    `jenis` VARCHAR(16) NOT NULL,
    `kodeAlasan` VARCHAR(32) NOT NULL,
    `alasan` VARCHAR(500) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `dariUserId` CHAR(36) NULL,
    `keUserId` CHAR(36) NULL,
    `branchId` CHAR(36) NOT NULL,
    `nominalRp` INTEGER NOT NULL,
    `paidAt` DATETIME(3) NULL,
    `sisaSesiSebelum` INTEGER NOT NULL DEFAULT 0,
    `sesiTerpakai` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pembelian_koreksi_purchaseId_idx`(`purchaseId`),
    INDEX `pembelian_koreksi_branchId_createdAt_idx`(`branchId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`refund_paket` (refund sisa sesi paket member, 12 November 2026). **Buat sebelum deploy**; tanpa tabel ini
tombol refund gagal, fitur lain tetap jalan.

```sql
CREATE TABLE `refund_paket` (
    `id` CHAR(36) NOT NULL,
    `customerPackageId` CHAR(36) NOT NULL,
    `purchaseId` CHAR(36) NULL,
    `userId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `namaPaket` VARCHAR(191) NOT NULL,
    `hargaDibayarRp` INTEGER NOT NULL,
    `totalSesi` INTEGER NOT NULL,
    `sisaSesi` INTEGER NOT NULL,
    `nominalRefundRp` INTEGER NOT NULL,
    `bankName` VARCHAR(64) NOT NULL,
    `nomorRekening` VARCHAR(40) NOT NULL,
    `namaRekening` VARCHAR(128) NOT NULL,
    `buktiExt` VARCHAR(8) NULL,
    `alasan` VARCHAR(500) NOT NULL,
    `bookingDibatalkan` INTEGER NOT NULL DEFAULT 0,
    `actorId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `refund_paket_customerPackageId_idx`(`customerPackageId`),
    INDEX `refund_paket_branchId_createdAt_idx`(`branchId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`paket` (kolom `is_shareable` untuk paket bersama / Duet / Family, Oktober 2026) dan `paket_pelanggan_anggota`:

```sql
ALTER TABLE `paket` ADD COLUMN `is_shareable` BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE `paket_pelanggan_anggota` (
    `id` CHAR(36) NOT NULL,
    `customer_package_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `relationship` VARCHAR(32) NULL,
    `added_by_id` CHAR(36) NOT NULL,
    `added_by_role` VARCHAR(20) NOT NULL DEFAULT 'ADMIN',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `paket_pelanggan_anggota_customer_package_id_user_id_key`(`customer_package_id`, `user_id`),
    INDEX `paket_pelanggan_anggota_user_id_idx`(`user_id`),
    INDEX `paket_pelanggan_anggota_customer_package_id_idx`(`customer_package_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `paket_pelanggan_anggota_customer_package_id_fkey` FOREIGN KEY (`customer_package_id`) REFERENCES `paket_pelanggan`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `paket_pelanggan_anggota_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`notification` (notifikasi in-app persisten untuk pengguna, November 2026):

```sql
CREATE TABLE IF NOT EXISTS `notification` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NULL,
    `eventKey` VARCHAR(128) NOT NULL,
    `category` VARCHAR(32) NOT NULL,
    `tone` VARCHAR(16) NOT NULL DEFAULT 'INFO',
    `title` VARCHAR(191) NOT NULL,
    `message` TEXT NOT NULL,
    `href` VARCHAR(255) NULL,
    `metadataMasked` JSON NULL,
    `readAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `notification_userId_eventKey_key`(`userId`, `eventKey`),
    INDEX `notification_userId_readAt_createdAt_idx`(`userId`, `readAt`, `createdAt`),
    INDEX `notification_branchId_createdAt_idx`(`branchId`, `createdAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `notification_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `cabang`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`akun_grup_tautan` (tautan Akun HR Group ke user lokal, November 2026). Login HR Group tetap jalan tanpa tabel
ini, tetapi tautan tidak tersimpan sehingga pencocokan diulang tiap login:

```sql
CREATE TABLE `akun_grup_tautan` (
    `id` CHAR(36) NOT NULL,
    `hrgSub` VARCHAR(64) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `akun_grup_tautan_hrgSub_key`(`hrgSub`),
    INDEX `akun_grup_tautan_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`modal_paket_terjual` (snapshot modal paket yang lunas mulai 1 November 2026, dasar laba dan kas payroll simpanan,
November 2026). Satu baris per pembelian: sesi paket x modal per sesi yang berlaku pada tanggal lunas. Baris dibuat saat
pembayaran disetujui, dan untuk pembelian November yang lunas sebelum deploy, saat laporan keuangan pertama kali
dibuka. Tanpa tabel ini laporan tetap jalan, tetapi modal dihitung ulang dari tarif saat ini setiap kali dibuka, jadi
mengubah Modal per Sesi akan ikut mengubah bulan yang sudah lewat. Buat tabel ini **sebelum** ada yang mengubah tarif
Modal per Sesi:

```sql
CREATE TABLE `modal_paket_terjual` (
    `purchaseId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `classTypeId` CHAR(36) NULL,
    `sesi` INTEGER NOT NULL,
    `modalPerSesiRp` INTEGER NOT NULL,
    `modalTotalRp` INTEGER NOT NULL,
    `modalSesiId` CHAR(36) NULL,
    `paidAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `modal_paket_terjual_branchId_paidAt_idx`(`branchId`, `paidAt`),
    PRIMARY KEY (`purchaseId`)

`paket_perpanjangan` dan `perpanjangan_paket` (paket "Perpanjangan masa aktif": Rp150.000, 0 sesi, menambah
masa berlaku satu paket member yang masih aktif 30 hari, paling banyak 3 kali per paket, 16 November 2026).
`paket_perpanjangan` menandai Paket mana yang berjenis perpanjangan; `perpanjangan_paket` mencatat paket target
tiap pembelian, kapan diterapkan (saat lunas, sekali), dan kapan ditarik (saat pembelian dibatalkan Super Owner).
Tanpa kedua tabel ini semua paket tetap berjalan seperti biasa; centang "Perpanjangan masa aktif" di Data Master
ditolak dengan pesan yang jelas. Paket perpanjangannya dibuat admin sendiri di Data Master > Paket (tidak di-seed).

```sql
CREATE TABLE `paket_perpanjangan` (
    `packageId` CHAR(36) NOT NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`packageId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `perpanjangan_paket` (
    `id` CHAR(36) NOT NULL,
    `purchaseId` CHAR(36) NOT NULL,
    `targetCustomerPackageId` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `hari` INTEGER NOT NULL,
    `validUntilBefore` DATETIME(3) NULL,
    `validUntilAfter` DATETIME(3) NULL,
    `appliedAt` DATETIME(3) NULL,
    `rolledBackAt` DATETIME(3) NULL,
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `perpanjangan_paket_purchaseId_key`(`purchaseId`),
    INDEX `perpanjangan_paket_targetCustomerPackageId_idx`(`targetCustomerPackageId`),
    INDEX `perpanjangan_paket_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`bukti_sidik` (persetujuan otomatis transfer dari foto bukti, November 2026). Menyimpan sidik SHA-256 foto bukti
supaya foto yang sama tidak bisa dipakai untuk dua pesanan. **Tanpa tabel ini persetujuan otomatis tidak berjalan**
(semua bukti tetap diperiksa staf seperti biasa). Fitur bisa dimatikan dengan env `AUTO_APPROVE_BUKTI=false`.

```sql
CREATE TABLE `bukti_sidik` (
    `proofId` CHAR(36) NOT NULL,
    `purchaseId` CHAR(36) NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `hasil` VARCHAR(32) NOT NULL,
    `waktuBukti` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `bukti_sidik_sha256_idx`(`sha256`),
    INDEX `bukti_sidik_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`proofId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`petugas_checkin` (peran Petugas Check-in untuk sales/OB, 25 November 2026). Menandai akun staf yang hanya boleh
memindai QR dan mencatat kehadiran manual di satu cabang. **Tanpa tabel ini akun petugas tidak bisa dibuat** (menu
Petugas Check-in menjawab 503); akun staf lain tidak terpengaruh.

```sql
CREATE TABLE `petugas_checkin` (
    `userId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `createdById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `petugas_checkin_branchId_idx`(`branchId`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`barang_minuman` dan `mutasi_stok_minuman` (stok minuman, 25 November 2026). Master barang minuman dan catatan
barang masuk/keluar per cabang. Barang masuk otomatis menulis pengeluaran kas (`other_cost`, kategori `MINUMAN`);
penjualan minuman ikut dihitung di laporan laba. **Tanpa kedua tabel ini menu Stok Minuman menjawab 503** dan laporan
laba berjalan seperti biasa (penjualan minuman Rp0).

```sql
CREATE TABLE `barang_minuman` (
    `id` CHAR(36) NOT NULL,
    `nama` VARCHAR(80) NOT NULL,
    `satuan` VARCHAR(20) NOT NULL,
    `hargaJualRp` INTEGER NULL,
    `aktif` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mutasi_stok_minuman` (
    `id` CHAR(36) NOT NULL,
    `barangId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `jenis` VARCHAR(20) NOT NULL,
    `jumlah` INTEGER NOT NULL,
    `hargaSatuanRp` INTEGER NOT NULL DEFAULT 0,
    `totalRp` INTEGER NOT NULL DEFAULT 0,
    `tanggal` DATE NOT NULL,
    `catatan` VARCHAR(200) NULL,
    `otherCostId` CHAR(36) NULL,
    `createdById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mutasi_stok_minuman_branchId_barangId_idx`(`branchId`, `barangId`),
    INDEX `mutasi_stok_minuman_branchId_tanggal_idx`(`branchId`, `tanggal`),
    INDEX `mutasi_stok_minuman_jenis_tanggal_idx`(`jenis`, `tanggal`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`persetujuan_syarat` (bukti persetujuan Syarat & Ketentuan, 25 November 2026). Mencatat kapan member
menyetujui syarat saat mendaftar, saat checkout, dan saat staf mencatat penjualan,. Tanpa tabel ini
pendaftaran dan checkout tetap jalan (persetujuan tetap wajib dicentang) tetapi tidak tercatat, dan
member lama tidak diminta menyetujui ulang.

```sql
CREATE TABLE `persetujuan_syarat` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `jenis` VARCHAR(20) NOT NULL,
    `versi` VARCHAR(20) NOT NULL,
    `purchaseId` CHAR(36) NULL,
    `dicatatOleh` CHAR(36) NULL,
    `userAgent` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `persetujuan_syarat_userId_jenis_versi_idx`(`userId`, `jenis`, `versi`),
    INDEX `persetujuan_syarat_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`nota_pengeluaran` (nota wajib untuk pengeluaran, 26 November 2026). Menandai pengeluaran yang punya
foto/PDF nota (berkasnya di penyimpanan privat, kunci `expense-receipts/<id other_cost>.<ext>`). Tanpa
tabel ini pengeluaran baru tetap wajib nota dan notanya tetap bisa dibuka, tetapi daftar Jurnal kas
belum bisa menandai mana yang sudah ada notanya.

```sql
CREATE TABLE `nota_pengeluaran` (
    `otherCostId` CHAR(36) NOT NULL,
    `storageKey` VARCHAR(200) NOT NULL,
    `mimeType` VARCHAR(60) NOT NULL,
    `ukuranByte` INTEGER NOT NULL,
    `diunggahOleh` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`otherCostId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`syarat_terkirim_wa` (pembelian baru di meja depan, 28 November 2026). Menandai pembelian yang
member-nya sudah dikirimi pesan terima kasih + Syarat & Ketentuan lewat tombol WhatsApp. Tanpa tabel ini
daftar "Pembelian baru" tetap tampil, tetapi tombol WhatsApp tidak bisa menandai "sudah dikirim", jadi
semua pembelian sejak 21 November 2026 tetap tampil.

```sql
CREATE TABLE `syarat_terkirim_wa` (
    `purchaseId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `dikirimOleh` CHAR(36) NULL,
    `dikirimPada` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `syarat_terkirim_wa_branchId_idx`(`branchId`),
    PRIMARY KEY (`purchaseId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`wa_tertaut_sesi` (WhatsApp otomatis dari nomor Admin, 28 November 2026). Admin cabang menautkan
WhatsApp-nya di Profil Saya > WhatsApp otomatis (scan QR dari HP, seperti WhatsApp Web). Setelah itu
penjadwal (job `member-whatsapp`, tiap 15 menit) mengirim dari nomor admin tersebut ke member cabangnya:
akun baru terdaftar (S&K), terima kasih setelah pembelian lunas (S&K), dan pengingat kelas H-24 jam.
Pesan WhatsApp lama yang punya cabang (QR kehadiran, pengingat masa berlaku paket, kelas dibatalkan manual
atau otomatis, ringkasan admin/owner, pengajuan batal) juga dikirim dari nomor admin cabangnya bila
tersambung; tanpa admin tersambung tetap lewat penyedia lama (Meta atau MOCK). QR kehadiran otomatis
ditahan sampai ada jalur kirim sungguhan.
Kolom `data` berisi kunci sesi WhatsApp terenkripsi; kunci sesi setara akses penuh ke akun WhatsApp admin.

Syarat agar jalan:
- `WA_SESSION_KEY`: rahasia acak minimal 32 karakter (mis. `openssl rand -base64 48`). Jangan diganti
  setelah ada admin tersambung: sesi lama tidak bisa dibuka lagi dan admin harus scan ulang.
- `SCHEDULER_ENABLED=true` (sudah dipakai job lain) dan server bisa mengakses `web.whatsapp.com` (WebSocket).
- Hanya satu instance API (sesi WhatsApp disimpan di memori proses yang sedang jalan).
- Matikan pesan otomatis ke member dengan `WA_OTOMATIS_MEMBER=false`.
Pustaka tidak resmi (Baileys): nomor admin berisiko diblokir WhatsApp bila mengirim terlalu banyak; pesan
dikirim berjeda 4-10 detik per nomor dan hanya untuk kejadian baru (akun/pembelian 6 jam terakhir).

```sql
CREATE TABLE `wa_tertaut_sesi` (
    `userId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NULL,
    `nomor` VARCHAR(32) NULL,
    `status` VARCHAR(20) NOT NULL,
    `data` LONGTEXT NULL,
    `terakhirAktif` DATETIME(3) NULL,
    `terakhirGalat` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `wa_tertaut_sesi_branchId_status_idx`(`branchId`, `status`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`tarif_honor_bertingkat` (honor instruktur bertingkat menurut jumlah customer hadir, 30 November 2026).
Menempel ke satu versi tarif `instructor_fee`: customer hadir sampai `batasPeserta` memakai tarif biasa,
di atasnya memakai `feePerJamAtasRp`. Customer hadir = booking yang hadir, ditambah kursi teman bila member
pemiliknya hadir. Tanpa tabel ini semua tarif tetap rata dan form Data Master menolak tarif bertingkat.

```sql
CREATE TABLE `tarif_honor_bertingkat` (
    `feeId` CHAR(36) NOT NULL,
    `batasPeserta` INTEGER NOT NULL,
    `feePerJamAtasRp` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`feeId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`pembayaran_honor` (status pembayaran honor instruktur per bulan, 30 November 2026). Satu baris per
instruktur per bulan: nominal yang ditransfer dan bukti transfernya (berkas di penyimpanan privat,
`payroll-proofs/<batchId>.<ext>`; satu bukti bisa untuk beberapa instruktur). Tanpa tabel ini status
"Sudah dibayar" tidak bisa dicatat dan instruktur tidak menerima notifikasi honor ditransfer.

```sql
CREATE TABLE `pembayaran_honor` (
    `id` CHAR(36) NOT NULL,
    `batchId` CHAR(36) NOT NULL,
    `periode` CHAR(7) NOT NULL,
    `instructorId` CHAR(36) NOT NULL,
    `jumlahRp` INTEGER NOT NULL,
    `buktiKey` VARCHAR(200) NOT NULL,
    `buktiMime` VARCHAR(60) NOT NULL,
    `dibayarOleh` CHAR(36) NULL,
    `dibayarPada` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `pembayaran_honor_instructorId_periode_key`(`instructorId`, `periode`),
    INDEX `pembayaran_honor_periode_idx`(`periode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

`pembayaran_honor_cabang` (rincian transfer honor per cabang, 30 November 2026). Dibuat bersamaan dengan
baris `pembayaran_honor` dalam satu transaksi. Jumlahnya mengurangi Kas payroll simpanan dan Dana aktual
cabang pada bulan tanggal transfer; Laba tidak berubah. Tabel `pembayaran_honor` tidak diubah. Tanpa
tabel ini ringkasan Owner tetap jalan seperti sebelumnya dan pencatatan transfer baru ditolak (503).
Jalankan SQL ini sebelum image baru dipasang. Rollback: `DROP TABLE pembayaran_honor_cabang;`.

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

Fitur teman dan chat member (30 November 2026): `sosial_member` (pilihan "Tampilkan saya ke member
lain"), `pertemanan`, `pesan_member`, `blokir_member`, dan `laporan_member`. Kelima tabel baru, tanpa
foreign key, dan tidak mengubah tabel lain. Tanpa tabel ini halaman Teman menampilkan "belum aktif" dan
halaman Laporan member kosong; fitur lain tidak terpengaruh. Rollback: `DROP TABLE` kelimanya (data
pertemanan, pesan, dan laporan ikut hilang, jadi cadangkan dulu bila sudah dipakai).

```sql
CREATE TABLE `sosial_member` (
    `userId` CHAR(36) NOT NULL,
    `tampil` BOOLEAN NOT NULL DEFAULT false,
    `diubahPada` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `pertemanan` (
    `id` CHAR(36) NOT NULL,
    `pengajakId` CHAR(36) NOT NULL,
    `diajakId` CHAR(36) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `branchId` CHAR(36) NULL,
    `classSlotId` CHAR(36) NULL,
    `diajakPada` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `dijawabPada` DATETIME(3) NULL,
    `dibatalkanPada` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pertemanan_diajakId_status_idx`(`diajakId`, `status`),
    INDEX `pertemanan_pengajakId_diajakPada_idx`(`pengajakId`, `diajakPada`),
    UNIQUE INDEX `pertemanan_pengajakId_diajakId_key`(`pengajakId`, `diajakId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `pesan_member` (
    `id` CHAR(36) NOT NULL,
    `pengirimId` CHAR(36) NOT NULL,
    `penerimaId` CHAR(36) NOT NULL,
    `isi` TEXT NOT NULL,
    `dibacaPada` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pesan_member_penerimaId_dibacaPada_idx`(`penerimaId`, `dibacaPada`),
    INDEX `pesan_member_pengirimId_penerimaId_createdAt_idx`(`pengirimId`, `penerimaId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `blokir_member` (
    `id` CHAR(36) NOT NULL,
    `pemblokirId` CHAR(36) NOT NULL,
    `diblokirId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `blokir_member_diblokirId_idx`(`diblokirId`),
    UNIQUE INDEX `blokir_member_pemblokirId_diblokirId_key`(`pemblokirId`, `diblokirId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `laporan_member` (
    `id` CHAR(36) NOT NULL,
    `pelaporId` CHAR(36) NOT NULL,
    `dilaporId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NULL,
    `alasan` VARCHAR(500) NOT NULL,
    `pesanTerakhir` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    `ditanganiOleh` CHAR(36) NULL,
    `ditanganiPada` DATETIME(3) NULL,
    `catatan` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `laporan_member_status_branchId_idx`(`status`, `branchId`),
    INDEX `laporan_member_pelaporId_createdAt_idx`(`pelaporId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Ingat saya dan foto profil (30 November 2026): tidak ada SQL. Foto profil memakai kolom
`profil_pengguna.avatarUrl` yang sudah ada dan penyimpanan privat (`profile-photos/<userId>/...`).
Sesi web sekarang memakai cookie dengan masa berlaku (tidak hilang saat browser ditutup) sepanjang
`AUTH_REFRESH_TTL_SECONDS`, dan diperpanjang setiap kali aplikasi dibuka. Supaya member praktis selalu
masuk, ubah env produksi menjadi `AUTH_REFRESH_TTL_SECONDS=31536000` (1 tahun sejak terakhir dibuka;
nilai lama 30 hari) lalu buat ulang container API. `AUTH_ACCESS_TTL_SECONDS` tetap 900.
Member selalu diingat. Akun lain diingat hanya bila kotak "Ingat saya" dicentang saat login password
(sejak 12 Desember 2026, tanpa perubahan env atau tabel). Tanpa centang, staf wajib login lagi: cookie sesi browser, dan sesinya berakhir paling lama
`AUTH_STAFF_SESSION_SECONDS` sejak login (bawaan 43200 = 12 jam; tidak wajib diisi).

Bahasa akun (30 November 2026): pilihan bahasa tampilan (Indonesia, English, 简体中文) disimpan per akun
supaya ikut ke perangkat lain dan dipakai untuk notifikasi aplikasi, WhatsApp, dan email ke akun itu. Selama
tabel ini belum dibuat, pilihan hanya tersimpan di cookie browser dan semua pesan server tetap berbahasa Indonesia.

```sql
CREATE TABLE `preferensi_bahasa` (
    `userId` CHAR(36) NOT NULL,
    `bahasa` VARCHAR(5) NOT NULL,
    `diubahPada` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Paket khusus instruktur (4 Desember 2026): Super Owner bisa membatasi paket supaya hanya bisa dipakai di kelas
yang diajar instruktur tertentu (Kelola Paket > Tambah/Ubah paket > "Khusus instruktur"). Satu baris per pasangan
paket-instruktur; paket tanpa baris berlaku untuk semua instruktur, jadi semua paket lama tidak berubah. Dicek saat
booking member, booking oleh staf, walk-in, pindah jam, dan ubah jadwal. Selama tabel ini belum dibuat, semua paket
berlaku untuk semua instruktur dan memilih instruktur di form paket ditolak dengan pesan yang jelas.
Member yang semua paket aktifnya khusus instruktur hanya melihat kelas instruktur tersebut di Jadwal dan beranda
member (5 Desember 2026); tidak ada tabel tambahan untuk ini.

```sql
CREATE TABLE `paket_instruktur` (
    `packageId` CHAR(36) NOT NULL,
    `instructorId` CHAR(36) NOT NULL,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `paket_instruktur_instructorId_idx`(`instructorId`),
    PRIMARY KEY (`packageId`, `instructorId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Pantau chat member (6 Desember 2026): halaman Super Owner untuk membaca semua percakapan dan pertemanan antar
member. Tidak ada tabel baru. Syarat & Ketentuan naik ke versi 2026-12-06 (pasal 15 menyebut chat dapat dibaca
Super Owner), jadi setiap member diminta menyetujui ulang sebelum bisa membeli paket atau booking berikutnya.

Aset equipment (8 Desember 2026): daftar equipment per cabang dengan nomor aset dan stiker QR 50 x 30 mm
(Workspace > Aset equipment). Admin dan Manager hanya menambah; Owner, Finance, dan Super Owner mengisi harga;
Owner dan Super Owner mengubah dan menghapus (hapus lunak, nomor tidak dipakai ulang). Satu tabel baru tanpa relasi
ke tabel lain. Selama tabel ini belum dibuat, halaman aset menampilkan "Fitur aset belum aktif di server" dan
fitur lain tidak terpengaruh. Nomor aset otomatis melanjutkan nomor angka tertinggi (mis. 47393 menjadi 47394);
nomor yang sudah tertempel di equipment bisa diisi manual.

```sql
CREATE TABLE `aset_peralatan` (
    `id` CHAR(36) NOT NULL,
    `kode` VARCHAR(20) NOT NULL,
    `nama` VARCHAR(120) NOT NULL,
    `merek` VARCHAR(60) NULL,
    `model` VARCHAR(60) NULL,
    `branchId` CHAR(36) NOT NULL,
    `lokasi` VARCHAR(80) NULL,
    `kondisi` VARCHAR(20) NOT NULL DEFAULT 'BAIK',
    `tanggalBeli` DATE NULL,
    `hargaRp` BIGINT NULL,
    `catatan` VARCHAR(500) NULL,
    `dibuatOleh` CHAR(36) NOT NULL,
    `hargaDiubahOleh` CHAR(36) NULL,
    `hargaDiubahPada` DATETIME(3) NULL,
    `dihapusOleh` CHAR(36) NULL,
    `dihapusPada` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `aset_peralatan_kode_key`(`kode`),
    INDEX `aset_peralatan_branchId_dihapusPada_createdAt_idx`(`branchId`, `dihapusPada`, `createdAt`),
    INDEX `aset_peralatan_dihapusPada_createdAt_idx`(`dihapusPada`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

## Finance cabang (14 Desember 2026)

Tidak ada tabel atau env baru. Akun Finance yang kolom `preferredBranchId`-nya terisi menjadi Finance
cabang (hanya cabang itu, hanya baca) begitu versi ini jalan. Sebelum deploy, periksa akun Finance yang
sudah ada:

```sql
SELECT id, email, username, preferredBranchId FROM `user` WHERE role = 'FINANCE';
```

Finance yang seharusnya tetap melihat semua cabang wajib `preferredBranchId` kosong. Bila ada yang terisi
dan itu bukan Finance cabang, kosongkan untuk akun tersebut saja:

```sql
UPDATE `user` SET preferredBranchId = NULL WHERE id = '<id akun finance>' AND role = 'FINANCE';
```

Membuat Finance cabang: Pengguna > Buat pengguna internal, isi Username, centang Finance, lalu pilih
cabangnya. Email boleh dikosongkan; kata sandi awal wajib bila email kosong.

## Kunci pembatalan (16 Desember 2026)

Satu tabel baru tanpa relasi; tabel lama tidak disentuh. Tanpa tabel ini aplikasi tetap jalan dengan
aturan lama, dan panel "Pembatalan kurang dari 12 jam" di halaman Cabang memberi tahu tabelnya belum ada.

```sql
CREATE TABLE `kunci_batal_cabang` (
    `branchId` CHAR(36) NOT NULL,
    `aktif` BOOLEAN NOT NULL DEFAULT true,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`branchId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Menyalakan untuk Untar: buka Cabang > Daily Dose Untar, klik "Kunci pembatalan kurang dari 12 jam".

## Pembayaran DOKU (21 Desember 2026)

QRIS dan Virtual Account per cabang lewat DOKU Checkout. Setiap cabang (PT) memakai akun merchant DOKU sendiri, jadi
uang langsung masuk ke rekening PT cabang itu. Begitu DOKU mengirim notifikasi lunas, paket member aktif otomatis
tanpa verifikasi admin. Cabang yang belum diisi tetap memakai transfer bank seperti sekarang.

Dua tabel baru tanpa relasi; tabel lama tidak disentuh. Selama tabel atau `DOKU_KEY` belum ada, fitur mati: member
hanya melihat transfer bank, dan panel DOKU di halaman Cabang menyebutkan apa yang kurang.

```sql
CREATE TABLE `doku_cabang` (
    `branchId` CHAR(36) NOT NULL,
    `clientId` VARCHAR(64) NOT NULL,
    `secretSandi` TEXT NOT NULL,
    `lingkungan` VARCHAR(16) NOT NULL DEFAULT 'SANDBOX',
    `aktif` BOOLEAN NOT NULL DEFAULT false,
    `updatedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `doku_cabang_clientId_idx`(`clientId`),
    PRIMARY KEY (`branchId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `doku_transaksi` (
    `id` CHAR(36) NOT NULL,
    `purchaseId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `invoiceNumber` VARCHAR(64) NOT NULL,
    `amountRp` INTEGER NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `paymentUrl` TEXT NOT NULL,
    `kedaluwarsaAt` DATETIME(3) NOT NULL,
    `channel` VARCHAR(64) NULL,
    `dibayarAt` DATETIME(3) NULL,
    `dicekAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `doku_transaksi_invoiceNumber_key`(`invoiceNumber`),
    INDEX `doku_transaksi_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Env API:

- `DOKU_KEY` (wajib, minimal 32 karakter acak, contoh `openssl rand -base64 48`): kunci enkripsi Secret Key DOKU
  di database. Simpan di secret manager. Kalau kunci ini hilang atau diganti, Secret Key semua cabang harus diisi
  ulang di halaman Cabang.
- `DOKU_PAYMENT_METHODS` (opsional): daftar metode dipisah koma. Bawaan: `QRIS,VIRTUAL_ACCOUNT_BCA,
  VIRTUAL_ACCOUNT_BANK_MANDIRI,VIRTUAL_ACCOUNT_BRI,VIRTUAL_ACCOUNT_BNI,VIRTUAL_ACCOUNT_BANK_PERMATA,VIRTUAL_ACCOUNT_DOKU`.
  Isi hanya metode yang sudah aktif di akun DOKU, misalnya `QRIS,VIRTUAL_ACCOUNT_BCA`.
- `DOKU_API_BASE_URL`: **jangan diisi di produksi**. Hanya untuk uji lokal dengan server DOKU tiruan.
- `PUBLIC_WEB_BASE_URL` harus alamat situs asli: DOKU mengarahkan member kembali ke `/orders/<id>` di alamat ini.

Mengaktifkan satu cabang:

1. Di DOKU Back Office akun PT cabang itu: aktifkan Checkout dengan QRIS dan Virtual Account, lalu isi Notification
   URL dengan `https://dailydosepilates.com/api/v1/payments/doku/notify`. URL ini sama untuk semua cabang; server
   mengenali cabang dari Client-Id dan tanda tangan notifikasi.
2. Login sebagai Super Owner, buka Cabang > nama cabang > "Pembayaran QRIS dan Virtual Account (DOKU)". Isi Client
   ID dan Secret Key, pilih Sandbox dulu, centang Aktif, simpan.
3. Coba satu pembelian di Sandbox. Setelah lunas, ubah ke Produksi dengan Client ID dan Secret Key produksi.

Pembayaran yang masuk setelah pesanan kedaluwarsa tidak mengaktifkan paket otomatis. Kejadiannya tercatat di audit
log ("DOKU lunas setelah batas waktu, perlu ditinjau") supaya Owner bisa mengaktifkan manual atau mengembalikan dana.

## Persetujuan pembatalan kelas (23 Desember 2026)

Admin yang membatalkan kelas dengan 2 peserta atau lebih tidak lagi langsung membatalkan: pembatalannya menjadi
pengajuan yang disetujui atau ditolak Manager cabang, Owner pemilik cabang, atau Super Owner dari kotak "Perlu
tindakan" di Beranda. Kelas dengan 0 atau 1 peserta tetap langsung batal. Manager, Owner, dan Super Owner sendiri
tetap membatalkan langsung.

Satu tabel baru tanpa relasi; tabel lama tidak disentuh. Selama tabel belum dibuat, aturan lama berlaku (Admin
membatalkan langsung) dan tidak ada yang rusak.

```sql
CREATE TABLE `pengajuan_batal_kelas` (
    `id` CHAR(36) NOT NULL,
    `slotId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `requestedById` CHAR(36) NOT NULL,
    `reasonCode` VARCHAR(40) NOT NULL,
    `note` TEXT NULL,
    `bookedCount` INTEGER NOT NULL,
    `capacity` INTEGER NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'MENUNGGU',
    `decidedById` CHAR(36) NULL,
    `decidedAt` DATETIME(3) NULL,
    `decisionNote` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pengajuan_batal_kelas_slotId_status_idx`(`slotId`, `status`),
    INDEX `pengajuan_batal_kelas_branchId_status_idx`(`branchId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Cek setelah dibuat: `SHOW CREATE TABLE pengajuan_batal_kelas;` Tidak ada env baru.

## Perbaikan audit keamanan (25 Desember 2026)

Kunci idempotensi (pencegah ketukan ganda dan kirim ulang) sekarang disimpan di database, bukan hanya di memori
proses. Dua permintaan dengan kunci yang sama (dua kali klik, jaringan mengirim ulang, atau dua proses API) hanya
dijalankan sekali, dan jawabannya tetap bisa diputar ulang setelah API di-restart.

Satu tabel baru tanpa relasi; tabel lama tidak disentuh. Selama tabel belum dibuat, perilaku lama berlaku
(kunci hanya di memori) dan tidak ada yang rusak. Baris lama dibersihkan otomatis sedikit demi sedikit.

```sql
CREATE TABLE `kunci_idempotensi` (
    `id` CHAR(64) NOT NULL,
    `requestHash` CHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `responseStatus` INTEGER NULL,
    `responseBody` LONGTEXT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `kunci_idempotensi_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Cek setelah dibuat: `SHOW CREATE TABLE kunci_idempotensi;` Tidak ada env baru.

Perubahan perilaku yang perlu diketahui tim:

- Akun yang dibuat otomatis lewat login HR Group selalu menjadi member. Peran staf dan cabang diatur di menu
  Pengguna Daily Dose, tidak lagi diambil dari HR Group.
- Akun Daily Dose yang sudah ada tidak lagi ditautkan otomatis ke akun HR Group dengan email yang sama, kecuali
  password yang dimasukkan memang password akun HR Group itu.
- Ganti atau reset password Daily Dose ikut mengganti password akun HR Group yang tertaut. Bila HR Group gagal
  diperbarui, tautannya dilepas supaya password lama tidak bisa dipakai lagi lewat HR Group.
- Peran staf per cabang (Admin, Manager, dan lainnya) wajib memilih cabang saat dibuat atau diubah
  (`BRANCH_REQUIRED`). Staf tidak bisa mengubah peran akunnya sendiri.
- Petugas check-in tidak bisa membuka Dashboard; daftar pesanan promo hanya menampilkan cabang yang boleh dilihat.

## HP Notifikasi Bank (29 Desember 2026)

HP Android khusus di tiap cabang meneruskan notifikasi uang masuk myBCA atau BCA mobile ke Daily Dose. Server mencocokkannya dengan pesanan transfer atau QRIS cabang itu yang totalnya sama persis (termasuk kode unik), dibuat 48 jam sebelum sampai 2 jam sesudah uang masuk. Manager atau Super Owner lalu mengonfirmasi di menu **Uang Masuk Bank** tanpa foto bukti. Admin dan Owner cabang ikut melihat daftarnya; Owner cabang juga bisa memasangkan manual dan menandai "Bukan penjualan". Pesanan yang dibayar lewat DOKU tidak ikut dicocokkan.

Dua tabel baru tanpa relasi; tabel lama tidak disentuh. Sebelum tabel dibuat, menu Uang Masuk Bank menampilkan pesan bahwa fitur belum siap, dan HP bank ditolak (401).

```sql
CREATE TABLE `hp_bank` (
    `id` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `nama` VARCHAR(80) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `dibuatOlehId` CHAR(36) NULL,
    `dibuatOlehNama` VARCHAR(128) NULL,
    `terakhirAktifAt` DATETIME(3) NULL,
    `dicabutAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `hp_bank_tokenHash_key`(`tokenHash`),
    INDEX `hp_bank_branchId_idx`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `notifikasi_bank` (
    `id` CHAR(36) NOT NULL,
    `hpId` CHAR(36) NOT NULL,
    `branchId` CHAR(36) NOT NULL,
    `paket` VARCHAR(200) NOT NULL,
    `judul` VARCHAR(300) NULL,
    `teks` TEXT NULL,
    `diterimaAt` DATETIME(3) NOT NULL,
    `nominalRp` INTEGER NOT NULL,
    `pengirim` VARCHAR(80) NULL,
    `kunciGanda` CHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'perlu_dicek',
    `purchaseId` CHAR(36) NULL,
    `kandidat` JSON NULL,
    `dicocokkanOleh` VARCHAR(128) NULL,
    `dicocokkanAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `notifikasi_bank_kunciGanda_key`(`kunciGanda`),
    INDEX `notifikasi_bank_branchId_status_diterimaAt_idx`(`branchId`, `status`, `diterimaAt`),
    INDEX `notifikasi_bank_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Yang disimpan: nominal, jam, nama pengirim seperti tertulis di notifikasi (sudah tersamar oleh bank), dan teks notifikasi. Teks dihapus otomatis setelah 90 hari; nominal, jam, dan pesanan pasangannya tetap. OTP, PIN, kata sandi, uang keluar, dan teks tanpa nominal tidak pernah disimpan. Token HP hanya disimpan sebagai hash SHA-256.

Proxy di depan API harus meneruskan `POST /api/v1/bank-notifications/ingest` tanpa syarat header Origin (HP tidak mengirimnya). API sudah mengecualikan alamat ini dari cek Origin; autentikasinya memakai token per HP.

### Kunci tanda tangan APK (sekali, sengaja, di VPS)

Kunci rilis hanya disimpan di VPS. Workflow **HP Bank · Build APK Android (di VPS)** tidak pernah membuat kunci; tanpa kunci build berhenti. Buat sekali sebagai root di VPS, simpan kata sandinya di pengelola sandi pemilik, dan jangan pernah menyalin folder ini ke repo atau chat:

```bash
install -d -m 700 /root/android-keystore/dailydose
cd /root/android-keystore/dailydose
docker run --rm -it -v "$PWD:/k" -w /k eclipse-temurin:17-jdk keytool -genkeypair -v -keystore hp-bank.jks -alias hpbank -keyalg RSA -keysize 4096 -validity 10000
printf 'storeFile=hp-bank.jks\nkeyAlias=hpbank\nstorePassword=ISI_SENDIRI\nkeyPassword=ISI_SENDIRI\n' > keystore.properties
nano keystore.properties
chmod 600 hp-bank.jks keystore.properties
```

Ganti `ISI_SENDIRI` dengan kata sandi yang diketik saat `keytool`. Kunci ini harus tetap sama selamanya: APK yang ditandatangani kunci lain tidak bisa dipasang sebagai update. Workflow menolak APK bila tanda tangannya beda dari APK terakhir yang terbit (catatan sidik jari ada di `published.sha` di folder yang sama), kecuali `ganti_kunci` dicentang dengan sengaja.

Workflow memakai secret `SERVER_HOST`, `SERVER_USER`, `SERVER_PORT`, `SERVER_SSH_KEY` yang sama dengan deploy. `SERVER_USER` harus bisa membaca `/root/android-keystore/dailydose` dan menjalankan Docker.

### Memasang di HP bank cabang

1. Unduh APK dari artifact workflow, pasang di HP Android khusus cabang (izinkan pemasangan dari sumber ini).
2. Di HP itu, login myBCA atau BCA mobile rekening cabang, dan pastikan notifikasi "Catatan Finansial" menyala.
3. Buka Daily Dose HP Bank, masuk sebagai Owner cabang atau Super Owner, pilih cabang, klik **Hubungkan HP ini**, lalu klik **Keluar**.
4. Klik **Buka izin notifikasi** dan nyalakan Daily Dose HP Bank. Android 13 ke atas: bila saklar abu-abu, klik saklar sampai muncul "App was denied access", lalu **Saklar abu-abu? Buka info aplikasi**, titik tiga, **Allow restricted settings**, dan ulangi.
5. Xiaomi, Oppo, Vivo: Autostart menyala, Battery saver **No restrictions**, **Pause app activity if unused** mati.
6. Uji dengan satu transfer kecil ke rekening cabang ke pesanan uji, lalu cek di menu Uang Masuk Bank.

Owner bisa mencabut HP kapan saja di Uang Masuk Bank, tab HP bank.

## Akun HR Group (SSO)

Tombol "Masuk dengan Akun HR Group" di halaman masuk dan credential bridge untuk migrasi member lama. Kontraknya
sama dengan penyedia OIDC di repo `hr-group` (klien `dailydose`). Fitur **mati** sampai semua variabel di bawah terisi
di `.env.production` dan `HRG_ENABLED=true`; saat mati, ketiga endpoint di bawah menjawab 404 dan tombolnya tidak tampil.
Login password dan Google tetap berjalan seperti biasa.

| Variabel | Isi |
| --- | --- |
| `HRG_ENABLED` | `true` untuk menyalakan; selain itu mati |
| `HRG_ISSUER` | URL issuer Akun HR Group, mis. `https://akun.hrgroup.id` (tanpa `/` di akhir) |
| `HRG_CLIENT_ID` | `dailydose` |
| `HRG_CLIENT_SECRET` | secret klien `dailydose` dari Akun HR Group |
| `HRG_REDIRECT_URI` | `https://<domain web>/api/v1/auth/hr-group/callback`, harus sama persis dengan yang didaftarkan di Akun HR Group |
| `HRG_BRIDGE_SECRET` | secret HMAC khusus Daily Dose, sama dengan yang disimpan Akun HR Group untuk Daily Dose |

Endpoint (semua lewat domain web, diteruskan ke API):

- `GET /api/v1/auth/hr-group/start?returnTo=/account`: redirect ke `${HRG_ISSUER}/auth` (code + PKCE S256, state, nonce).
  State, nonce, dan verifier disimpan di cookie HttpOnly terenkripsi `dd_hrg_flow` (10 menit). `returnTo` hanya
  jalur relatif di situs ini; selain itu diganti `/account`.
- `GET /api/v1/auth/hr-group/callback`: tukar code, verifikasi `id_token` (RS256 lewat JWKS, `iss`, `aud`, `nonce`, `exp`),
  cocokkan user (tautan lokal, `hrg_links.dailydose`, nomor HP terverifikasi, email terverifikasi, lalu customer baru),
  buat sesi Daily Dose biasa, lalu memberi tahu `POST ${HRG_ISSUER}/api/links`. Kegagalan back-channel hanya dicatat
  di log. Gagal: redirect ke `/sign-in?hrg_error=<kode>` dengan kode `cancelled`, `state`, `token`, `ambiguous`
  (akun ganda, dicatat di audit `auth.hrg_ambiguous`), `inactive`, `no_branch`, atau `server`.
- **Peran dan cabang hanya dari Daily Dose** (17 Desember 2026). Login HR Group (termasuk akun yang dipakai di
  hrd.hrgroup.id) hanya membuktikan siapa orangnya; peran dan cabang tetap yang diatur di menu Pengguna Daily Dose.
  - Peran dari HR Group tidak pernah menaikkan peran lokal, dan akun baru dari HR Group selalu dibuat sebagai member.
  - Staf yang belum di-assign ke cabang (Admin, Manager, Instruktur, Finance, Owner tanpa cabang) ditolak dengan
    `no_branch`, karena staf tanpa cabang terbaca "semua cabang". Super Owner tetap bisa masuk.
  - Izin tambahan dari client role HR Group tidak pernah meneruskan `branch:all`.
  - Agar staf bisa masuk dengan akun HR Group: email (terverifikasi di HR Group) atau nomor HP akun HR Group harus
    sama dengan akun staf di Daily Dose, dan cabangnya sudah dipilih di menu Pengguna.
- `POST /api/v1/integrations/hr-group/verify-credentials`: dipanggil server Akun HR Group dengan header
  `X-HRG-Timestamp` dan `X-HRG-Signature`. Selisih waktu lebih dari 300 detik atau tanda tangan salah dijawab 401.
  Maksimal 10 percobaan per identifier per 15 menit (429). Hanya customer aktif yang dijawab; staf, user tidak ada,
  dan password salah sama-sama `401 {"error":"invalid_credentials"}`. `phoneVerified`/`emailVerified` selalu `false`
  karena Daily Dose tidak menyimpan status verifikasi nomor/email. Jalur ini dikecualikan dari cek `Origin` produksi
  (panggilan server-ke-server) dan dijaga tanda tangan HMAC.

Sebelum menyalakan: buat tabel `akun_grup_tautan` (SQL di atas), isi keenam variabel, deploy ulang (tidak perlu build
ulang khusus; tombol membaca env server saat halaman diminta), lalu coba masuk dengan satu akun uji. Aktivitasnya
tercatat di audit dengan kode `auth.hrg_login`, `auth.hrg_linked`, dan `auth.hrg_customer_created`.

## Agen persetujuan Lorium (LRMagent)

API untuk agen AI "Lorium" (dijalankan LRMagent di server lain) membaca dan memutus pengajuan yang biasanya diputus
manusia di kotak "Perlu tindakan": pembatalan terlambat (`cancel`), reschedule (`reschedule`), dan penyesuaian sesi
(`session_adjustment`). Verifikasi pembayaran (transfer, penjualan langsung) **tidak** dibuka untuk agen. Fitur **mati**
(semua endpoint 404) sampai kedua variabel terisi di `.env.production`, lalu API di-restart.

| Variabel | Isi |
| --- | --- |
| `AGENT_APPROVAL_TOKEN` | rahasia acak minimal 32 karakter (`openssl rand -hex 32`); disimpan juga di LRMagent. Kurang dari 32 karakter = fitur mati |
| `AGENT_APPROVAL_ACTOR_USER_ID` | id (UUID) akun pemilik yang dipinjam agen, mis. akun Super Owner Reyner. Keputusan memakai hak akun ini: cabang di luar cakupannya dijawab 404, dan akun nonaktif membuat endpoint menjawab 503 `AGENT_ACTOR_UNAVAILABLE` |

Rotasi token: ganti nilainya di server dan di LRMagent, lalu restart API. Token ini bukan sesi login: dipakai di rute
lain dijawab 401. Jalur `/api/v1/agent/approvals/` dikecualikan dari cek `Origin` produksi (server-ke-server, tanpa cookie).

Endpoint (`Authorization: Bearer <AGENT_APPROVAL_TOKEN>`, JSON, `Cache-Control: no-store`):

- `GET /api/v1/agent/approvals?status=pending` → `{ "items": [Request] }`, urut dari yang paling lama, maksimal 100 per jenis.
  Hanya `status=pending` (atau tanpa `status`) yang didukung; nilai lain 422.
- `GET /api/v1/agent/approvals/{id}` → `Request` (juga untuk pengajuan yang sudah diputus).
- `POST /api/v1/agent/approvals/{id}/approve` badan `{ "note"?, "approvedBy", "code", "expectedVersion"? }` → `{ "ok": true, "request": Request }`.
- `POST /api/v1/agent/approvals/{id}/reject` badan `{ "reason", "approvedBy", "code", "expectedVersion"?, "reasonCode"? }` → `{ "ok": true, "request": Request }`.
  `reasonCode` (kode domain): reschedule `TARGET_UNAVAILABLE`/`OUTSIDE_POLICY`/`OUT_OF_SCOPE`/`OTHER` (bawaan `OTHER`);
  penyesuaian sesi **wajib** `INVALID_EVIDENCE`/`DUPLICATE_REQUEST`/`OUT_OF_SCOPE`; pembatalan tidak memakainya.
  Untuk pembatalan yang ditolak, `reason` dikirim ke member di notifikasinya (sama seperti catatan staf).

Validasi: kolom tak dikenal 422 `UNKNOWN_FIELD`; `approvedBy` 1–80 karakter; `code` 1–40 karakter `[A-Za-z0-9_.-]`;
`note`/`reason` maksimal 500 karakter (`reason` wajib saat reject). Pengajuan yang sudah tidak pending dijawab
409 `REQUEST_NOT_PENDING` (detail `status`), `expectedVersion` yang berbeda 409 `REQUEST_VERSION_MISMATCH`. Konflik dari
service domain tetap diteruskan (mis. 409 `CLASS_CAPACITY_FULL`, `RESCHEDULE_ALREADY_DECIDED`, `ADJUSTMENT_VERSION_CONFLICT`).
Galat memakai format `{ "error": { code, message, correlationId, details, retryable } }` tanpa stack trace.

`Request`: `id`, `type`, `status` (`pending`/`approved`/`rejected`/`cancelled`), `createdAt`, `updatedAt` (perubahan
terakhir pengajuan, booking, atau paketnya), `requestedBy {name, role}`, `branch {id, name}`, `member {id, name}`,
`booking {id, status, isGuestSeat, classType, className, startAt, endAt, participants[{name, isGuest}], seats}` (null untuk
penyesuaian tanpa booking; `startAt`/`endAt` ISO dengan offset zona cabang; `participants`/`seats` = rombongan member di
kelas itu, termasuk kursi teman), `target {classType, className, startAt, branch}` (hanya reschedule), `package {id, name,
classType, branch, active, startsAt, expiresAt, sessionsTotal, sessionsLeft, sessionsLeftAfter}`, `reason`,
`history30d {cancellationsByMember, lateCancellationsByMember, cancellationsRequestedByAdmin}` (30 hari terakhir, di luar
pengajuan ini), dan `version` (string hex opak; berubah bila data pengajuan, booking, kelas, atau paketnya berubah).
`classType` = modalitas kelas (`GROUP`, `PRIVATE`, `DUET`, `SEMI_PRIVATE`).

Keputusan dijalankan lewat service yang sama dengan kotak "Perlu tindakan" (`PembatalanTerlambatService.putuskan`,
`ReschedulesService.decide`, `LedgerService.decideAdjustment`), jadi ledger sesi, notifikasi member, dan audit domainnya
sama. Tiap keputusan juga mencatat audit `agent_approval.approved`/`agent_approval.rejected` dengan `actorId` akun pemilik,
`reason` = catatan/alasan, dan detail `actor: "Lorium atas persetujuan <approvedBy>"`, `code`, `requestId`, `type`.
Batas laju: 120 baca/menit, 30 keputusan/menit, dan 10 token salah per alamat per 15 menit (429 `RATE_LIMITED`);
penghitungnya di memori proses API.

## Kembali ke versi sebelumnya

```bash
cd /var/www/dailydose_v2
docker tag ghcr.io/ridho15/dailydose-v2-app:previous ghcr.io/ridho15/dailydose-v2-app:production
docker compose up -d --no-build app
```

Untuk versi yang lebih lama, tarik tag `sha-...` yang diinginkan lalu tandai sebagai `production` dengan cara yang sama.
Catatan: aplikasi menjalankan `prisma db push` saat start. Bila versi baru mengubah skema, versi lama bisa tidak cocok
dengan database; periksa dulu sebelum kembali.

## Cadangan: build di server

Bila GitHub atau GHCR sedang bermasalah, cara lama tetap ada. Ia membangun image di server, jadi pakai di luar jam ramai:

```bash
cd /var/www/dailydose_v2 && ./update.sh
```

`update.sh` tanpa argumen memangkas cache build hanya seperlunya (maksimal 4 GB, atur lewat `BUILD_CACHE_KEEP`) dan
tidak lagi membuang container proyek lain.

## Cakupan tes

Gerbang sebelum membangun image: `pnpm typecheck`, tes unit API (tanpa database), dan tes web. Suite lengkap
(`.github/workflows/ci.yml`: tes integrasi dengan MySQL, Playwright, Dart, pemindaian rahasia) berjalan untuk
pull request dan push ke `main`, terpisah dari deploy.
