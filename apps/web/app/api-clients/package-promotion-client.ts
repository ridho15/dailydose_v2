import { foregroundFetch } from '../components/app-loading';
import { ApiError, parseApiError } from '../lib/api-client';
import { tr } from '../lib/bahasa';

export type PackagePromotionRecord = {
  id: string;
  packageId: string;
  name: string;
  label: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  effectiveState: 'SCHEDULED' | 'LIVE' | 'EXPIRED' | 'DRAFT' | 'PAUSED' | 'ARCHIVED';
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;
  discountRp: number;
  promotionalPriceRp: number;
  activeFrom: string;
  activeUntil: string;
  version: number;
  usageCount?: number;
};

export type InternalPackageRecord = {
  id: string;
  branchId: string;
  classTypeId: string;
  businessKey: string;
  name: string;
  sessionCount: number;
  durationDays: number;
  priceRp: number;
  status: 'ACTIVE' | 'INACTIVE';
  effectiveFrom: string;
  effectiveUntil: string | null;
  version: number;
  effectiveState?: 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'INACTIVE';
  isMultiBranch?: boolean;
  /** Pemilik paket boleh menambah 1 kursi teman per kelas. */
  bawaTeman?: boolean;
  /** Kursi teman per kelas (0 sampai 5). */
  maksTeman?: number;
  /** Paket 0 sesi yang menambah masa aktif satu paket member yang masih aktif. */
  perpanjanganMasaAktif?: boolean;
  /** Paket khusus instruktur; kosong = berlaku untuk semua instruktur. */
  allowedInstructors?: Array<{ id: string; displayName: string }>;
  isShareable?: boolean;
  livePromotion?: boolean;
  _count?: { purchases: number; customerPackages: number };
  branch?: { id: string; code: string; name: string };
  classType?: { id: string; code: string; name: string };
  branchScopes?: Array<{
    id: string;
    branchId: string;
    active: boolean;
    branch?: { id: string; code: string; name: string };
  }>;
  classTypeScopes?: Array<{
    id: string;
    classTypeId: string;
    active: boolean;
    classType?: { id: string; code: string; name: string };
  }>;
  promotions?: PackagePromotionRecord[];
  revisions?: Array<{
    id: string;
    revisionNumber: number;
    sessionCount: number;
    durationDays: number;
    priceRp: number;
    effectiveFrom: string;
    effectiveUntil: string | null;
  }>;
  auditActivity?: Array<{
    id: string;
    action: string;
    occurredAt: string;
    reason?: string | null;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    batchId?: string | null;
  }>;
  publicProfile?: Record<string, unknown> | null;
};

export type PackageManagementPage = {
  items: InternalPackageRecord[];
  summary: Partial<Record<'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'INACTIVE', number>>;
  page: { hasMore: boolean; nextCursor: string | null };
};

export type PackageManagementFilters = {
  branchId?: string;
  classTypeId?: string;
  /** 'true' = Bisa Dipakai Bersama, 'false' = Biasa. */
  shareable?: string;
  status?: string;
  effectiveState?: string;
  q?: string;
  from?: string;
  until?: string;
  cursor?: string;
};

/** Paket hasil filter untuk edit massal "Maksimal teman per kelas". */
export type KandidatMaksTeman = {
  id: string;
  name: string;
  businessKey: string;
  status: string;
  effectiveState: string;
  effectiveUntil: string | null;
  maksTeman: number;
  perpanjanganMasaAktif: boolean;
};

export type HasilMaksTemanMassal = {
  batchId: string;
  maksTeman: number;
  updated: Array<{ id: string; name: string; sebelum: number; sesudah: number }>;
};

/** Paket yang membatalkan aksi massal, dari galat `BULK_UPDATE_FAILED` (`details[].field` = ID paket). */
export function paketGagalMassal(error: unknown): Array<{ id: string; issue: string }> {
  const data = (error as ApiError | undefined)?.data as
    | { error?: { details?: Array<{ field?: string; issue?: string }> }; details?: Array<{ field?: string; issue?: string }> }
    | undefined;
  const code = (error as ApiError | undefined)?.code ?? (data as any)?.error?.code ?? (data as any)?.code;
  if (code !== 'BULK_UPDATE_FAILED') return [];
  const details = data?.error?.details ?? data?.details ?? [];
  return details
    .filter((d): d is { field: string; issue: string } => typeof d?.field === 'string' && typeof d?.issue === 'string')
    .map((d) => ({ id: d.field, issue: d.issue }));
}

export const ALASAN_GAGAL_MASSAL: Record<string, string> = {
  NOT_FOUND: 'Paket tidak ditemukan (mungkin sudah dihapus). Muat ulang daftar lalu pilih ulang.',
  EXTENSION_PACKAGE: 'Paket perpanjangan masa aktif tidak punya sesi, jadi tidak bisa membawa teman. Keluarkan dari pilihan.',
  WRITE_FAILED: 'Gagal menyimpan ke database. Coba lagi; bila berulang, hubungi developer.',
  AUDIT_FAILED: 'Gagal mencatat audit log, jadi perubahan dibatalkan. Coba lagi.',
};

export type PromotionOrderPage = {
  items: Array<{
    id: string;
    status: string;
    packagePromotionDiscountRpSnapshot: number | null;
    promotionalPriceRpSnapshot: number | null;
    voucherDiscountRpSnapshot: number | null;
    priceAfterDiscountRpSnapshot: number | null;
    submittedAt: string;
    user: { displayName: string };
    branch: { id: string; name: string };
  }>;
  page: { hasMore: boolean; nextCursor: string | null };
};
export type PackagePromotionPage = {
  items: PackagePromotionRecord[];
  page: { hasMore: boolean; nextCursor: string | null };
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await foregroundFetch(
    `/api/v1${path}`,
    { credentials: 'include', ...init },
    'Memuat promo paket…',
  );
  if (!response.ok) {
    let data: unknown;
    try {
      data = await response.clone().json();
    } catch {
      data = undefined;
    }
    const message =
      (data as any)?.error?.message ??
      (data as any)?.message ??
      (data as any)?.detail ??
      `Request failed with status ${response.status}`;
    const code = (data as any)?.error?.code ?? (data as any)?.code;
    const error = new ApiError(message, response.status, data, code);
    (error as any).response = response;
    throw error;
  }
  return response.json() as Promise<T>;
}

const headers = () => ({
  'content-type': 'application/json',
  'idempotency-key': crypto.randomUUID(),
});

export const browserPackagePromotionClient = {
  async packages(filters: PackageManagementFilters = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    return request<PackageManagementPage>(`/packages${query.size ? `?${query.toString()}` : ''}`);
  },
  async detail(id: string) {
    const res = await request<any>(`/packages/${encodeURIComponent(id)}`);
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
  promotions(packageId: string, cursor?: string) {
    const query = new URLSearchParams();
    if (cursor) query.set('cursor', cursor);
    return request<PackagePromotionPage>(
      `/packages/${encodeURIComponent(packageId)}/promotions${query.size ? `?${query}` : ''}`,
    );
  },
  create(packageId: string, input: Record<string, unknown>) {
    return request<PackagePromotionRecord>(
      `/packages/${encodeURIComponent(packageId)}/promotions`,
      { method: 'POST', headers: headers(), body: JSON.stringify(input) },
    );
  },
  update(id: string, input: Record<string, unknown>) {
    return request<PackagePromotionRecord>(`/package-promotions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify(input),
    });
  },
  /** Jeda dan arsip wajib beralasan; aktifkan tidak. Tidak ada alasan bawaan buatan klien. */
  transition(
    id: string,
    action: 'activate' | 'pause' | 'archive',
    expectedVersion: number,
    reason?: string,
  ) {
    return request<PackagePromotionRecord>(
      `/package-promotions/${encodeURIComponent(id)}/${action}`,
      {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ expectedVersion, ...(reason ? { reason } : {}) }),
      },
    );
  },
  orders(id: string, cursor?: string) {
    const query = new URLSearchParams();
    if (cursor) query.set('cursor', cursor);
    return request<PromotionOrderPage>(
      `/package-promotions/${encodeURIComponent(id)}/orders${query.size ? `?${query}` : ''}`,
    );
  },
  async createPackage(input: Record<string, unknown>) {
    const res = await request<any>('/packages', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(input),
    });
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
  async updatePackage(id: string, input: Record<string, unknown>) {
    const res = await request<any>(`/packages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify(input),
    });
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
  maksTemanKandidat(filters: PackageManagementFilters = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value && key !== 'cursor') query.set(key, value);
    return request<{ items: KandidatMaksTeman[] }>(
      `/package-bulk/max-friends/candidates${query.size ? `?${query}` : ''}`,
    );
  },
  simpanMaksTemanMassal(input: { packageIds: string[]; maksTeman: number; reason: string }) {
    return request<HasilMaksTemanMassal>('/package-bulk/max-friends', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(input),
    });
  },
  async revisePackage(id: string, input: Record<string, unknown>) {
    const res = await request<any>(`/packages/${encodeURIComponent(id)}/revisions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(input),
    });
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
  async replacePackageScopes(id: string, input: Record<string, unknown>) {
    const res = await request<any>(`/packages/${encodeURIComponent(id)}/scopes`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(input),
    });
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
  async transitionPackage(
    id: string,
    action: 'deactivate' | 'reactivate',
    expectedVersion: number,
    /** Wajib saat menonaktifkan; aktifkan kembali tanpa alasan. */
    reason?: string,
  ) {
    const res = await request<any>(`/packages/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ expectedVersion, ...(reason ? { reason } : {}) }),
    });
    return (res?.package ? { ...res.package, ...res } : (res?.body ?? res)) as InternalPackageRecord;
  },
};

const promotionMessages: Record<string, string> = {
  PROMOTION_OVERLAP:
    'Sudah ada promo aktif pada paket ini di periode yang sama. Ubah periode atau jeda promo yang lain terlebih dahulu.',
  PROMOTION_EXPIRED: 'Periode promo ini sudah berakhir dan tidak dapat diaktifkan lagi.',
  STALE_VERSION: 'Promo ini diubah orang lain. Muat ulang halaman lalu ulangi perubahan Anda.',
  INVALID_STATE: 'Status promo tidak mengizinkan perubahan ini (mis. sudah diarsipkan).',
  FORBIDDEN: 'Anda tidak memiliki izin mengelola promo paket.',
  RESOURCE_NOT_FOUND: 'Promo atau paket tidak ditemukan.',
  RESOURCE_EXISTS:
    'Business Key (kode paket) sudah digunakan oleh paket lain. Silakan gunakan Business Key yang berbeda.',
  CANNOT_DELETE_PACKAGE_WITH_DEPENDENCIES:
    'Paket tidak dapat dihapus karena sudah memiliki riwayat data. Gunakan fitur Nonaktifkan untuk mengarsipkan paket ini.',
  DATABASE_TABLE_MISSING:
    'Server belum siap untuk perubahan ini (tabel baru belum dibuat). Hubungi developer.',
  PACKAGE_EXTENSION_UNAVAILABLE:
    'Paket perpanjangan masa aktif belum bisa disimpan karena tabelnya belum dibuat di server. Minta developer menjalankan SQL paket_perpanjangan dan perpanjangan_paket di docs/DEPLOY.md.',
  CONCURRENCY_CONFLICT:
    'Terjadi konflik konkurensi pada transaksi. Silakan coba kembali.',
  PACKAGE_INSTRUCTOR_UNAVAILABLE:
    'Paket khusus instruktur belum bisa disimpan karena tabelnya belum dibuat di server. Minta developer menjalankan SQL paket_instruktur di docs/DEPLOY.md, atau kosongkan pilihan instruktur.',
};

/** Pesan Indonesia untuk kegagalan promo; membaca kode dari respons problem-details. */
export async function promotionFailure(error: unknown, fallback: string): Promise<string> {
  let errObj = error;
  const res = (error as { response?: unknown })?.response;
  if (res && typeof (res as any).clone === 'function') {
    try {
      const clonedData = await (res as Response).clone().json();
      errObj = {
        status: (res as Response).status,
        data: clonedData,
        response: { status: (res as Response).status, data: clonedData },
      };
    } catch {
      errObj = { status: (res as Response).status };
    }
  }

  const parsed = parseApiError(errObj);
  const code = parsed.code;
  const detailsArray = Array.isArray(parsed.details) ? parsed.details : [];
  const issue = (detailsArray[0] as { issue?: string } | undefined)?.issue;

  if (code === 'VALIDATION_ERROR') {
    if (issue === 'TOO_LARGE') return tr('Nilai diskon terlalu besar (persen maks. 90; nominal harus di bawah harga paket).');
    if (issue === 'BEFORE_START') return tr('Tanggal berakhir harus setelah tanggal mulai.');
    if (issue === 'BEFORE_FROM') return tr('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.');
    if (issue === 'IN_THE_PAST') return tr('Tanggal berakhir promo sudah lewat.');
    if (issue === 'EXTENSION_MUST_BE_ZERO')
      return tr('Paket perpanjangan masa aktif harus 0 sesi. Ubah jumlah sesi menjadi 0 atau hapus centang Perpanjangan masa aktif.');
    return tr('Data yang dimasukkan belum valid. Pastikan Business Key, nama paket, jumlah sesi (min. 1), dan harga telah terisi dengan benar.');
  }
  if (issue) return tr(issue);
  if (code && promotionMessages[code]) return tr(promotionMessages[code]!);

  if (parsed.status === 403) return tr(promotionMessages.FORBIDDEN!);
  if (parsed.status === 404) return tr(promotionMessages.RESOURCE_NOT_FOUND!);
  if (parsed.status === 409) {
    if (code && promotionMessages[code]) return tr(promotionMessages[code]!);
    return tr(promotionMessages.PROMOTION_OVERLAP!);
  }

  if (
    parsed.message &&
    !parsed.message.startsWith('Request failed') &&
    !parsed.message.startsWith('offline') &&
    !parsed.message.startsWith('Http error')
  ) {
    return tr(parsed.message);
  }

  return tr(fallback);
}
