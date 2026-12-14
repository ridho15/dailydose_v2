export type ApplicationRole =
  | 'CUSTOMER'
  | 'INSTRUCTOR'
  | 'ADMIN'
  | 'MANAGER'
  | 'OWNER'
  | 'SUPER_OWNER'
  | 'FINANCE'
  /** Petugas check-in (sales/OB): hanya memindai QR dan mencatat kehadiran manual di satu cabang. */
  | 'CHECKIN_STAFF';

/** Super Owner memegang seluruh izin operasional (kecuali izin self-service pelanggan/instruktur). */
const SUPER_OWNER_CAPABILITIES: readonly string[] = [
  ...new Set([
    // Membuat dan menonaktifkan akun Petugas Check-in (Manager juga, untuk cabangnya).
    'checkin-staff:manage',
    'attendance:desk',
    // Laporan member (gangguan di fitur teman/chat): baca dan tandai selesai.
    'member-report:manage',
    // Pantau chat member: semua pertemanan dan isi chat antar member. Hanya Super Owner.
    'member-chat:monitor',
    // Aset equipment: lihat, tambah, isi harga, ubah dan hapus.
    'asset:read',
    'asset:create',
    'asset:price',
    'asset:manage',
    // Stok minuman: lihat, catat masuk/keluar, kelola master barang.
    'inventory:read',
    'inventory:record',
    'inventory:manage',
    'automation:read',
    'automation:run',
    'notification:manage',
    'public-content:read',
    'public-content:manage',
    'customer:read',
    'customer:manage',
    // Ubah profil, nonaktifkan, dan tandai berhenti pelanggan (Manager memegangnya juga).
    'customer:write',
    'customer:credential:initialize',
    'customer:security:manage',
    'customer:impersonate',
    'role-permission:manage',
    'migration:read',
    'audit:read',
    'dashboard:read',
    'user:read',
    'user:admin',
    'branch:all',
    // Izin cabang warisan yang dulu datang lewat peran SUPERADMIN.
    'branch:own',
    'branch:manage',
    'branch:operate',
    'session:revoke',
    'assignment:read',
    'assignment:manage',
    'master:read',
    'master:manage',
    'voucher:read',
    'voucher:manage',
    'package-promotion:read',
    'package-promotion:manage',
    'payment-account:read',
    'payment-account:manage',
    'finance:read',
    'finance:manage',
    'instructor:fee:read',
    // Hapus versi tarif yang sudah berlaku karena salah input (dampak honor dicatat di audit).
    'instructor-fee:correct',
    'package:read',
    'payment:review',
    'payment:decide',
    'finance:read',
    'finance:manage',
    'finance:reconcile',
    'finance:export',
    // Compatibility aliases retained until every external consumer migrates.
    'purchase:review',
    'purchase:decide',
    'ledger:read',
    'ledger:adjust:read',
    // Super Owner dapat mengajukan sekaligus memutus; pemisahan tugas di LedgerService mencegah
    // persetujuan atas pengajuannya sendiri.
    'ledger:adjust:request',
    'ledger:adjust:decide',
    'class-slot:read',
    'class-slot:manage',
    'operations:read',
    'operations:recover',
    'booking:read',
    'booking:create:assisted',
    'booking:cancel:assisted',
    'purchase:record',
    'customer-package:manage',
    'attendance:read',
    'attendance:manage',
    'reschedule:read',
    'reschedule:decide',
    'identity-verification:read',
    'identity-verification:decide',
    'identity-verification:delete',
    // Koreksi jam mengajar instruktur dengan alasan dan bukti (masuk ke honor bulan kelasnya).
    'instructor:hours:adjust',
    // Mencatat pengeluaran cabang (pembelian barang dsb.) ke jurnal kas.
    'expense:create',
    // Ulasan member untuk instruktur (internal, tidak tampil publik).
    'instructor-review:read',
    // Menyetujui pembatalan booking setelah batas H-24 (diajukan admin dari timetable).
    'booking:late-cancel:decide',
    // Settlement akhir bulan antar Super Owner (porsi laba per cabang dan reimburse).
    'owner-settlement:manage',
  ]),
];

export const ROLE_CAPABILITIES: Record<ApplicationRole, readonly string[]> = {
  CUSTOMER: [
    'customer:self',
    'package:read',
    'voucher:redeem',
    'ledger:read',
    'class-slot:read',
    'booking:self:read',
    'booking:self:create',
    'booking:self:cancel',
    'reschedule:self:read',
    'reschedule:self:request',
  ],
  INSTRUCTOR: [
    'class:assigned:read',
    'attendance:self',
    'availability:self:read',
    'availability:self:create',
    'class-slot:read',
  ],
  ADMIN: [
    'branch:operate',
    'user:read',
    // Baca-saja: dibutuhkan form jadwal untuk memilih instruktur cabang (dibatasi cakupan cabang).
    'assignment:read',
    'customer:read',
    'customer:manage',
    'customer:credential:initialize',
    'payment:review',
    // Front desk meninjau dan mencatat penjualan, tetapi tidak memutus pembayaran (`payment:decide`, `purchase:decide`).
    'purchase:review',
    'customer-package:manage',
    'ledger:read',
    'ledger:adjust:read',
    'ledger:adjust:request',
    'class-slot:read',
    'class-slot:manage',
    'booking:read',
    'booking:create:assisted',
    'booking:cancel:assisted',
    'purchase:record',
    // Baca katalog paket: dibutuhkan untuk memilih paket pada penjualan manual di meja.
    'package:read',
    'reschedule:read',
    'reschedule:decide',
    'attendance:read',
    'attendance:manage',
    // Admin mencatat pembelian barang cabangnya; mengubah atau menghapus tetap wewenang Finance/Owner.
    'expense:create',
    // Stok minuman cabang: lihat dan catat barang masuk/keluar (master barang tetap Manager).
    'inventory:read',
    'inventory:record',
    // Aset equipment: lihat dan tambah saja (tanpa harga, tidak bisa ubah/hapus).
    'asset:read',
    'asset:create',
  ],
  MANAGER: [
    'checkin-staff:manage',
    'automation:read',
    'branch:manage',
    // Manager membaca staf cabang (matriks hak akses) dan memilih instruktur saat menjadwalkan kelas.
    'user:read',
    'assignment:read',
    'customer:read',
    'customer:manage',
    'customer:write',
    'customer:credential:initialize',
    'payment:review',
    'purchase:review',
    'purchase:decide',
    'ledger:read',
    'ledger:adjust:read',
    'ledger:adjust:request',
    'ledger:adjust:decide',
    'class-slot:read',
    'class-slot:manage',
    'booking:read',
    'booking:create:assisted',
    'booking:cancel:assisted',
    'purchase:record',
    // Perpanjang masa berlaku, bekukan, dan buka kembali paket pelanggan.
    'customer-package:manage',
    // Baca katalog paket: dibutuhkan untuk memilih paket pada penjualan manual di meja.
    'package:read',
    'reschedule:read',
    'reschedule:decide',
    'attendance:read',
    'attendance:manage',
    'expense:create',
    'inventory:read',
    'inventory:record',
    'instructor:hours:adjust',
    'instructor-review:read',
    'booking:late-cancel:decide',
    // Delegasi verifikasi dokumen KYC pelanggan cabang ke Manager (Fase 4)
    'identity-verification:read',
    'identity-verification:decide',
    'member-report:manage',
    // Aset equipment: lihat dan tambah saja (tanpa harga, tidak bisa ubah/hapus).
    'asset:read',
    'asset:create',
  ],
  OWNER: [
    'automation:read',
    'branch:own',
    'dashboard:read',
    'user:read',
    'audit:read',
    'assignment:read',
    'finance:read',
    'instructor:fee:read',
    'voucher:read',
    'package:read',
    'package-promotion:read',
    'ledger:read',
    'class-slot:read',
    'booking:read',
    'reschedule:read',
    'attendance:read',
    'instructor-review:read',
    'booking:late-cancel:decide',
    'inventory:read',
    'member-report:manage',
    // Aset equipment: lihat, tambah, isi harga, ubah, dan hapus.
    'asset:read',
    'asset:create',
    'asset:price',
    'asset:manage',
  ],
  SUPER_OWNER: SUPER_OWNER_CAPABILITIES,
  // Hanya layar meja check-in: pindai QR, foto member hari itu, dan catat kehadiran manual.
  // Sengaja bukan `attendance:manage` (yang juga membuka kirim QR WhatsApp, token instruktur, dan target omzet).
  CHECKIN_STAFF: ['attendance:desk'],
  FINANCE: [
    'automation:read',
    'finance:read',
    'finance:manage',
    'finance:reconcile',
    'finance:export',
    'payment:review',
    'payment:decide',
    'package:read',
    'voucher:read',
    'voucher:manage',
    'ledger:read',
    'ledger:adjust:read',
    'inventory:read',
    // Aset equipment: lihat dan isi harga.
    'asset:read',
    'asset:price',
  ],
};

/**
 * Finance cabang (14 Desember 2026): akun Finance yang `preferredBranchId`-nya terisi hanya melihat
 * keuangan cabang itu, dan untuk awal hanya baca. Finance tanpa cabang tetap semua cabang dengan izin
 * `ROLE_CAPABILITIES.FINANCE`.
 */
export const FINANCE_CABANG_CAPABILITIES: readonly string[] = ['finance:read', 'ledger:read'];

/** Izin satu peran efektif: Finance yang terikat cabang memakai daftar hanya baca. */
export function izinPeran(role: ApplicationRole, branchId: string | null): readonly string[] {
  if (role === 'FINANCE' && branchId !== null) return FINANCE_CABANG_CAPABILITIES;
  return ROLE_CAPABILITIES[role] ?? [];
}

/**
 * Peran yang melihat keuangan semua cabang: Super Owner, dan Finance yang tidak terikat cabang.
 * Finance cabang tidak termasuk walau nama perannya sama.
 */
export function peranKeuanganSemuaCabang(roles: readonly { role: string; branchId: string | null }[]): boolean {
  return roles.some((r) => r.role === 'SUPER_OWNER' || (r.role === 'FINANCE' && r.branchId === null));
}
