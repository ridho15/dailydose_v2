import { HttpStatus } from '@nestjs/common';
import { ApiProblem } from '../identity/security';
import { bacaOpsional } from '../foundation/tabel-opsional';

/**
 * Kunci pembatalan per cabang (keputusan pemilik 16 Desember 2026, dipakai pertama di Untar).
 * Bila aktif, di bawah batas H-12 tidak ada jalan untuk membatalkan: member tidak bisa mengajukan,
 * admin juga tidak. Kelas tetap berjalan dan diselesaikan otomatis; sesi member yang tidak datang
 * terpotong seperti biasa (NO_SHOW). Pembatalan sebelum batas H-12 tidak berubah.
 *
 * Disimpan di tabel lepas `kunci_batal_cabang`. Bila tabelnya belum dibuat, kunci dianggap mati
 * sehingga perilaku lama tetap berjalan.
 */
type Db = {
  kunciBatalCabang?: {
    findUnique(args: unknown): Promise<{ aktif: boolean } | null>;
  };
};

export async function kunciBatalAktif(db: Db, branchId: string): Promise<boolean> {
  if (typeof db.kunciBatalCabang?.findUnique !== 'function') return false;
  const row = await bacaOpsional(
    'kunci_batal_cabang',
    () => db.kunciBatalCabang!.findUnique({ where: { branchId }, select: { aktif: true } }),
    null,
  );
  return Boolean(row?.aktif);
}

/** Galat saat cabang mengunci pembatalan kurang dari H-12. */
export const pembatalanDikunci = () =>
  new ApiProblem('LATE_CANCELLATION_LOCKED', HttpStatus.CONFLICT, false, [
    { field: 'booking', issue: 'BRANCH_LOCKS_LATE_CANCELLATION' },
  ]);
