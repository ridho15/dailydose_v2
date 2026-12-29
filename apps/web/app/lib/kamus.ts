/**
 * Kamus terjemahan. Kunci = teks sumber bahasa Indonesia persis seperti di kode; `en` = Inggris,
 * `zh` = Mandarin (aksara sederhana). Teks yang belum ada di sini tampil dalam bahasa Indonesia.
 * `{nama}` adalah variabel yang diisi saat dipanggil, mis. t('Lihat detail {nama}', { nama }).
 *
 * Dipecah per area (folder `kamus/`) supaya terjemahan tiap bagian aplikasi bisa dikerjakan terpisah.
 * Kunci yang sama di dua berkas harus punya terjemahan yang sama (diperiksa `bahasa.test.tsx`).
 */
export type EntriKamus = { en: string; zh: string };

import { KAMUS_DASAR } from './kamus/dasar';
import { KAMUS_MEMBER_AKUN } from './kamus/member-akun';
import { KAMUS_MEMBER_KELAS } from './kamus/member-kelas';
import { KAMUS_MEMBER_TRANSAKSI } from './kamus/member-transaksi';
import { KAMUS_PUBLIK } from './kamus/publik';
import { KAMUS_STAF_UMUM } from './kamus/staf-umum';
import { KAMUS_STAF_BERANDA } from './kamus/staf-beranda';
import { KAMUS_STAF_KEUANGAN } from './kamus/staf-keuangan';
import { KAMUS_STAF_MASTER } from './kamus/staf-master';
import { KAMUS_STAF_KEUANGAN_LAIN } from './kamus/staf-keuangan-lain';
import { KAMUS_STAF_BANK } from './kamus/staf-bank';

/** Per berkas, untuk pemeriksaan konsistensi di tes. */
export const KAMUS_PER_AREA: Record<string, Record<string, EntriKamus>> = {
  dasar: KAMUS_DASAR,
  member_akun: KAMUS_MEMBER_AKUN,
  member_kelas: KAMUS_MEMBER_KELAS,
  member_transaksi: KAMUS_MEMBER_TRANSAKSI,
  publik: KAMUS_PUBLIK,
  staf_umum: KAMUS_STAF_UMUM,
  staf_beranda: KAMUS_STAF_BERANDA,
  staf_keuangan: KAMUS_STAF_KEUANGAN,
  staf_master: KAMUS_STAF_MASTER,
  staf_keuangan_lain: KAMUS_STAF_KEUANGAN_LAIN,
  staf_bank: KAMUS_STAF_BANK,
};

export const KAMUS: Record<string, EntriKamus> = {
  ...KAMUS_DASAR,
  ...KAMUS_MEMBER_AKUN,
  ...KAMUS_MEMBER_KELAS,
  ...KAMUS_MEMBER_TRANSAKSI,
  ...KAMUS_PUBLIK,
  ...KAMUS_STAF_UMUM,
  ...KAMUS_STAF_BERANDA,
  ...KAMUS_STAF_KEUANGAN,
  ...KAMUS_STAF_MASTER,
  ...KAMUS_STAF_KEUANGAN_LAIN,
  ...KAMUS_STAF_BANK,
};
