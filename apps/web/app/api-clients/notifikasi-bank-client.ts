import { ApiError, apiFetch } from '../lib/api-client';

export type StatusNotifikasiBank = 'cocok' | 'perlu_dicek' | 'bukan_penjualan';

export interface PesananRingkas {
  id: string;
  invoiceNumber: string;
  customerName: string;
  packageName: string | null;
  totalAmountRp: number;
  status: string;
  createdAt: string;
}

export interface NotifikasiBank {
  id: string;
  branchId: string;
  aplikasi: string;
  hpNama: string | null;
  diterimaAt: string;
  nominalRp: number;
  pengirim: string | null;
  teks: string | null;
  status: StatusNotifikasiBank;
  dicocokkanOleh: string | null;
  dicocokkanAt: string | null;
  pesanan: PesananRingkas | null;
  kandidat: PesananRingkas[];
}

export interface DaftarNotifikasiBank {
  tersedia: boolean;
  items: NotifikasiBank[];
  jumlah: { sudahDibayar: number; perluDicek: number };
}

export interface HpBank {
  id: string;
  branchId: string;
  nama: string;
  dibuatOlehNama: string | null;
  createdAt: string;
  terakhirAktifAt: string | null;
}

export interface HpBankBaru {
  id: string;
  branchId: string;
  nama: string;
  token: string;
  packages: string[];
}

export interface NotifikasiBankClient {
  daftar(status: 'sudah_dibayar' | 'perlu_dicek' | 'semua', branchId?: string): Promise<DaftarNotifikasiBank>;
  konfirmasi(purchaseId: string): Promise<unknown>;
  pasangkan(id: string, purchase: string): Promise<unknown>;
  bukanPenjualan(id: string): Promise<unknown>;
  bukaLagi(id: string): Promise<unknown>;
  daftarHp(branchId: string): Promise<{ tersedia: boolean; items: HpBank[] }>;
  hubungkanHp(branchId: string, nama: string): Promise<HpBankBaru>;
  cabutHp(id: string): Promise<unknown>;
}

const kunciIdempotensi = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `bank-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const browserNotifikasiBankClient: NotifikasiBankClient = {
  daftar: (status, branchId) => {
    const qs = new URLSearchParams({ status });
    if (branchId) qs.set('branchId', branchId);
    return apiFetch<DaftarNotifikasiBank>(`/bank-notifications?${qs}`, { label: 'Memuat uang masuk…' });
  },
  // Konfirmasi memakai jalur persetujuan pembayaran yang sama dengan Antrean Pembayaran.
  konfirmasi: (purchaseId) =>
    apiFetch(`/purchases/${encodeURIComponent(purchaseId)}/approve`, {
      method: 'POST',
      idempotent: true,
      headers: { 'idempotency-key': kunciIdempotensi() },
      body: JSON.stringify({ reasonCode: 'PAYMENT_VERIFIED', note: 'Uang masuk terbaca HP bank' }),
      label: 'Mengonfirmasi pembayaran…',
    }),
  pasangkan: (id, purchase) =>
    apiFetch(`/bank-notifications/${encodeURIComponent(id)}/match`, {
      method: 'POST',
      body: JSON.stringify({ purchase }),
      label: 'Memasangkan uang masuk…',
    }),
  bukanPenjualan: (id) =>
    apiFetch(`/bank-notifications/${encodeURIComponent(id)}/ignore`, { method: 'POST', label: 'Menyimpan…' }),
  bukaLagi: (id) =>
    apiFetch(`/bank-notifications/${encodeURIComponent(id)}/reopen`, { method: 'POST', label: 'Menyimpan…' }),
  daftarHp: (branchId) =>
    apiFetch(`/bank-notifications/devices?branchId=${encodeURIComponent(branchId)}`, { label: 'Memuat HP bank…' }),
  hubungkanHp: (branchId, nama) =>
    apiFetch<HpBankBaru>('/bank-notifications/devices', {
      method: 'POST',
      body: JSON.stringify({ branchId, nama }),
      label: 'Menghubungkan HP…',
    }),
  cabutHp: (id) =>
    apiFetch(`/bank-notifications/devices/${encodeURIComponent(id)}`, { method: 'DELETE', label: 'Mencabut HP…' }),
};

function isuPertama(cause: ApiError): string | undefined {
  const details = (cause.data as { details?: Array<{ issue?: string }> } | undefined)?.details;
  return Array.isArray(details) ? details[0]?.issue : undefined;
}

export const PESAN_BANK_BELUM_SIAP =
  'Fitur HP bank belum siap di server: tabel hp_bank dan notifikasi_bank belum dibuat. Jalankan SQL di docs/DEPLOY.md bagian "HP Notifikasi Bank".';

/** Pesan galat fitur uang masuk bank: sebab dan langkah berikutnya. */
export function pesanGalatBank(cause: unknown): string {
  if (cause instanceof ApiError) {
    switch (cause.code) {
      case 'FEATURE_UNAVAILABLE':
        return PESAN_BANK_BELUM_SIAP;
      case 'PAYMENT_PROOF_REQUIRED':
        return 'Uang masuk untuk pesanan ini belum dipasangkan, jadi pesanan belum bisa dikonfirmasi. Muat ulang halaman lalu coba lagi.';
      case 'PURCHASE_ALREADY_DECIDED':
        return 'Pesanan ini sudah diputus orang lain. Muat ulang halaman untuk melihat statusnya.';
      case 'SEPARATION_OF_DUTIES_VIOLATION':
        return 'Anda mencatat atau membeli pesanan ini sendiri, jadi tidak bisa mengonfirmasinya. Minta Manager atau Owner cabang.';
      case 'CONFLICT':
        return 'Uang masuk ini sudah diubah orang lain. Muat ulang halaman untuk melihat statusnya.';
      case 'VALIDATION_ERROR':
        switch (isuPertama(cause)) {
          case 'NOT_FOUND':
            return 'Nomor invoice tidak ditemukan di cabang ini. Periksa lagi nomornya di Antrean Pembayaran.';
          case 'AMOUNT_MISMATCH':
            return 'Total pesanan itu berbeda dengan nominal uang masuk. Pilih pesanan yang totalnya sama persis, termasuk kode unik.';
          case 'ALREADY_MATCHED':
            return 'Pesanan itu sudah dipasangkan dengan uang masuk lain. Lepas pasangan yang lama dulu bila keliru.';
          case 'REQUIRED':
            return 'Isi nomor invoice pesanan yang dibayar.';
        }
        return 'Isian belum benar. Periksa lagi lalu coba ulang.';
    }
    if (cause.status === 403) return 'Akun Anda tidak berwenang untuk tindakan ini. Konfirmasi dilakukan Manager atau Super Owner; pasangkan manual juga bisa oleh Owner cabang.';
    if (cause.status === 404) return 'Data tidak ditemukan atau bukan dari cabang Anda. Muat ulang halaman.';
  }
  return 'Permintaan gagal. Periksa koneksi lalu coba lagi.';
}
