import { bacaOpsional } from '../foundation/tabel-opsional';
import type { InstructorFeeRow } from './instructor-fee-calculator';

/**
 * Honor instruktur bertingkat menurut jumlah customer hadir (keputusan pemilik 30 November 2026).
 * Contoh batas 3: kelas dengan 1-3 customer hadir memakai tarif dasar per jam, 4 ke atas memakai tarif atas.
 * Yang dihitung: booking yang hadir, ditambah kursi teman (paket bawa teman) bila member pemiliknya hadir
 * di kelas yang sama, karena teman datang bersama member dan pindaian QR hanya mencatat satu booking.
 */

type Db = any;

/** Tambahkan aturan bertingkat (bila ada) ke setiap baris tarif. Tanpa tabelnya, tarif tetap rata. */
export async function lengkapiTarifBertingkat<T extends Pick<InstructorFeeRow, 'id'>>(
  db: Db,
  fees: readonly T[],
): Promise<Array<T & Pick<InstructorFeeRow, 'batasPeserta' | 'feePerJamAtasRp'>>> {
  const ids = fees.map((f) => f.id).filter((id): id is string => Boolean(id));
  if (ids.length === 0 || typeof db?.tarifHonorBertingkat?.findMany !== 'function') return [...fees];
  const rows: Array<{ feeId: string; batasPeserta: number; feePerJamAtasRp: number }> = await bacaOpsional(
    'tarif_honor_bertingkat',
    () => db.tarifHonorBertingkat.findMany({ where: { feeId: { in: ids } } }),
    [],
  );
  const per = new Map(rows.map((r) => [r.feeId, r]));
  return fees.map((f) => {
    const t = f.id ? per.get(f.id) : undefined;
    return t ? { ...f, batasPeserta: t.batasPeserta, feePerJamAtasRp: t.feePerJamAtasRp } : f;
  });
}

/** Jumlah customer hadir per kelas (lihat aturan di atas). Kelas tanpa booking tidak ada di peta (0). */
export async function pesertaHadirPerKelas(db: Db, slotIds: readonly string[]): Promise<Map<string, number>> {
  const ids = [...new Set(slotIds.filter(Boolean))];
  const hasil = new Map<string, number>();
  if (ids.length === 0 || typeof db?.pemesananKelas?.findMany !== 'function') return hasil;
  const bookings: Array<{ id: string; classSlotId: string; userId: string; status: string; attendance: { id: string } | null }> =
    await db.pemesananKelas.findMany({
      where: { classSlotId: { in: ids }, status: { not: 'CANCELLED' } },
      select: { id: true, classSlotId: true, userId: true, status: true, attendance: { select: { id: true } } },
    });
  if (bookings.length === 0) return hasil;
  const teman = new Set(
    (
      await bacaOpsional<Array<{ bookingId: string }>>(
        'booking_teman',
        () => db.bookingTeman.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) } }, select: { bookingId: true } }),
        [],
      )
    ).map((t) => t.bookingId),
  );
  const hadir = (b: (typeof bookings)[number]) => b.status === 'ATTENDED' || Boolean(b.attendance);
  const pemilikHadir = new Set(
    bookings.filter((b) => hadir(b) && !teman.has(b.id)).map((b) => `${b.classSlotId}:${b.userId}`),
  );
  for (const b of bookings) {
    const dihitung = hadir(b) || (teman.has(b.id) && pemilikHadir.has(`${b.classSlotId}:${b.userId}`));
    if (dihitung) hasil.set(b.classSlotId, (hasil.get(b.classSlotId) ?? 0) + 1);
  }
  return hasil;
}

/** Satu langkah untuk pemakai kalkulator honor: tarif dilengkapi aturan bertingkat, kelas dengan jumlah peserta. */
export async function siapkanHonorBertingkat<F extends Pick<InstructorFeeRow, 'id'>, S extends { id: string }>(
  db: Db,
  fees: readonly F[],
  slots: readonly S[],
) {
  const [tarif, peserta] = await Promise.all([
    lengkapiTarifBertingkat(db, fees),
    pesertaHadirPerKelas(db, slots.map((s) => s.id)),
  ]);
  return {
    fees: tarif,
    slots: slots.map((s) => ({ ...s, jumlahPeserta: peserta.get(s.id) ?? 0 })),
    peserta,
  };
}
