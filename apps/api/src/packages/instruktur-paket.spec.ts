import { Prisma } from '@prisma/client';
import { alasanPaketDitolak } from '../bookings/kelayakan-paket';
import {
  bacaInstrukturPaket,
  instrukturDitolak,
  instrukturPaket,
  pastikanInstrukturPaket,
  simpanInstrukturPaket,
} from './instruktur-paket';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RINA = id(1);
const SARI = id(2);
const PAKET = id(10);

function dbTiruan(rows: Array<{ packageId: string; instructorId: string }> = [], instrukturAktif = [RINA, SARI]) {
  const tabel = [...rows];
  return {
    tabel,
    user: { findMany: jest.fn(async ({ where }: any) => where.id.in.filter((x: string) => instrukturAktif.includes(x)).map((x: string) => ({ id: x }))) },
    paketInstruktur: {
      findMany: jest.fn(async ({ where }: any) => tabel.filter((r) => where.packageId.in.includes(r.packageId))),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let i = tabel.length - 1; i >= 0; i--) if (tabel[i]!.packageId === where.packageId) tabel.splice(i, 1);
      }),
      createMany: jest.fn(async ({ data }: any) => void tabel.push(...data)),
    },
  };
}

describe('paket khusus instruktur', () => {
  it('paket tanpa daftar instruktur berlaku untuk semua instruktur, termasuk kelas tanpa instruktur', () => {
    expect(instrukturDitolak(undefined, RINA)).toBeNull();
    expect(instrukturDitolak([], null)).toBeNull();
  });

  it('paket khusus hanya lolos di kelas instruktur yang terdaftar', () => {
    expect(instrukturDitolak([RINA], RINA)).toBeNull();
    expect(instrukturDitolak([RINA], SARI)).toBe('PACKAGE_INSTRUCTOR_MISMATCH');
    expect(instrukturDitolak([RINA], null)).toBe('PACKAGE_INSTRUCTOR_MISMATCH');
  });

  it('aturan bersama booking memakai daftar instruktur paket setelah aturan lain', () => {
    const cp = { status: 'ACTIVE', validUntil: new Date('2026-12-31T00:00:00Z'), package: { classTypeId: null, branchId: 'mk' } };
    const slot = { startAt: new Date('2026-12-10T03:00:00Z'), branchId: 'mk', classTypeId: 'reformer', instructorId: SARI };
    expect(alasanPaketDitolak(cp, slot, [RINA])).toBe('PACKAGE_INSTRUCTOR_MISMATCH');
    expect(alasanPaketDitolak(cp, { ...slot, instructorId: RINA }, [RINA, SARI])).toBeNull();
    expect(alasanPaketDitolak(cp, slot)).toBeNull();
    // Cabang salah tetap dilaporkan sebagai cabang, bukan instruktur.
    expect(alasanPaketDitolak(cp, { ...slot, branchId: 'sby' }, [RINA])).toBe('PACKAGE_BRANCH_MISMATCH');
  });

  it('membaca isian form: tidak dikirim = tidak diubah, null = semua instruktur, id ganda dibuang', () => {
    expect(bacaInstrukturPaket({})).toBeUndefined();
    expect(bacaInstrukturPaket({ allowedInstructorIds: null })).toEqual([]);
    expect(bacaInstrukturPaket({ allowedInstructorIds: [RINA, RINA, SARI] })).toEqual([RINA, SARI]);
    expect(() => bacaInstrukturPaket({ allowedInstructorIds: ['bukan-uuid'] })).toThrow();
    expect(() => bacaInstrukturPaket({ allowedInstructorIds: RINA })).toThrow();
  });

  it('menyimpan mengganti seluruh daftar, dan mengosongkan menghapus pembatasan', async () => {
    const db = dbTiruan([{ packageId: PAKET, instructorId: SARI }]);
    await simpanInstrukturPaket(db, PAKET, [RINA], 'admin');
    expect((await instrukturPaket(db, [PAKET])).get(PAKET)).toEqual([RINA]);
    await simpanInstrukturPaket(db, PAKET, [], 'admin');
    expect((await instrukturPaket(db, [PAKET])).has(PAKET)).toBe(false);
  });

  it('menolak akun yang bukan instruktur aktif dan tidak mengubah daftar lama', async () => {
    const db = dbTiruan([{ packageId: PAKET, instructorId: SARI }], [SARI]);
    await expect(simpanInstrukturPaket(db, PAKET, [RINA], 'admin')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(db.tabel).toEqual([{ packageId: PAKET, instructorId: SARI }]);
  });

  it('tabel belum dibuat: membaca dianggap tanpa pembatasan, membatasi ditolak dengan kode jelas', async () => {
    const hilang = new Prisma.PrismaClientKnownRequestError('tabel tidak ada', { code: 'P2021', clientVersion: 'x' });
    const db = { paketInstruktur: { findMany: jest.fn().mockRejectedValue(hilang) } };
    expect((await instrukturPaket(db, [PAKET])).size).toBe(0);
    await expect(pastikanInstrukturPaket(db, PAKET, SARI)).resolves.toBeUndefined();
    await expect(simpanInstrukturPaket({}, PAKET, [RINA], 'admin')).rejects.toMatchObject({ code: 'PACKAGE_INSTRUCTOR_UNAVAILABLE' });
    await expect(simpanInstrukturPaket({}, PAKET, [], 'admin')).resolves.toEqual([]);
  });

  it('pastikanInstrukturPaket melempar 409 untuk kelas instruktur lain', async () => {
    const db = dbTiruan([{ packageId: PAKET, instructorId: RINA }]);
    await expect(pastikanInstrukturPaket(db, PAKET, SARI)).rejects.toMatchObject({ code: 'PACKAGE_INSTRUCTOR_MISMATCH' });
    await expect(pastikanInstrukturPaket(db, PAKET, RINA)).resolves.toBeUndefined();
  });
});
