import { HttpStatus } from '@nestjs/common';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import { ApiProblem } from '../identity/security';

/**
 * Paket khusus instruktur: paket yang hanya bisa dipakai di kelas yang diajar instruktur tertentu.
 * Daftar instruktur disimpan di `paket_instruktur` (satu baris per pasangan paket-instruktur, tanpa
 * relasi) supaya tabel `paket` tidak berubah. Paket tanpa baris di tabel ini berlaku untuk semua
 * instruktur, jadi semua paket lama tetap seperti sebelumnya.
 */
const TABEL = 'paket_instruktur';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAKS_INSTRUKTUR = 50;

/**
 * Dari body form paket (`allowedInstructorIds`). `undefined` = tidak diubah, `[]` = semua instruktur.
 */
export function bacaInstrukturPaket(body: any): string[] | undefined {
  const nilai = body?.allowedInstructorIds;
  if (nilai === undefined) return undefined;
  if (nilai === null) return [];
  if (!Array.isArray(nilai) || nilai.length > MAKS_INSTRUKTUR || nilai.some((id) => typeof id !== 'string' || !UUID.test(id)))
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
      { field: 'allowedInstructorIds', issue: 'INVALID' },
    ]);
  return [...new Set(nilai as string[])];
}

/** Daftar instruktur per paket. Paket yang tidak ada di peta berlaku untuk semua instruktur. */
export async function instrukturPaket(db: any, packageIds: readonly string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(packageIds.filter(Boolean))];
  if (!ids.length || typeof db?.paketInstruktur?.findMany !== 'function') return new Map();
  const rows = await bacaOpsional<Array<{ packageId: string; instructorId: string }>>(
    TABEL,
    () => db.paketInstruktur.findMany({ where: { packageId: { in: ids } }, select: { packageId: true, instructorId: true } }),
    [],
  );
  const peta = new Map<string, string[]>();
  for (const r of rows) peta.set(r.packageId, [...(peta.get(r.packageId) ?? []), r.instructorId]);
  return peta;
}

/**
 * Mengganti seluruh daftar instruktur paket. Semua id harus akun instruktur aktif. Bila tabelnya
 * belum dibuat, pembatasan ditolak (bukan diabaikan diam-diam) supaya admin tidak mengira paketnya
 * sudah dibatasi; mengosongkan daftar tetap boleh.
 */
export async function simpanInstrukturPaket(
  tx: any,
  packageId: string,
  instructorIds: string[] | undefined,
  actorId: string,
): Promise<string[] | undefined> {
  if (instructorIds === undefined) return undefined;
  const tersedia = typeof tx?.paketInstruktur?.createMany === 'function' && (await tabelOpsionalAda(tx, TABEL));
  if (!tersedia) {
    if (instructorIds.length) throw new ApiProblem('PACKAGE_INSTRUCTOR_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return [];
  }
  if (instructorIds.length) {
    const valid = await tx.user.findMany({
      where: { id: { in: instructorIds }, role: 'INSTRUCTOR', status: 'ACTIVE' },
      select: { id: true },
    });
    const adaSemua = new Set(valid.map((u: { id: string }) => u.id));
    if (instructorIds.some((id) => !adaSemua.has(id)))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'allowedInstructorIds', issue: 'NOT_ACTIVE_INSTRUCTOR' },
      ]);
  }
  await tx.paketInstruktur.deleteMany({ where: { packageId } });
  if (instructorIds.length)
    await tx.paketInstruktur.createMany({
      data: instructorIds.map((instructorId) => ({ packageId, instructorId, updatedById: actorId })),
    });
  return instructorIds;
}

/** `null` bila paket boleh dipakai di kelas instruktur ini. Kelas tanpa instruktur ditolak untuk paket khusus. */
export function instrukturDitolak(
  diizinkan: readonly string[] | null | undefined,
  instructorId: string | null | undefined,
): 'PACKAGE_INSTRUCTOR_MISMATCH' | null {
  if (!diizinkan?.length) return null;
  return instructorId && diizinkan.includes(instructorId) ? null : 'PACKAGE_INSTRUCTOR_MISMATCH';
}

/** Untuk jalur yang memeriksa satu paket (pindah jam, ubah jadwal, walk-in). */
export async function pastikanInstrukturPaket(
  db: any,
  packageId: string | null | undefined,
  instructorId: string | null | undefined,
  status: HttpStatus = HttpStatus.CONFLICT,
) {
  if (!packageId) return;
  const ditolak = instrukturDitolak((await instrukturPaket(db, [packageId])).get(packageId), instructorId);
  if (ditolak) throw new ApiProblem(ditolak, status);
}

export type InstrukturRingkas = { id: string; displayName: string };

/** Seperti `instrukturPaket`, ditambah nama instruktur untuk ditampilkan di Kelola Paket. */
export async function instrukturPaketDenganNama(db: any, packageIds: readonly string[]): Promise<Map<string, InstrukturRingkas[]>> {
  const peta = await instrukturPaket(db, packageIds);
  const semuaId = [...new Set([...peta.values()].flat())];
  if (!semuaId.length) return new Map();
  const users: InstrukturRingkas[] = await db.user.findMany({
    where: { id: { in: semuaId } },
    select: { id: true, displayName: true },
  });
  const nama = new Map(users.map((u) => [u.id, u.displayName]));
  return new Map(
    [...peta].map(([pkgId, ids]) => [
      pkgId,
      ids
        .map((id) => ({ id, displayName: nama.get(id) ?? 'Instruktur dihapus' }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id')),
    ]),
  );
}

/**
 * Cakupan jadwal member: bila SEMUA paket aktif yang masih bisa dipakai member (milik sendiri atau
 * paket bersama tempat ia terdaftar) adalah paket khusus instruktur, jadwal hanya menampilkan kelas
 * instruktur-instruktur itu. `null` = tanpa batasan: member tanpa paket aktif (masih bisa membeli
 * paket lain) atau punya minimal satu paket yang berlaku untuk semua instruktur.
 */
export async function cakupanInstrukturMember(
  db: any,
  userId: string,
  now = new Date(),
): Promise<InstrukturRingkas[] | null> {
  const paket: Array<{ packageId: string; purchaseId: string | null; purchase: { status: string } | null }> =
    await db.paketPelanggan.findMany({
      where: {
        status: 'ACTIVE',
        remainingSessions: { gt: 0 },
        validUntil: { gt: now },
        OR: [{ userId }, { package: { isShareable: true }, sharedMembers: { some: { userId } } }],
      },
      select: { packageId: true, purchaseId: true, purchase: { select: { status: true } } },
    });
  // Sama dengan aturan booking: paket dari pembelian yang belum lunas belum bisa dipakai.
  const bisaDipakai = paket.filter((p) => !p.purchaseId || p.purchase?.status === 'PAID');
  if (!bisaDipakai.length) return null;
  const peta = await instrukturPaketDenganNama(db, bisaDipakai.map((p) => p.packageId));
  if (bisaDipakai.some((p) => !peta.get(p.packageId)?.length)) return null;
  const gabungan = new Map(bisaDipakai.flatMap((p) => peta.get(p.packageId)!).map((i) => [i.id, i]));
  return [...gabungan.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
}
