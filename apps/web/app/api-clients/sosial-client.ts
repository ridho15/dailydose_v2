import { apiFetch, ApiError } from '../lib/api-client';
import { tr } from '../lib/bahasa';

export interface MemberPublik {
  id: string;
  nama: string;
  inisial: string;
  tahunBergabung: number;
}

export interface MemberSekelas extends MemberPublik {
  hubungan: 'BELUM' | 'MENUNGGU' | 'AJAKAN_MASUK' | 'TEMAN';
  ajakanId: string | null;
  kelasTerakhir: { nama: string; mulai: string };
}

export interface TemanSaya extends MemberPublik {
  pesanTerakhir: { isi: string; dariSaya: boolean; dikirimPada: string } | null;
  belumDibaca: number;
}

export interface RingkasanSosial {
  siap: boolean;
  tampil: boolean;
  kelasTerhadiri: number;
  sekelas: MemberSekelas[];
  ajakanMasuk: Array<{ id: string; dari: MemberPublik; dikirimPada: string }>;
  ajakanTerkirim: Array<{ id: string; ke: MemberPublik; dikirimPada: string }>;
  teman: TemanSaya[];
  diblokir: MemberPublik[];
  belumDibaca: number;
}

export interface PesanChat {
  id: string;
  dariSaya: boolean;
  isi: string;
  dikirimPada: string;
  dibacaPada: string | null;
}

export interface Percakapan {
  lawan: MemberPublik;
  bisaKirim: boolean;
  pesan: PesanChat[];
}

export interface LaporanMember {
  id: string;
  pelapor: { id: string; nama: string };
  dilapor: { id: string; nama: string };
  cabang: string | null;
  alasan: string;
  pesanTerakhir: Array<{ dari: 'PELAPOR' | 'DILAPOR' | string; isi: string; waktu: string }>;
  status: 'OPEN' | 'HANDLED' | string;
  dibuatPada: string;
  ditangani: { oleh: string; pada: string; catatan: string } | null;
}

export interface DaftarLaporan {
  siap: boolean;
  terbuka: number;
  laporan: LaporanMember[];
}

export interface SosialClient {
  ringkasan(): Promise<RingkasanSosial>;
  jumlahBaru(): Promise<{ ajakan: number; pesan: number }>;
  aturTampil(tampil: boolean): Promise<{ tampil: boolean }>;
  ajak(memberId: string): Promise<{ id: string; status: 'PENDING' | 'ACCEPTED' }>;
  terima(ajakanId: string): Promise<unknown>;
  tolak(ajakanId: string): Promise<unknown>;
  batal(ajakanId: string): Promise<unknown>;
  hapusTeman(memberId: string): Promise<unknown>;
  blokir(memberId: string): Promise<unknown>;
  bukaBlokir(memberId: string): Promise<unknown>;
  laporkan(memberId: string, alasan: string): Promise<unknown>;
  percakapan(memberId: string): Promise<Percakapan>;
  kirimPesan(memberId: string, isi: string): Promise<PesanChat>;
}

export interface LaporanMemberClient {
  daftar(status: 'OPEN' | 'HANDLED'): Promise<DaftarLaporan>;
  tandaiSelesai(id: string, catatan: string): Promise<unknown>;
}

const id = (v: string) => encodeURIComponent(v);
const post = (path: string, body?: unknown, label?: string) =>
  apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}), label });
const hapus = (path: string, label?: string) => apiFetch(path, { method: 'DELETE', label });

export const browserSosialClient: SosialClient = {
  ringkasan: () => apiFetch<RingkasanSosial>('/me/social', { label: 'Memuat teman…' }),
  jumlahBaru: () => apiFetch('/me/social/unread', { label: 'Memeriksa pesan…' }),
  aturTampil: (tampil) => post('/me/social/visibility', { tampil }, 'Menyimpan…') as Promise<{ tampil: boolean }>,
  ajak: (m) => post(`/me/social/members/${id(m)}/request`, {}, 'Mengirim ajakan…') as Promise<{ id: string; status: 'PENDING' | 'ACCEPTED' }>,
  terima: (a) => post(`/me/social/requests/${id(a)}/accept`, {}, 'Menerima…'),
  tolak: (a) => post(`/me/social/requests/${id(a)}/decline`, {}, 'Menghapus ajakan…'),
  batal: (a) => hapus(`/me/social/requests/${id(a)}`, 'Membatalkan…'),
  hapusTeman: (m) => hapus(`/me/social/friends/${id(m)}`, 'Menghapus teman…'),
  blokir: (m) => post(`/me/social/members/${id(m)}/block`, {}, 'Memblokir…'),
  bukaBlokir: (m) => hapus(`/me/social/members/${id(m)}/block`, 'Membuka blokir…'),
  laporkan: (m, alasan) => post(`/me/social/members/${id(m)}/report`, { alasan }, 'Mengirim laporan…'),
  percakapan: (m) => apiFetch<Percakapan>(`/me/social/messages/${id(m)}`, { label: 'Memuat pesan…' }),
  kirimPesan: (m, isi) => post(`/me/social/messages/${id(m)}`, { isi }, 'Mengirim…') as Promise<PesanChat>,
};

export const browserLaporanMemberClient: LaporanMemberClient = {
  daftar: (status) => apiFetch<DaftarLaporan>(`/member-reports?status=${status}`, { label: 'Memuat laporan…' }),
  tandaiSelesai: (laporan, catatan) => post(`/member-reports/${id(laporan)}/handle`, { catatan }, 'Menyimpan…'),
};

// ---------- Pantau chat member (Super Owner) ----------

export interface MemberRingkas {
  id: string;
  nama: string;
}

export type StatusPertemanan = 'BERTEMAN' | 'MENUNGGU' | 'DITOLAK' | 'DIBATALKAN' | 'TIDAK_BERTEMAN';

export interface PercakapanPantau {
  a: MemberRingkas;
  b: MemberRingkas;
  jumlahPesan: number;
  pesanTerakhir: { dariId: string; isi: string; dikirimPada: string } | null;
  /** Hanya di mode aktif: sampai 5 pesan terbaru, urut lama ke baru. */
  pesanTerbaru?: Array<{ id: string; dariId: string; isi: string; dikirimPada: string }>;
  pertemanan: StatusPertemanan;
  diblokirOleh: string[];
}

export interface PertemananPantau {
  id: string;
  pengajak: MemberRingkas;
  diajak: MemberRingkas;
  status: StatusPertemanan;
  diajakPada: string;
  dijawabPada: string | null;
}

export interface HalamanPantau<T> {
  siap: boolean;
  items: T[];
  nextCursor: string | null;
}

export interface IsiChatPantau {
  a: MemberRingkas;
  b: MemberRingkas;
  pesan: Array<{ id: string; dariId: string; isi: string; dikirimPada: string; dibacaPada: string | null }>;
  nextCursor: string | null;
}

export interface PantauChatClient {
  /** `aktif`: hanya percakapan dengan pesan dalam 24 jam terakhir, beserta 5 pesan terbaru. */
  percakapan(input: { memberId?: string; cursor?: string; aktif?: boolean }): Promise<HalamanPantau<PercakapanPantau>>;
  pertemanan(input: { memberId?: string; cursor?: string }): Promise<HalamanPantau<PertemananPantau>>;
  isi(a: string, b: string, cursor?: string): Promise<IsiChatPantau>;
}

const kueri = (input: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(input)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const browserPantauChatClient: PantauChatClient = {
  percakapan: ({ aktif, ...input }) =>
    apiFetch<HalamanPantau<PercakapanPantau>>(`/member-chats/conversations${kueri({ ...input, aktif: aktif ? '1' : undefined })}`, {
      label: 'Memuat percakapan…',
    }),
  pertemanan: (input) =>
    apiFetch<HalamanPantau<PertemananPantau>>(`/member-chats/friendships${kueri(input)}`, { label: 'Memuat pertemanan…' }),
  isi: (a, b, cursor) =>
    apiFetch<IsiChatPantau>(`/member-chats/conversations/${id(a)}/${id(b)}${kueri({ cursor })}`, { label: 'Memuat chat…' }),
};

/** Pesan galat dengan sebab dan langkah perbaikan. */
export function sosialFailure(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return tr('Tidak dapat terhubung ke server. Periksa koneksi internet, lalu coba lagi.');
  const data = error.data as { error?: { code?: string }; code?: string; issues?: Array<{ field?: string; issue?: string }> } | null;
  const code = data?.error?.code ?? data?.code ?? error.code;
  const field = data?.issues?.[0]?.field;
  switch (code) {
    case 'SOCIAL_HIDDEN':
      return tr('Aktifkan "Tampilkan saya ke member lain" dulu untuk mengajak berteman.');
    case 'FRIEND_NOT_CLASSMATE':
      return tr('Ajak berteman hanya bisa ke member yang check-in di kelas yang sama dengan Anda dalam 7 hari terakhir.');
    case 'FRIEND_LIMIT':
      return tr('Batas 30 ajakan berteman hari ini sudah tercapai. Coba lagi besok.');
    case 'FRIEND_SELF':
      return tr('Anda tidak bisa mengajak diri sendiri.');
    case 'ALREADY_FRIENDS':
      return tr('Kalian sudah berteman. Muat ulang halaman untuk melihat daftar teman.');
    case 'MESSAGE_NOT_FRIENDS':
      return tr('Pesan hanya bisa dikirim ke teman. Ajak berteman lagi dari daftar teman sekelas.');
    case 'RATE_LIMITED':
      return tr('Terlalu banyak dalam waktu singkat. Tunggu satu menit, lalu coba lagi.');
    case 'SOCIAL_UNAVAILABLE':
      return tr('Fitur teman belum aktif di server. Hubungi studio.');
    case 'MEMBER_NOT_FOUND':
    case 'RESOURCE_NOT_FOUND':
      return tr('Member atau data ini tidak ditemukan lagi. Muat ulang halaman.');
    case 'REPORT_ALREADY_HANDLED':
      return tr('Laporan ini sudah ditandai selesai oleh staf lain. Muat ulang daftar.');
  }
  if (field === 'isi') return tr('Pesan tidak boleh kosong dan paling banyak 1.000 karakter.');
  if (field === 'alasan') return tr('Tulis alasan laporan 5 sampai 500 karakter.');
  if (field === 'catatan') return tr('Tulis catatan tindakan 5 sampai 500 karakter.');
  if (error.status === 401) return tr('Sesi Anda berakhir. Masuk lagi, lalu ulangi.');
  if (error.status === 403) return tr('Akun Anda tidak berwenang membuka bagian ini.');
  if (error.status >= 500) return tr('Server sedang bermasalah. Coba lagi beberapa menit lagi.');
  return tr(fallback);
}
