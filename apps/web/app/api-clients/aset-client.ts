import { apiFetch, ApiError } from '../lib/api-client';
import { tr } from '../lib/bahasa';

export type KondisiAset = 'BAIK' | 'PERLU_PERBAIKAN' | 'RUSAK';
export const KONDISI_ASET: ReadonlyArray<{ id: KondisiAset; label: string }> = [
  { id: 'BAIK', label: 'Baik' },
  { id: 'PERLU_PERBAIKAN', label: 'Perlu perbaikan' },
  { id: 'RUSAK', label: 'Rusak' },
];

export interface Aset {
  id: string;
  kode: string;
  nama: string;
  merek: string | null;
  model: string | null;
  label: string;
  branchId: string;
  cabang: string;
  lokasi: string | null;
  kondisi: KondisiAset;
  tanggalBeli: string | null;
  /** Hanya dikirim server untuk Owner, Finance, dan Super Owner. */
  hargaRp?: number | null;
  catatan: string | null;
  dibuatOleh: string;
  dibuatPada: string;
}

export interface IzinAset {
  tambah: boolean;
  harga: boolean;
  kelola: boolean;
}

export interface DaftarAset {
  items: Aset[];
  nextCursor: string | null;
  ringkasan?: { jumlah: number; totalHargaRp?: number; tanpaHarga?: number };
  izin: IzinAset;
}

export interface IsianAset {
  branchId?: string;
  kode?: string;
  nama?: string;
  merek?: string;
  model?: string;
  lokasi?: string;
  kondisi?: KondisiAset;
  tanggalBeli?: string;
  catatan?: string;
  hargaRp?: number | null;
}

export interface AsetClient {
  daftar(input: { branchId?: string; q?: string; cursor?: string }): Promise<DaftarAset>;
  detail(id: string): Promise<{ aset: Aset; izin: IzinAset }>;
  label(ids: string[]): Promise<{ items: Array<{ id: string; kode: string; label: string }> }>;
  tambah(isian: IsianAset): Promise<Aset>;
  ubah(id: string, isian: IsianAset): Promise<Aset>;
  hapus(id: string): Promise<{ ok: true }>;
}

const kueri = (input: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(input)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
};
const id = (v: string) => encodeURIComponent(v);

export const browserAsetClient: AsetClient = {
  daftar: (input) => apiFetch<DaftarAset>(`/assets${kueri(input)}`, { label: tr('Memuat aset…') }),
  detail: (a) => apiFetch(`/assets/${id(a)}`, { label: tr('Memuat aset…') }),
  label: (ids) => apiFetch(`/assets/labels${kueri({ ids: ids.join(',') })}`, { label: tr('Menyiapkan label…') }),
  tambah: (isian) => apiFetch<Aset>('/assets', { method: 'POST', body: JSON.stringify(isian), label: tr('Menyimpan aset…') }),
  ubah: (a, isian) => apiFetch<Aset>(`/assets/${id(a)}`, { method: 'PATCH', body: JSON.stringify(isian), label: tr('Menyimpan…') }),
  hapus: (a) => apiFetch(`/assets/${id(a)}`, { method: 'DELETE', label: tr('Menghapus aset…') }),
};

export const formatRupiah = (n: number) => `Rp${new Intl.NumberFormat('id-ID').format(n)}`;

/** Alamat yang disimpan di QR label: memindai QR membuka detail aset di aplikasi (wajib login). */
export const tautanAset = (asetId: string, origin = typeof window !== 'undefined' ? window.location.origin : '') =>
  `${origin}/workspace/aset/${encodeURIComponent(asetId)}`;

/** Pesan galat dengan sebab dan langkah perbaikan. */
export function asetFailure(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return tr('Tidak dapat terhubung ke server. Periksa koneksi internet, lalu coba lagi.');
  const data = error.data as { error?: { code?: string; details?: Array<{ field?: string; issue?: string }> }; code?: string; issues?: Array<{ field?: string; issue?: string }> } | null;
  const code = data?.error?.code ?? data?.code ?? error.code;
  const detail = data?.issues?.[0] ?? data?.error?.details?.[0];
  switch (code) {
    case 'ASSET_UNAVAILABLE':
      return tr('Fitur aset belum aktif di server (tabel aset_peralatan belum dibuat). Hubungi pengembang.');
    case 'ASSET_PRICE_FORBIDDEN':
      return tr('Harga aset hanya bisa diisi Owner, Finance, atau Super Owner. Kosongkan kolom harga, lalu simpan.');
    case 'ASSET_CODE_TAKEN':
      return tr('Nomor aset ini sudah dipakai aset lain. Ganti nomornya, atau kosongkan supaya diisi otomatis.');
    case 'ASSET_CODE_BUSY':
      return tr('Nomor aset otomatis sedang dipakai bersamaan. Coba simpan sekali lagi.');
    case 'RESOURCE_NOT_FOUND':
      return tr('Aset tidak ditemukan, sudah dihapus, atau milik cabang lain. Muat ulang daftar aset.');
    case 'FORBIDDEN':
      return tr('Akun Anda tidak berwenang untuk tindakan ini di cabang tersebut.');
  }
  switch (detail?.field) {
    case 'nama':
      return tr('Nama equipment wajib diisi, 2 sampai 120 karakter.');
    case 'kode':
      return tr('Nomor aset hanya huruf, angka, dan tanda minus, paling banyak 20 karakter.');
    case 'hargaRp':
      return tr('Harga harus angka rupiah tanpa koma, tidak boleh minus.');
    case 'tanggalBeli':
      return tr('Tanggal beli tidak valid atau masih di masa depan.');
    case 'branchId':
      return tr('Pilih cabang tempat equipment ini berada.');
    case 'merek':
    case 'model':
      return tr('Merek dan model paling banyak 60 karakter.');
    case 'lokasi':
      return tr('Lokasi paling banyak 80 karakter.');
    case 'catatan':
      return tr('Catatan paling banyak 500 karakter.');
  }
  if (error.status === 401) return tr('Sesi Anda berakhir. Masuk lagi, lalu ulangi.');
  if (error.status === 403) return tr('Akun Anda tidak berwenang untuk tindakan ini.');
  if (error.status >= 500) return tr('Server sedang bermasalah. Coba lagi beberapa menit lagi.');
  return tr(fallback);
}
