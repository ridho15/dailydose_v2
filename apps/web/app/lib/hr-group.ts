import { tr } from './bahasa';
/**
 * Masuk dengan Akun HR Group (SSO). Tombol hanya tampil bila API juga menyalakannya: syaratnya sama
 * dengan `hrGroupConfig` di apps/api/src/identity/hr-group.ts (web dan API berbagi env yang sama di
 * container). Dibaca di server saat permintaan, jadi tidak perlu build ulang untuk menyalakan/mematikan.
 */
const REQUIRED = ['HRG_ISSUER', 'HRG_CLIENT_ID', 'HRG_CLIENT_SECRET', 'HRG_REDIRECT_URI', 'HRG_BRIDGE_SECRET'] as const;

export function hrGroupEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.HRG_ENABLED?.trim() === 'true' && REQUIRED.every((key) => Boolean(env[key]?.trim()));
}

export function hrGroupStartHref(returnTo: string, idp?: 'google'): string {
  const params = new URLSearchParams({ returnTo: returnTo || '/workspace' });
  if (idp) params.set('idp', idp);
  return `/api/v1/auth/hr-group/start?${params.toString()}`;
}

/** Pesan untuk `?hrg_error=<kode>` dari callback API. */
const hrGroupErrors: Record<string, string> = {
  cancelled: 'Masuk dengan HR Group dibatalkan.',
  state: 'Waktu masuk dengan HR Group habis. Silakan coba lagi.',
  token: 'Akun HR Group Anda tidak dapat diverifikasi. Silakan coba lagi.',
  ambiguous:
    'Nomor atau email HR Group Anda cocok dengan lebih dari satu akun Daily Dose. Hubungi studio agar kami bisa membereskannya.',
  inactive: 'Akun Daily Dose Anda tidak aktif. Silakan hubungi studio.',
  no_branch:
    'Akun staf Anda belum di-assign ke cabang mana pun, jadi belum bisa masuk dengan HR Group. Minta Owner atau Super Owner memilih cabang Anda di menu Pengguna.',
  server: 'Masuk dengan HR Group sedang tidak tersedia. Coba lagi nanti, atau masuk dengan kata sandi.',
};

export function hrGroupErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return tr(hrGroupErrors[code] ?? hrGroupErrors.server!);
}
