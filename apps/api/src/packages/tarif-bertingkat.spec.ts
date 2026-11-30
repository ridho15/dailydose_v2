import { Prisma } from '@prisma/client';
import * as tabelOpsional from '../foundation/tabel-opsional';
import { calculateSlotFee, sortFeesNewestFirst, summarizeInstructorFees, type InstructorFeeRow } from './instructor-fee-calculator';
import { lengkapiTarifBertingkat, pesertaHadirPerKelas, siapkanHonorBertingkat } from './tarif-bertingkat';

const coach = { id: 'coach-1', displayName: 'Viola' };
const tarif = (over: Partial<InstructorFeeRow> = {}): InstructorFeeRow => ({
  id: 'fee-1',
  instructorId: coach.id,
  branchId: 'gg',
  classTypeId: 'group',
  effectiveDate: new Date('2026-01-01T00:00:00Z'),
  feePerJamRp: 150_000,
  ...over,
});
const kelas = (jumlahPeserta?: number) => ({
  startAt: new Date('2026-11-30T02:00:00Z'),
  endAt: new Date('2026-11-30T03:00:00Z'),
  branchId: 'gg',
  classTypeId: 'group',
  instructorId: coach.id,
  jumlahPeserta,
});

describe('calculateSlotFee: honor bertingkat', () => {
  const bertingkat = sortFeesNewestFirst([tarif({ batasPeserta: 3, feePerJamAtasRp: 200_000 })]);

  it('peserta sampai batas (termasuk tepat 3) memakai tarif dasar, di atas batas memakai tarif atas', () => {
    expect(calculateSlotFee(bertingkat, kelas(1))).toMatchObject({ feePerJamRp: 150_000, tingkat: 'DASAR' });
    expect(calculateSlotFee(bertingkat, kelas(3))).toMatchObject({ feePerJamRp: 150_000, tingkat: 'DASAR' });
    expect(calculateSlotFee(bertingkat, kelas(4))).toMatchObject({ feePerJamRp: 200_000, feeRp: 200_000, tingkat: 'ATAS' });
  });

  it('tarif tanpa aturan bertingkat tetap rata berapa pun pesertanya', () => {
    const rata = sortFeesNewestFirst([tarif()]);
    expect(calculateSlotFee(rata, kelas(10))).toMatchObject({ feePerJamRp: 150_000, tingkat: null });
  });

  it('aturan mengikuti versi tarif yang berlaku pada tanggal kelas', () => {
    const fees = sortFeesNewestFirst([
      tarif({ id: 'lama', effectiveDate: new Date('2026-01-01T00:00:00Z') }),
      tarif({ id: 'baru', effectiveDate: new Date('2026-12-01T00:00:00Z'), batasPeserta: 3, feePerJamAtasRp: 200_000 }),
    ]);
    // Kelas 30 Nov masih memakai versi lama yang rata.
    expect(calculateSlotFee(fees, kelas(5)).feePerJamRp).toBe(150_000);
  });

  it('ringkasan honor per instruktur memakai jumlah peserta tiap kelas', () => {
    const slot = (id: string, n: number) => ({
      ...kelas(n),
      id,
      instructor: coach,
      classType: { name: 'Group' },
      instructorAttendance: { instructorId: coach.id },
    });
    const [r] = summarizeInstructorFees([slot('a', 2), slot('b', 5)], [tarif({ batasPeserta: 3, feePerJamAtasRp: 200_000 })]);
    expect(r!.totalFeeRp).toBe(150_000 + 200_000);
  });
});

describe('pesertaHadirPerKelas', () => {
  const db = (bookings: unknown[], teman: string[]) => ({
    pemesananKelas: { findMany: jest.fn(async () => bookings) },
    bookingTeman: { findMany: jest.fn(async () => teman.map((bookingId) => ({ bookingId }))) },
  });

  it('menghitung yang hadir; kursi teman dihitung bila member pemiliknya hadir di kelas itu', async () => {
    const hasil = await pesertaHadirPerKelas(
      db(
        [
          { id: 'b1', classSlotId: 's1', userId: 'u1', status: 'ATTENDED', attendance: { id: 'h1' } },
          { id: 'b1t', classSlotId: 's1', userId: 'u1', status: 'NO_SHOW', attendance: null }, // teman u1
          { id: 'b2', classSlotId: 's1', userId: 'u2', status: 'NO_SHOW', attendance: null },
          { id: 'b3', classSlotId: 's1', userId: 'u3', status: 'BOOKED', attendance: { id: 'h3' } },
          { id: 'b4t', classSlotId: 's1', userId: 'u4', status: 'NO_SHOW', attendance: null }, // teman u4 (u4 tidak hadir)
          { id: 'b4', classSlotId: 's1', userId: 'u4', status: 'NO_SHOW', attendance: null },
        ],
        ['b1t', 'b4t'],
      ),
      ['s1'],
    );
    // u1 + teman u1 + u3 (tercatat hadir walau status belum diperbarui)
    expect(hasil.get('s1')).toBe(3);
  });

  it('tanpa tabel booking_teman: kursi teman tidak dihitung tambahan, yang hadir tetap dihitung', async () => {
    const d: any = db([{ id: 'b1', classSlotId: 's1', userId: 'u1', status: 'ATTENDED', attendance: null }], []);
    d.bookingTeman.findMany = jest.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError('The table `booking_teman` does not exist', { code: 'P2021', clientVersion: 'test' });
    });
    expect((await pesertaHadirPerKelas(d, ['s1'])).get('s1')).toBe(1);
  });
});

describe('lengkapiTarifBertingkat / siapkanHonorBertingkat', () => {
  it('menempelkan aturan ke versi tarifnya dan jumlah peserta ke kelasnya', async () => {
    const db = {
      tarifHonorBertingkat: { findMany: jest.fn(async () => [{ feeId: 'fee-1', batasPeserta: 3, feePerJamAtasRp: 200_000 }]) },
      pemesananKelas: {
        findMany: jest.fn(async () => [
          { id: 'b1', classSlotId: 's1', userId: 'u1', status: 'ATTENDED', attendance: null },
          { id: 'b2', classSlotId: 's1', userId: 'u2', status: 'ATTENDED', attendance: null },
        ]),
      },
      bookingTeman: { findMany: jest.fn(async () => []) },
    };
    const hasil = await siapkanHonorBertingkat(db, [tarif(), tarif({ id: 'fee-2' })], [{ id: 's1' }, { id: 's2' }]);
    expect(hasil.fees[0]).toMatchObject({ id: 'fee-1', batasPeserta: 3, feePerJamAtasRp: 200_000 });
    expect(hasil.fees[1]).not.toHaveProperty('batasPeserta');
    expect(hasil.slots).toEqual([{ id: 's1', jumlahPeserta: 2 }, { id: 's2', jumlahPeserta: 0 }]);
  });

  it('tanpa tabel tarif_honor_bertingkat semua tarif tetap rata', async () => {
    const spy = jest.spyOn(tabelOpsional, 'bacaOpsional').mockResolvedValueOnce([]);
    const fees = await lengkapiTarifBertingkat({ tarifHonorBertingkat: { findMany: jest.fn() } }, [tarif()]);
    expect(fees[0]).not.toHaveProperty('batasPeserta');
    spy.mockRestore();
  });
});
