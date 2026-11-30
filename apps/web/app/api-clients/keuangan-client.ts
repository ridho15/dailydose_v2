import { apiFetch, ApiError } from '../lib/api-client';
import { tr } from '../lib/bahasa';

export interface AngkaCabang {
  branchId: string;
  branchName: string;
  omsetRp: number;
  payrollRp: number;
  koreksiPayrollRp: number;
  pengeluaranRp: number;
  /** Penjualan minuman (stok keluar karena dijual); menambah laba. */
  penjualanMinumanRp?: number;
  /** Modal yang mengurangi laba: modal paket terjual − pembalikan (bulan lama: sesi terpakai x modal per sesi). */
  modalSesiRp: number;
  /** Sesi paket yang terjual bulan ini (aturan mulai November 2026). */
  sesiTerjual?: number;
  modalTerjualRp?: number;
  /** Pembalikan modal karena pembelian dibatalkan atau di-refund bulan ini. */
  modalBalikRp?: number;
  /** Sesi terpakai; dasar modal hanya untuk bulan sebelum November 2026. */
  sesiTerpakai: number;
  /** Sesi tanpa modal per sesi yang cocok (dihitung Rp0). */
  sesiTanpaModal: number;
  profitRp: number;
  /** Honor instruktur dengan tanggal transfer di bulan ini (mengurangi dana aktual, tidak laba). */
  honorDitransferRp?: number;
  /** Omzet + penjualan minuman − pengeluaran − honor ditransfer bulan ini; dicocokkan dengan mutasi rekening. */
  danaAktualRp?: number;
  /** Bagian omzet yang dibayar tunai (tidak ada di mutasi rekening). */
  omsetTunaiRp?: number;
  targetRp: number | null;
  transaksi: number;
  kelasSelesai: number;
  pengeluaranPerKategori: { category: string; amountRp: number }[];
}

export type MetodeModal = 'PEMAKAIAN' | 'PAKET_TERJUAL' | 'CAMPURAN';

export interface KasPayrollCabang {
  branchId: string;
  branchName: string;
  saldoAwalRp: number;
  masukRp: number;
  /** Honor yang ditransfer bulan ini (menurut tanggal transfer). */
  keluarPayrollRp: number;
  keluarBalikRp: number;
  saldoAkhirRp: number;
  /** Honor bulan ini yang belum ditransfer; tidak ada di server lama. */
  honorTerhutangRp?: number;
}

export interface KasPayrollSimpanan {
  /** False untuk bulan sebelum November 2026. */
  berlaku: boolean;
  cabang: KasPayrollCabang[];
  total: Omit<KasPayrollCabang, 'branchId' | 'branchName'>;
}

export interface RingkasanBulanan {
  period: string;
  from: string;
  until: string;
  metodeModal?: MetodeModal;
  kasPayroll?: KasPayrollSimpanan;
  total: Omit<AngkaCabang, 'branchId' | 'branchName'>;
  cabang: AngkaCabang[];
  tarifBelumDipasang: number;
}

export interface BarisJurnal {
  id: string;
  costId?: string | null;
  tanggal: string;
  arah: 'MASUK' | 'KELUAR';
  keterangan: string;
  kategori: string;
  amountRp: number;
  dicatatOleh: string | null;
  createdById?: string | null;
  createdAt?: string | null;
  branchId: string;
  /** Pengeluaran yang dibayar uang pribadi Super Owner. */
  dibayarOleh?: string | null;
  /** Pengeluaran punya foto/PDF nota (buka lewat alamatNota). */
  adaNota?: boolean;
}

export interface JurnalKas {
  period: string;
  branchId: string | null;
  masukRp: number;
  /** Null untuk peran tanpa akses keuangan (Admin/Manager). */
  keluarRp: number | null;
  selisihRp: number | null;
  terpotong?: boolean;
  rows: BarisJurnal[];
}

export interface KoreksiJam {
  id: string;
  branchId: string;
  instructorId: string;
  instructorName: string | null;
  classSlotId: string;
  className: string | null;
  classStartAt: string;
  hours: number;
  /** Null bila peran tidak berhak melihat nominal honor (mis. Manager). */
  feePerJamRp: number | null;
  amountRp: number | null;
  reason: string;
  decidedByName: string | null;
  createdAt: string;
  evidenceUrl: string;
}

export interface OwnerSingkat {
  id: string;
  nama: string;
}

export interface PorsiCabang {
  branchId: string;
  branchName: string;
  porsi: { ownerId: string; nama: string; persen: number }[];
  lengkap: boolean;
}

export interface BarisSettlement {
  ownerId: string;
  nama: string;
  persen: number;
  hakRp: number;
  reimburseRp: number;
  totalRp: number;
}

export interface SettlementOwner {
  period: string;
  owners: (OwnerSingkat & { hakRp: number; reimburseRp: number; totalRp: number })[];
  cabang: {
    branchId: string;
    branchName: string;
    labaRp: number;
    porsiLengkap: boolean;
    baris: BarisSettlement[];
  }[];
  labaBelumDibagiRp: number;
}

export interface RekeningInstruktur {
  bankName: string;
  swiftCode: string;
  accountNumber: string;
  accountName: string;
  email: string | null;
}

export interface BarisTransfer {
  instructorId: string;
  nama: string;
  totalRp: number;
  terverifikasiRp: number;
  koreksiRp: number;
  kelasTerverifikasi: number;
  belumTerverifikasiRp: number;
  kelasBelumTerverifikasi: number;
  rekening: RekeningInstruktur | null;
}

export interface RingkasanTransfer {
  from: string;
  until: string;
  baris: BarisTransfer[];
  siapRp: number;
  jumlahSiap: number;
  tanpaRekening: number;
  kelasBelumTerverifikasi: number;
}

export interface BerkasTransfer {
  fileName: string;
  base64: string;
  jumlahBaris: number;
  totalRp: number;
}

export interface TarifModalSesi {
  id: string;
  branchId: string;
  /** Kosong = semua tipe kelas di cabang itu. */
  classTypeId: string | null;
  modalPerSesiRp: number;
  effectiveDate: string;
  createdAt: string;
}

export interface StatusHonorBulan {
  periode: string;
  /** False: tabel pembayaran_honor belum dibuat di server. */
  siap: boolean;
  baris: Array<{
    instructorId: string;
    nama: string;
    honorRp: number;
    rekening: { bankName: string; akhiran: string } | null;
    status: 'DIBAYAR' | 'BELUM';
    pembayaran: { id: string; jumlahRp: number; dibayarPada: string; batchId: string } | null;
    selisihRp: number;
  }>;
  totalHonorRp: number;
  totalDibayarRp: number;
  /** Transfer lama tanpa rincian per cabang: tidak mengurangi kas payroll dan dana aktual. */
  tanpaRincian?: number;
}

/** Alamat bukti transfer honor (dibuka di tab baru; server memeriksa izin). */
export const alamatBuktiHonor = (id: string) => `/api/v1/instructor-payouts/${encodeURIComponent(id)}/proof`;

export interface KeuanganClient {
  /** Modal per sesi per cabang dan tipe kelas (dasar laba). */
  daftarModalSesi?(): Promise<TarifModalSesi[]>;
  simpanModalSesi?(input: {
    branchId: string;
    classTypeId: string | null;
    modalPerSesiRp: number;
    effectiveDate: string;
  }): Promise<TarifModalSesi>;
  hapusModalSesi?(id: string): Promise<unknown>;
  /** Honor instruktur tanggal 1 s/d hari ini (tanggal 1: bulan lalu) untuk transfer KlikBCA. */
  transferHonor?(): Promise<RingkasanTransfer>;
  unduhTransferHonor?(): Promise<BerkasTransfer>;
  simpanRekeningInstruktur?(
    instructorId: string,
    rekening: Omit<RekeningInstruktur, 'email'> & { email?: string },
  ): Promise<RekeningInstruktur>;
  /** Status pembayaran honor satu bulan (YYYY-MM) per instruktur. */
  statusPembayaranHonor?(period: string): Promise<StatusHonorBulan>;
  /** Catat transfer honor untuk instruktur terpilih dengan satu bukti transfer (wajib). */
  catatPembayaranHonor?(input: {
    period: string;
    instructorIds: string[];
    bukti: File;
    /** YYYY-MM-DD (WIB). */
    tanggalTransfer: string;
  }): Promise<{
    dibayar: number;
    totalRp: number;
  }>;
  /** Super Owner aktif, untuk pilihan "Dibayar oleh". */
  daftarOwner?(): Promise<OwnerSingkat[]>;
  porsiOwner?(): Promise<PorsiCabang[]>;
  simpanPorsi?(
    branchId: string,
    porsi: { ownerId: string; persen: number }[],
  ): Promise<PorsiCabang>;
  settlementOwner?(period: string): Promise<SettlementOwner>;
  ringkasanBulanan(period: string): Promise<RingkasanBulanan>;
  jurnalKas(input: { branchId?: string; period: string }): Promise<JurnalKas>;
  catatPengeluaran(input: {
    branchId: string;
    incurredOn: string;
    categoryCode: string;
    description: string;
    amountRp: number;
    /** Super Owner yang membayar dengan uang pribadi; kosong berarti kas cabang. */
    dibayarOlehId?: string;
    /** Foto atau PDF nota, wajib. */
    nota: File;
  }): Promise<unknown>;
  daftarKoreksiJam(branchId?: string): Promise<{ items: KoreksiJam[] }>;
  kirimKoreksiJam(input: {
    classSlotId: string;
    instructorId?: string;
    hours: number;
    reason: string;
    evidence: File;
  }): Promise<KoreksiJam>;
  koreksiPengeluaran?(
    id: string,
    input: {
      categoryCode?: string;
      description?: string;
      amountRp?: number;
    },
  ): Promise<unknown>;
  hapusPengeluaran?(id: string, reason?: string): Promise<unknown>;
}

export const browserKeuanganClient: KeuanganClient = {
  async daftarModalSesi() {
    const hasil = await apiFetch<TarifModalSesi[]>('/session-costs', {
      label: 'Memuat modal per sesi…',
    });
    if (!Array.isArray(hasil)) throw new Error('MODAL_TIDAK_DIKENAL');
    return hasil;
  },
  simpanModalSesi(input) {
    return apiFetch<TarifModalSesi>('/session-costs', {
      method: 'POST',
      body: JSON.stringify(input),
      label: 'Menyimpan modal per sesi…',
    });
  },
  hapusModalSesi(id) {
    return apiFetch(`/session-costs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      label: 'Menghapus modal per sesi…',
    });
  },
  async transferHonor() {
    const hasil = await apiFetch<RingkasanTransfer>('/instructor-transfers', {
      label: 'Menghitung honor instruktur…',
    });
    if (!Array.isArray(hasil?.baris)) throw new Error('TRANSFER_TIDAK_DIKENAL');
    return hasil;
  },
  unduhTransferHonor() {
    return apiFetch<BerkasTransfer>('/instructor-transfers/export', {
      method: 'POST',
      body: JSON.stringify({}),
      label: 'Menyiapkan berkas KlikBCA…',
    });
  },
  async statusPembayaranHonor(period) {
    const hasil = await apiFetch<StatusHonorBulan>(`/instructor-payouts?period=${encodeURIComponent(period)}`, {
      label: 'Memuat status pembayaran honor…',
    });
    if (!Array.isArray(hasil?.baris)) throw new Error('STATUS_HONOR_TIDAK_DIKENAL');
    return hasil;
  },
  catatPembayaranHonor(input) {
    const form = new FormData();
    form.set('period', input.period);
    form.set('instructorIds', input.instructorIds.join(','));
    form.set('tanggalTransfer', input.tanggalTransfer);
    form.set('bukti', input.bukti);
    return apiFetch('/instructor-payouts', {
      method: 'POST',
      body: form,
      idempotent: true,
      signal: AbortSignal.timeout(BATAS_WAKTU_CATAT_HONOR_MS),
      label: 'Mencatat transfer honor…',
    });
  },
  simpanRekeningInstruktur(instructorId, rekening) {
    return apiFetch<RekeningInstruktur>(
      `/instructor-transfers/accounts/${encodeURIComponent(instructorId)}`,
      { method: 'PUT', body: JSON.stringify(rekening), label: 'Menyimpan rekening…' },
    );
  },
  daftarOwner() {
    return apiFetch<OwnerSingkat[]>('/owner-settlement/owners', { label: 'Memuat Super Owner…' });
  },
  porsiOwner() {
    return apiFetch<PorsiCabang[]>('/owner-settlement/shares', { label: 'Memuat porsi…' });
  },
  simpanPorsi(branchId, porsi) {
    return apiFetch<PorsiCabang>(`/owner-settlement/shares/${encodeURIComponent(branchId)}`, {
      method: 'PUT',
      body: JSON.stringify({ porsi }),
      label: 'Menyimpan porsi…',
    });
  },
  async settlementOwner(period) {
    const hasil = await apiFetch<SettlementOwner>(
      `/owner-settlement?${new URLSearchParams({ period })}`,
      { label: 'Menghitung settlement…' },
    );
    if (!Array.isArray(hasil?.owners) || !Array.isArray(hasil.cabang))
      throw new Error('SETTLEMENT_TIDAK_DIKENAL');
    return hasil;
  },
  async ringkasanBulanan(period) {
    const hasil = await apiFetch<RingkasanBulanan>(
      `/finance/owner-month?${new URLSearchParams({ period })}`,
      { label: 'Memuat angka keuangan…' },
    );
    if (!hasil?.total || !Array.isArray(hasil.cabang)) throw new Error('RINGKASAN_TIDAK_DIKENAL');
    return hasil;
  },
  async jurnalKas({ branchId, period }) {
    const qs = new URLSearchParams({ period, ...(branchId ? { branchId } : {}) });
    const hasil = await apiFetch<JurnalKas>(`/cash-journal?${qs}`, { label: 'Memuat jurnal kas…' });
    if (!Array.isArray(hasil?.rows)) throw new Error('JURNAL_TIDAK_DIKENAL');
    return hasil;
  },
  catatPengeluaran(input) {
    const form = new FormData();
    form.set('branchId', input.branchId);
    form.set('incurredOn', input.incurredOn);
    form.set('categoryCode', input.categoryCode);
    form.set('description', input.description);
    form.set('amountRp', String(input.amountRp));
    if (input.dibayarOlehId) form.set('dibayarOlehId', input.dibayarOlehId);
    form.set('nota', input.nota);
    return apiFetch('/other-costs', {
      method: 'POST',
      body: form,
      idempotent: true,
      label: 'Mencatat pengeluaran…',
    });
  },
  koreksiPengeluaran(id, input) {
    return apiFetch(`/other-costs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
      label: 'Mengoreksi pengeluaran…',
    });
  },
  hapusPengeluaran(id, reason = 'Koreksi salah ketik dalam batas toleransi') {
    return apiFetch(`/other-costs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
      label: 'Membatalkan pengeluaran…',
    });
  },
  daftarKoreksiJam(branchId) {
    const qs = branchId ? `?${new URLSearchParams({ branchId })}` : '';
    return apiFetch(`/instructor-hour-adjustments${qs}`, { label: 'Memuat koreksi jam…' });
  },
  kirimKoreksiJam(input) {
    const form = new FormData();
    form.set('classSlotId', input.classSlotId);
    if (input.instructorId) form.set('instructorId', input.instructorId);
    form.set('hours', String(input.hours));
    form.set('reason', input.reason);
    form.set('evidence', input.evidence);
    return apiFetch('/instructor-hour-adjustments', {
      method: 'POST',
      body: form,
      label: 'Menyimpan koreksi jam…',
    });
  },
};

const BATAS_WAKTU_CATAT_HONOR_MS = 60_000;

/**
 * Pesan galat pencatatan / status transfer honor: sebab dan langkah perbaikan untuk setiap
 * kemungkinan (422 tanggal, 409 ditolak, 503 tabel, 401, 403, 404, 500, batas waktu).
 */
export function pembayaranHonorFailure(error: unknown, fallback: string): string {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError'))
    return tr('Server tidak menjawab dalam 60 detik. Muat ulang daftar untuk melihat apakah transfer sudah tercatat sebelum mencoba lagi.');
  if (!(error instanceof ApiError))
    return tr('Tidak dapat terhubung ke server. Periksa koneksi internet, lalu coba lagi.');
  const data = error.data as { error?: { code?: string }; code?: string; issues?: Array<{ field?: string; issue?: string }> } | null;
  const code = data?.error?.code ?? data?.code ?? error.code;
  const issues = data?.issues ?? [];
  const tanggal = issues.find((i) => i.field === 'tanggalTransfer')?.issue;
  if (tanggal === 'FUTURE') return tr('Tanggal transfer tidak boleh setelah hari ini. Pilih tanggal transfer yang sebenarnya.');
  if (tanggal === 'BEFORE_PERIOD') return tr('Tanggal transfer tidak boleh sebelum tanggal 1 bulan honor. Periksa bulan honor atau tanggal transfernya.');
  if (tanggal) return tr('Tanggal transfer tidak valid. Pilih tanggal dari kalender.');
  if (code === 'PAYOUT_REJECTED') {
    if (issues.some((i) => i.issue === 'NO_BRANCH'))
      return tr('Honor sebagian instruktur tidak punya cabang (hanya koreksi jam tanpa kelas), jadi tidak bisa dibebankan ke kas cabang. Hapus centangnya atau minta manager mencatat koreksi pada kelas cabangnya.');
    return tr('Sebagian instruktur sudah tercatat dibayar atau honornya Rp0. Muat ulang lalu pilih lagi.');
  }
  if (code === 'PAYOUT_UNAVAILABLE')
    return tr('Pencatatan pembayaran honor belum aktif di server (tabel pembayaran_honor atau pembayaran_honor_cabang belum dibuat). Hubungi pengembang untuk menjalankan SQL di docs/DEPLOY.md.');
  if (error.status === 401) return tr('Sesi Anda berakhir. Masuk lagi, lalu ulangi pencatatan.');
  if (error.status === 403) return tr('Akun Anda tidak berwenang mencatat transfer honor. Minta Super Owner atau Finance melakukannya.');
  if (error.status === 404) return tr('Fitur status pembayaran honor belum ada di server ini. Minta pengembang memasang versi terbaru.');
  if (error.status >= 500) return tr('Server sedang bermasalah dan transfer belum tercatat. Coba lagi beberapa menit lagi; bila berulang, hubungi pengembang.');
  return tr(keuanganFailure(error, fallback));
}

/** Pesan galat yang bisa dipahami staf. */
/** Alamat untuk membuka nota satu pengeluaran (tab baru, sesi staf yang sama). */
export const alamatNota = (costId: string) => `/api/v1/other-costs/${encodeURIComponent(costId)}/nota`;

export function keuanganFailure(error: unknown, fallback: string): string {
  const data = (error instanceof ApiError ? error.data : null) as {
    code?: string;
    error?: { code?: string };
    issues?: Array<{ field?: string; issue?: string }>;
  } | null;
  const code = data?.error?.code ?? data?.code;
  const issue = data?.issues?.[0];
  if (code === 'RECEIPT_REQUIRED') return tr('Foto nota wajib dilampirkan.');
  if (code === 'PAYOUT_REJECTED') return tr('Sebagian instruktur sudah tercatat dibayar atau honornya Rp0. Muat ulang lalu pilih lagi.');
  if (code === 'PAYOUT_UNAVAILABLE') return tr('Pencatatan pembayaran honor belum aktif di server (tabel pembayaran_honor belum dibuat). Hubungi pengembang.');
  if (code === 'EXPENSE_CATEGORY_FORBIDDEN') return tr('Kategori Gaji karyawan hanya bisa dicatat Owner atau Super Owner.');
  if (issue?.field === 'nota' && issue.issue === 'TOO_LARGE') return tr('Foto nota maksimal 8 MB.');
  if (issue?.field === 'nota' || (code === 'UPLOAD_REJECTED' && !issue))
    return tr('Nota harus berupa foto (JPG, PNG, WEBP) atau PDF.');
  if (issue?.field === 'reason') return tr('Alasan minimal 20 karakter dan paling banyak 500.');
  if (issue?.field === 'evidence' && issue.issue === 'TOO_LARGE')
    return tr('Berkas bukti maksimal 8 MB.');
  if (issue?.field === 'evidence') return tr('Bukti harus berupa foto (JPG, PNG, WEBP) atau PDF.');
  if (issue?.field === 'hours')
    return tr('Jam koreksi harus kelipatan setengah jam, paling banyak 8 jam.');
  if (issue?.field === 'amountRp' || code === 'INVALID_AMOUNT')
    return tr('Nominal harus angka bulat lebih dari 0.');
  if (issue?.field === 'incurredOn') return tr('Tanggal pengeluaran tidak valid.');
  if (issue?.field === 'accountNumber' && issue.issue === 'BCA_10_DIGIT')
    return tr('Nomor rekening BCA harus 10 digit.');
  if (issue?.field === 'accountNumber') return tr('Nomor rekening hanya angka, 5 sampai 34 digit.');
  if (issue?.field === 'swiftCode') return tr('Kode SWIFT harus 8 atau 11 huruf/angka.');
  if (issue?.field === 'accountName') return tr('Isi nama pemilik rekening (paling banyak 70 huruf).');
  if (issue?.field === 'bankName') return tr('Pilih bank tujuan.');
  if (issue?.field === 'email') return tr('Alamat email tidak valid.');
  if (code === 'NOTHING_TO_TRANSFER')
    return tr('Belum ada honor yang bisa ditransfer: isi rekening instruktur dulu.');
  if (code === 'FORBIDDEN') return tr('Akun Anda tidak berwenang untuk cabang ini.');
  return tr(fallback);
}
