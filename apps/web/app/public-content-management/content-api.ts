
import { tr } from '../lib/bahasa';export class ContentApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly details: Array<{ field?: string; issue?: string }> = [],
  ) {
    super(code ?? `HTTP_${status}`);
  }
}

export async function request(path: string, init?: RequestInit) {
  const r = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as {
      error?: { code?: string; details?: Array<{ field?: string; issue?: string }> };
    };
    throw new ContentApiError(r.status, body.error?.code, body.error?.details ?? []);
  }
  return r.json();
}

/** Pesan Indonesia untuk kegagalan simpan/terbit konten. `faq` memakai kata-kata untuk FAQ, bukan slider. */
export function contentFailure(error: unknown, fallback: string, context: 'slider' | 'faq' = 'slider'): string {
  const failure = error as ContentApiError;
  const issues = failure?.details?.map((detail) => detail.issue) ?? [];
  if (failure?.code === 'VALIDATION_ERROR') {
    if (context === 'faq') {
      if (issues.includes('TOO_SHORT')) return tr('Pertanyaan dan jawaban minimal 5 karakter.');
      if (issues.includes('REQUIRED')) return tr('Pertanyaan dan jawaban setiap butir wajib diisi.');
      if (issues.includes('TOO_LONG'))
        return tr('Ada pertanyaan (maks. 200 karakter) atau jawaban (maks. 1500 karakter) yang terlalu panjang.');
      return tr('Isi FAQ belum valid. Isi minimal 1 dan maksimal 50 pertanyaan.');
    }
    if (issues.includes('UNSAFE_URL'))
      return tr('Alamat gambar atau tautan tombol tidak aman. Gunakan alamat relatif (mis. /packages) atau https.');
    if (issues.includes('REQUIRED')) return tr('Judul, deskripsi, dan gambar setiap slide wajib diisi.');
    if (issues.includes('TOO_LONG')) return tr('Ada teks slide yang terlalu panjang. Persingkat lalu coba lagi.');
    return tr('Isi slider belum valid. Periksa jumlah slide (maks. 10), durasi, dan isian setiap slide.');
  }
  if (failure?.status === 403 || failure?.status === 404)
    return context === 'faq'
      ? tr('Anda tidak memiliki izin mengelola FAQ.')
      : tr('Anda tidak memiliki izin mengelola konten beranda.');
  return fallback;
}
