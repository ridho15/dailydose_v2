import type { Bahasa } from '../lib/bahasa';

/**
 * Menyimpan bahasa tampilan ke akun (PUT /me/language) supaya ikut ke perangkat lain dan dipakai untuk
 * notifikasi, WhatsApp, dan email. Fire-and-forget: kegagalan (offline, sesi habis, tabel belum dibuat)
 * diabaikan karena pilihan tetap berlaku di browser ini lewat cookie `dd_bahasa`.
 */
export function simpanBahasaAkun(bahasa: Bahasa): void {
  try {
    void fetch('/api/v1/me/language', {
      method: 'PUT',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ bahasa }),
    }).catch(() => undefined);
  } catch {
    // fetch tidak tersedia (lingkungan non-browser): abaikan.
  }
}
