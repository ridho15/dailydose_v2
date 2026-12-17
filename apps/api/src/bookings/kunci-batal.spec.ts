import { PolicyService } from '../identity/policy.service';
import { KunciBatalService } from './kunci-batal.service';
import { PembatalanTerlambatMemberService } from './pembatalan-terlambat-member.service';
import { PembatalanTerlambatService } from './pembatalan-terlambat.service';

const JAM = 3_600_000;
const UNTAR = 'a1000000-0000-4000-8000-000000000004';
const GG = 'a1000000-0000-4000-8000-000000000001';
const BOOKING = '00000000-0000-4000-8000-000000000010';
const MEMBER = '00000000-0000-4000-8000-000000000020';
const BUKTI = { buffer: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex') };
const config = { value: { bookingCancellation: { enabled: true, cutoffHours: 12 } } } as never;

const member = {
  sessionId: 's',
  userId: MEMBER,
  roles: [{ role: 'CUSTOMER', branchId: null }],
  capabilities: ['booking:self:cancel'],
  branchIds: [],
} as never;
const admin = {
  sessionId: 's',
  userId: 'admin-1',
  roles: [{ role: 'ADMIN', branchId: UNTAR }],
  capabilities: ['booking:cancel:assisted'],
  branchIds: [UNTAR],
} as never;
const owner = (branchId: string) =>
  ({
    sessionId: 's',
    userId: 'owner-1',
    roles: [{ role: 'OWNER', branchId }],
    capabilities: ['branch:own'],
    branchIds: [branchId],
  }) as never;

/** Satu booking di cabang `cabang`, kelas 5 jam lagi; `dikunci` = baris kunci_batal_cabang aktif. */
function siapkan(cabang: string, dikunci: boolean) {
  const booking = {
    id: BOOKING,
    userId: MEMBER,
    status: 'BOOKED',
    bookingNumber: 'BK-1',
    classSlotId: 'slot-1',
    customerPackageId: 'cp-1',
    attendance: null,
    classSlot: { branchId: cabang, startAt: new Date(Date.now() + 5 * JAM) },
  };
  const tx = {
    pemesananKelas: { findFirst: jest.fn(async () => booking), findUnique: jest.fn(async () => booking) },
    sessionLedger: { findFirst: jest.fn(async () => null) },
    sessionAdjustRequest: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: 'req-1', version: 1, createdAt: new Date(), requestedBy: null, ...data })),
    },
    kunciBatalCabang: {
      findUnique: jest.fn(async ({ where }: any) => (where.branchId === UNTAR && dikunci ? { aktif: true } : null)),
    },
    user: { findMany: jest.fn(async () => []) },
  };
  const db = { ...tx, $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { tx, db };
}

describe('Kunci pembatalan kurang dari 12 jam per cabang', () => {
  it('member di cabang terkunci: tidak bisa mengajukan, status memberi tahu dikunci', async () => {
    const { tx, db } = siapkan(UNTAR, true);
    const service = new PembatalanTerlambatMemberService(db as never, new PolicyService(), config, { catat: jest.fn() } as never);
    await expect(service.ajukan(member, BOOKING, { kodeAlasan: 'SAKIT' })).rejects.toMatchObject({
      code: 'LATE_CANCELLATION_LOCKED',
    });
    expect(tx.sessionAdjustRequest.create).not.toHaveBeenCalled();
    expect(await service.status(member, BOOKING)).toMatchObject({ bisaMengajukan: false, dikunci: true });
  });

  it('cabang lain tidak ikut terkunci: member tetap bisa mengajukan', async () => {
    const { tx, db } = siapkan(GG, true);
    const service = new PembatalanTerlambatMemberService(db as never, new PolicyService(), config, { catat: jest.fn() } as never);
    expect(await service.status(member, BOOKING)).toMatchObject({ bisaMengajukan: true, dikunci: false });
    await service.ajukan(member, BOOKING, { kodeAlasan: 'SAKIT' });
    expect(tx.sessionAdjustRequest.create).toHaveBeenCalledTimes(1);
  });

  it('admin cabang terkunci juga tidak bisa mengajukan atas nama member', async () => {
    const { tx, db } = siapkan(UNTAR, true);
    const storage = { put: jest.fn(async () => ({})), delete: jest.fn(async () => undefined), exists: jest.fn(async () => false) };
    const service = new PembatalanTerlambatService(db as never, new PolicyService(), undefined, storage as never);
    await expect(
      service.ajukan(admin, BOOKING, { reason: 'Member sakit, ada surat dokter' }, BUKTI),
    ).rejects.toMatchObject({ code: 'LATE_CANCELLATION_LOCKED' });
    expect(tx.sessionAdjustRequest.create).not.toHaveBeenCalled();
  });

  it('tabel kunci belum dibuat: perilaku lama berjalan (pengajuan tetap bisa)', async () => {
    const { tx, db } = siapkan(UNTAR, true);
    const { Prisma } = jest.requireActual('@prisma/client');
    tx.kunciBatalCabang.findUnique.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('tabel tidak ada', { code: 'P2021', clientVersion: 'x' }),
    );
    const service = new PembatalanTerlambatMemberService(db as never, new PolicyService(), config, { catat: jest.fn() } as never);
    await service.ajukan(member, BOOKING, { kodeAlasan: 'SAKIT' });
    expect(tx.sessionAdjustRequest.create).toHaveBeenCalledTimes(1);
  });

  describe('sakelar', () => {
    const dbSakelar = () => ({
      cabang: { findUnique: jest.fn(async () => ({ id: UNTAR })) },
      kunciBatalCabang: {
        findUnique: jest.fn(async () => null),
        upsert: jest.fn(async () => ({})),
      },
    });

    it('Owner cabang itu bisa mengunci; admin dan Owner cabang lain ditolak', async () => {
      const db = dbSakelar();
      const service = new KunciBatalService(db as never, new PolicyService());
      expect(await service.ubah(owner(UNTAR), UNTAR, { aktif: true })).toEqual({ branchId: UNTAR, aktif: true, tersedia: true });
      expect(db.kunciBatalCabang.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { branchId: UNTAR }, update: { aktif: true, updatedById: 'owner-1' } }),
      );
      await expect(service.ubah(admin, UNTAR, { aktif: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.ubah(owner(GG), UNTAR, { aktif: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(db.kunciBatalCabang.upsert).toHaveBeenCalledTimes(1);
    });

    it('member tidak bisa membaca atau mengubah sakelar; nilai aktif wajib boolean', async () => {
      const service = new KunciBatalService(dbSakelar() as never, new PolicyService());
      await expect(service.status(member, UNTAR)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.ubah(owner(UNTAR), UNTAR, { aktif: 'ya' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });
});
