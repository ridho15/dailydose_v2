import { PolicyService } from '../identity/policy.service';
import { ClassSlotService } from './slot-kelas.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UNTAR = id(4);
const GG = id(1);
const SLOT = id(10);
const KEY = 'kunci-idempoten-123456';

const admin = { sessionId: 's1', userId: id(101), roles: [{ role: 'ADMIN', branchId: UNTAR }], capabilities: ['class-slot:read', 'class-slot:manage'], branchIds: [UNTAR] } as never;
const manager = (branchId = UNTAR) =>
  ({ sessionId: 's2', userId: id(102), roles: [{ role: 'MANAGER', branchId }], capabilities: ['class-slot:read', 'class-slot:manage', 'booking:late-cancel:decide'], branchIds: [branchId] }) as never;
const owner = { sessionId: 's3', userId: id(103), roles: [{ role: 'OWNER', branchId: UNTAR }], capabilities: ['branch:own', 'booking:late-cancel:decide'], branchIds: [UNTAR] } as never;

function booking(n: number) {
  return { id: id(500 + n), userId: id(600 + n), customerPackageId: null, user: { id: id(600 + n), displayName: `Member ${n}`, phone: null } };
}

function setup(peserta: number, opts: { status?: string; kapasitas?: number } = {}) {
  const slot: Record<string, any> = {
    id: SLOT,
    branchId: UNTAR,
    classTypeId: id(60),
    instructorId: id(50),
    startAt: new Date('2026-12-28T02:00:00Z'),
    endAt: new Date('2026-12-28T03:00:00Z'),
    capacity: opts.kapasitas ?? 6,
    bookedCount: peserta,
    status: opts.status ?? 'PUBLISHED',
    version: 3,
    branch: { name: 'Untar', timezone: 'Asia/Jakarta' },
    classType: { name: 'Reformer' },
    instructor: { displayName: 'Coach', phone: null },
    bookings: Array.from({ length: peserta }, (_, i) => booking(i + 1)),
  };
  const pengajuan: Array<Record<string, any>> = [];
  const notifikasi: Array<Record<string, any>> = [];
  const tx: any = {
    slotKelas: {
      findUnique: jest.fn(async () => slot),
      updateMany: jest.fn(async ({ data }: any) => {
        Object.assign(slot, { status: data.status, version: slot.version + 1 });
        return { count: 1 };
      }),
      findUniqueOrThrow: jest.fn(async () => slot),
    },
    pemesananKelas: { update: jest.fn(async () => ({})) },
    paketPelanggan: { findUnique: jest.fn(async () => null) },
    sessionLedger: { create: jest.fn(async () => ({})) },
    pengajuanBatalKelas: {
      findFirst: jest.fn(async ({ where }: any) => pengajuan.find((p) => p.slotId === where.slotId && p.status === where.status) ?? null),
      findUnique: jest.fn(async ({ where }: any) => pengajuan.find((p) => p.id === where.id) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const row = { ...data, status: 'MENUNGGU', createdAt: new Date() };
        pengajuan.push(row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const cocok = pengajuan.filter((p) => p.id === where.id && p.status === where.status);
        cocok.forEach((p) => Object.assign(p, data));
        return { count: cocok.length };
      }),
    },
    user: { findMany: jest.fn(async () => [{ id: id(102) }, { id: id(103) }]) },
  };
  const db: any = { ...tx, $transaction: jest.fn(async (cb: any) => cb(tx)) };
  const idempotency = { execute: jest.fn(async (_o: unknown, action: any) => ({ ...(await action(tx)), replay: false })) };
  const writer = { writeForUser: jest.fn(async (_tx: unknown, input: any) => void notifikasi.push(input)) };
  const service = new ClassSlotService(db, new PolicyService(), idempotency as never, {} as never, undefined, undefined, writer as never);
  return { service, slot, pengajuan, notifikasi, tx };
}

const batal = (service: ClassSlotService, siapa: never) =>
  service.cancel(siapa, SLOT, { reasonCode: 'INSTRUCTOR_UNAVAILABLE', expectedVersion: 3 }, KEY, 'c');

describe('pembatalan kelas: persetujuan bila peserta 2 orang atau lebih', () => {
  it.each([0, 1])('Admin, %i peserta: kelas langsung batal (disetujui otomatis)', async (n) => {
    const { service, slot, pengajuan } = setup(n);
    const hasil = await batal(service, admin);
    expect(hasil.status).toBe(200);
    expect(slot.status).toBe('CANCELLED');
    expect(pengajuan).toHaveLength(0);
  });

  it.each([
    [2, 6],
    [6, 6],
  ])('Admin, %i dari %i peserta: menjadi pengajuan 202, kelas tetap berjalan, penyetuju dikabari', async (n, kapasitas) => {
    const { service, slot, pengajuan, notifikasi, tx } = setup(n, { kapasitas });
    const hasil = await batal(service, admin);
    expect(hasil.status).toBe(202);
    expect(hasil.body.pengajuanBatal).toMatchObject({ status: 'MENUNGGU', bookedCount: n, capacity: kapasitas });
    expect(slot.status).toBe('PUBLISHED');
    expect(tx.pemesananKelas.update).not.toHaveBeenCalled();
    expect(pengajuan).toEqual([expect.objectContaining({ slotId: SLOT, branchId: UNTAR, requestedById: id(101), reasonCode: 'INSTRUCTOR_UNAVAILABLE', bookedCount: n })]);
    expect(notifikasi.map((x) => x.userId).sort()).toEqual([id(102), id(103)]);
    expect(notifikasi[0]).toMatchObject({ category: 'APPROVAL', href: '/workspace?tindakan=batal-kelas' });

    // Mengajukan lagi untuk kelas yang sama: ditolak, bukan pengajuan ganda.
    await expect(batal(service, admin)).rejects.toMatchObject({ code: 'CLASS_CANCEL_ALREADY_REQUESTED' });
  });

  it('Manager cabang membatalkan kelas penuh langsung, tanpa pengajuan', async () => {
    const { service, slot, pengajuan } = setup(6);
    const hasil = await batal(service, manager());
    expect(hasil.status).toBe(200);
    expect(slot.status).toBe('CANCELLED');
    expect(pengajuan).toHaveLength(0);
  });

  it('Manager menyetujui: kelas batal, booking dilepas, pengaju dikabari; persetujuan kedua ditolak', async () => {
    const { service, slot, pengajuan, notifikasi, tx } = setup(3);
    await batal(service, admin);
    notifikasi.length = 0;
    const hasil = await service.putuskanPengajuanBatal(manager(), pengajuan[0]!.id, 'approve', {}, 'c');
    expect(hasil.status).toBe('DISETUJUI');
    expect(slot.status).toBe('CANCELLED');
    expect(tx.pemesananKelas.update).toHaveBeenCalledTimes(3);
    expect(pengajuan[0]).toMatchObject({ status: 'DISETUJUI', decidedById: id(102) });
    expect(notifikasi).toEqual([expect.objectContaining({ userId: id(101), eventKey: `class_cancel.decided:${pengajuan[0]!.id}` })]);
    await expect(service.putuskanPengajuanBatal(manager(), pengajuan[0]!.id, 'approve', {}, 'c')).rejects.toMatchObject({ code: 'REQUEST_ALREADY_DECIDED' });
  });

  it('Owner menolak: kelas tetap berjalan', async () => {
    const { service, slot, pengajuan, tx } = setup(4);
    await batal(service, admin);
    const hasil = await service.putuskanPengajuanBatal(owner, pengajuan[0]!.id, 'reject', { note: 'Cari instruktur pengganti' }, 'c');
    expect(hasil.status).toBe('DITOLAK');
    expect(slot.status).toBe('PUBLISHED');
    expect(tx.pemesananKelas.update).not.toHaveBeenCalled();
    expect(pengajuan[0]).toMatchObject({ status: 'DITOLAK', decisionNote: 'Cari instruktur pengganti' });
  });

  it('Admin dan Manager cabang lain tidak bisa memutus', async () => {
    const { service, pengajuan, slot } = setup(2);
    await batal(service, admin);
    await expect(service.putuskanPengajuanBatal(admin, pengajuan[0]!.id, 'approve', {}, 'c')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.putuskanPengajuanBatal(manager(GG), pengajuan[0]!.id, 'approve', {}, 'c')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(slot.status).toBe('PUBLISHED');
    expect(pengajuan[0]!.status).toBe('MENUNGGU');
  });

  it('kelas sudah selesai saat disetujui: 409, tidak dibatalkan', async () => {
    const { service, pengajuan, slot } = setup(2);
    await batal(service, admin);
    slot.status = 'COMPLETED';
    await expect(service.putuskanPengajuanBatal(manager(), pengajuan[0]!.id, 'approve', {}, 'c')).rejects.toMatchObject({ code: 'CLASS_SLOT_NOT_CANCELLABLE' });
    expect(slot.status).toBe('COMPLETED');
  });
});
