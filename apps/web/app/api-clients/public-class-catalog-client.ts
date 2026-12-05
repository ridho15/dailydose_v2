import {
  publicApiStatus,
  publicGeneratedApi,
  type PublicBranch,
  type PublicClassTypeRef,
  type PublicScheduleSummary,
} from './public-api-client';
import { appLoading } from '../components/app-loading';
import { apiFetch } from '../lib/api-client';
import { tr } from '../lib/bahasa';

export type { PublicBranch };

export type PublicClassSlot = Omit<
  PublicScheduleSummary,
  'startAt' | 'endAt' | 'branch' | 'classType'
> & {
  branchId: string;
  classType: PublicClassTypeRef;
  instructor?: { displayName: string } | null;
  startAt: string;
  endAt: string;
};

export interface PublicClassCatalogResult {
  branches: PublicBranch[];
  items: PublicClassSlot[];
  range: { from: string; until: string };
  /**
   * Hanya dari jadwal member: nama instruktur bila semua paket aktif member khusus instruktur
   * tertentu (jadwal sudah disaring server). `null`/tidak ada = semua kelas.
   */
  instructorScope?: string[] | null;
}

export interface PublicClassCatalogClient {
  list(input: { branchId?: string; from?: Date; until?: Date }): Promise<PublicClassCatalogResult>;
}

type JadwalMentah = {
  branches: PublicBranch[];
  items: Array<any>;
  range: { from: string; until: string };
  instructorScope?: string[] | null;
};

function normalJadwal(result: JadwalMentah, input: { branchId?: string }): PublicClassCatalogResult {
  return {
      branches: result.branches,
      items: result.items.map((item) => ({
        ...item,
        branchId: input.branchId ?? item.branch?.id ?? '',
        classType: item.classType as PublicClassTypeRef,
        startAt: typeof item.startAt === 'string' ? item.startAt : (item.startAt as any).toISOString(),
        endAt: typeof item.endAt === 'string' ? item.endAt : (item.endAt as any).toISOString(),
      })),
      range: {
        from: typeof result.range.from === 'string' ? result.range.from : (result.range.from as any).toISOString(),
        until: typeof result.range.until === 'string' ? result.range.until : (result.range.until as any).toISOString(),
      },
      instructorScope: result.instructorScope ?? null,
    };
}

export const browserPublicClassCatalogClient: PublicClassCatalogClient = {
  async list(input) {
    const result = await appLoading.track(
      publicGeneratedApi.classes.listPublicClassSchedule(input),
      { label: 'Memuat jadwal…' },
    );
    return normalJadwal(result, input);
  },
};

/**
 * Jadwal untuk member yang login: sama dengan katalog publik, tetapi bila semua paket aktif member
 * khusus instruktur tertentu, server hanya mengirim kelas instruktur tersebut.
 */
export const browserMemberClassCatalogClient: PublicClassCatalogClient = {
  async list(input) {
    const params = new URLSearchParams();
    if (input.branchId) params.set('branchId', input.branchId);
    if (input.from) params.set('from', input.from.toISOString());
    if (input.until) params.set('until', input.until.toISOString());
    const qs = params.toString();
    const result = await apiFetch<JadwalMentah>(`/me/class-schedule${qs ? `?${qs}` : ''}`, {
      label: tr('Memuat jadwal…'),
    });
    return normalJadwal(result, input);
  },
};

export function publicCatalogFailure(error: unknown) {
  const status = publicApiStatus(error);
  if (status === 404) return tr('Studio tidak tersedia.');
  if (status === 422) return tr('Rentang tanggal tidak valid.');
  if (status === 503) return tr('Jadwal sedang tidak tersedia. Silakan coba kembali.');
  return tr('Jadwal gagal dimuat. Koneksi internet terputus saat mengambil data.');
}

