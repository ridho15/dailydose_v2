import { ApiError, apiFetch } from '../lib/api-client';

export interface SetelanDokuCabang {
  branchId: string;
  tersedia: boolean;
  alasanTidakTersedia: 'TABLE_MISSING' | 'KEY_MISSING' | null;
  aktif: boolean;
  clientId: string | null;
  lingkungan: 'SANDBOX' | 'PRODUCTION' | string;
  adaSecret: boolean;
  updatedAt: string | null;
}

export interface InputSetelanDoku {
  clientId: string;
  /** Kosong = pakai Secret Key yang sudah tersimpan. */
  secretKey: string;
  lingkungan: 'SANDBOX' | 'PRODUCTION';
  aktif: boolean;
}

export type StatusTransaksiDoku = 'MENUNGGU' | 'LUNAS' | 'GAGAL' | 'LUNAS_TERLAMBAT' | 'NOMINAL_BEDA';

export interface TransaksiDoku {
  status: StatusTransaksiDoku;
  paymentUrl: string | null;
  kedaluwarsaAt: string;
  channel: string | null;
  amountRp: number;
}

export interface StatusDokuPesanan {
  tersedia: boolean;
  transaksi: TransaksiDoku | null;
}

export interface DokuClient {
  setelan(branchId: string): Promise<SetelanDokuCabang>;
  ubahSetelan(branchId: string, input: InputSetelanDoku): Promise<SetelanDokuCabang>;
  statusPesanan(purchaseId: string): Promise<StatusDokuPesanan>;
  bayar(purchaseId: string): Promise<TransaksiDoku>;
}

export const browserDokuClient: DokuClient = {
  setelan: (branchId) =>
    apiFetch<SetelanDokuCabang>(`/branches/${encodeURIComponent(branchId)}/doku`, {
      label: 'Memuat setelan DOKU…',
    }),
  ubahSetelan: (branchId, input) =>
    apiFetch<SetelanDokuCabang>(`/branches/${encodeURIComponent(branchId)}/doku`, {
      method: 'PUT',
      body: JSON.stringify(input),
      label: 'Menyimpan setelan DOKU…',
    }),
  statusPesanan: (purchaseId) =>
    apiFetch<StatusDokuPesanan>(`/purchases/${encodeURIComponent(purchaseId)}/doku`, {
      label: 'Memeriksa pembayaran…',
    }),
  bayar: (purchaseId) =>
    apiFetch<TransaksiDoku>(`/purchases/${encodeURIComponent(purchaseId)}/doku`, {
      method: 'POST',
      label: 'Menyiapkan pembayaran…',
    }),
};

/** Pesan galat DOKU untuk member dan Super Owner: sebab dan langkah berikutnya. */
export function pesanGalatDoku(cause: unknown): string {
  if (cause instanceof ApiError) {
    switch (cause.code) {
      case 'DOKU_NOT_ENABLED':
        return 'Cabang ini belum menerima QRIS atau Virtual Account. Silakan bayar dengan transfer bank.';
      case 'PURCHASE_NOT_PAYABLE':
        return 'Pesanan ini sudah tidak menunggu pembayaran. Muat ulang halaman untuk melihat statusnya.';
      case 'PAYMENT_WINDOW_TOO_SHORT':
        return 'Batas waktu bayar pesanan ini tinggal kurang dari 5 menit. Buat pesanan baru agar sempat membayar.';
      case 'DOKU_REQUEST_FAILED':
        return 'Layanan pembayaran DOKU sedang tidak bisa dihubungi. Coba lagi beberapa saat lagi, atau bayar dengan transfer bank.';
      case 'DOKU_UNAVAILABLE':
        return 'DOKU belum siap di server: tabel doku_cabang/doku_transaksi atau env DOKU_KEY belum diisi. Ikuti docs/DEPLOY.md bagian "Pembayaran DOKU".';
      case 'VALIDATION_ERROR':
        return 'Isian belum benar. Periksa Client ID (huruf, angka, tanda hubung), Secret Key, dan lingkungan.';
    }
    if (cause.status === 403) return 'Hanya Super Owner yang bisa mengubah akun DOKU cabang.';
  }
  return 'Permintaan gagal. Periksa koneksi lalu coba lagi.';
}
