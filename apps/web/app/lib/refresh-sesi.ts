/**
 * Perpanjang sesi web memakai cookie refresh (HttpOnly). Banyak permintaan yang mendapat 401 bersamaan
 * (token akses 15 menit habis saat aplikasi lama tidak dibuka) hanya memicu SATU panggilan refresh;
 * semuanya menunggu hasil yang sama. Mengembalikan true bila sesi berhasil diperpanjang.
 */
let berjalan: Promise<boolean> | null = null;

export function refreshSesiSekali(): Promise<boolean> {
  if (!berjalan) {
    berjalan = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        // Beri jeda singkat supaya permintaan yang datang tepat setelahnya memakai hasil yang sama.
        setTimeout(() => {
          berjalan = null;
        }, 1_000);
      });
  }
  return berjalan;
}

/** Rute yang tidak boleh memicu refresh otomatis (refresh/login/logout sendiri). */
export const bukanUntukRefresh = (url: string) => /\/api\/v1\/auth\//.test(url);
