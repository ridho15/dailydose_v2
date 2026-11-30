import * as tabelOpsional from '../foundation/tabel-opsional';
import { PolicyService } from '../identity/policy.service';
import { namaPeriode, PembayaranHonorService } from './pembayaran-honor.service';

const NOW = new Date('2026-12-01T03:00:00Z');
const finance = { sessionId: 's', userId: 'fin-1', roles: [{ role: 'FINANCE', branchId: null }], capabilities: ['finance:export'], branchIds: [] } as never;
const admin = { sessionId: 's', userId: 'adm-1', roles: [{ role: 'ADMIN', branchId: 'gg' }], capabilities: ['expense:create'], branchIds: ['gg'] } as never;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function setup(o: { dibayar?: Array<Record<string, unknown>> } = {}) {
  const rows: Array<Record<string, any>> = [...(o.dibayar ?? [])];
  const db: any = {
    pembayaranHonor: {
      findMany: jest.fn(async ({ where }: any) => rows.filter((r) => r.periode === where.periode)),
      createMany: jest.fn(async ({ data }: any) => {
        rows.push(...data);
        return { count: data.length };
      }),
      findUnique: jest.fn(async ({ where }: any) =>
        where.id
          ? rows.find((r) => r.id === where.id) ?? null
          : rows.find((r) => r.instructorId === where.instructorId_periode.instructorId && r.periode === where.instructorId_periode.periode) ?? null,
      ),
    },
    user: {
      findUnique: jest.fn(async ({ where }: any) => ({
        displayName: where.id === 'i1' ? 'Viola Putri' : 'Budi',
        phone: '0812000000' + (where.id === 'i1' ? '1' : '2'),
        instructorAssignments: [{ branchId: 'gg' }],
      })),
    },
  };
  const transfer = {
    ringkasan: jest.fn(async () => ({
      baris: [
        { instructorId: 'i1', nama: 'Viola Putri', totalRp: 1_200_000, rekening: { bankName: 'BCA', accountNumber: '1234567890' } },
        { instructorId: 'i2', nama: 'Budi', totalRp: 800_000, rekening: null },
        { instructorId: 'i3', nama: 'Tanpa Kelas', totalRp: 0, rekening: null },
      ],
    })),
  };
  const storage = { put: jest.fn(async () => undefined), delete: jest.fn(async () => undefined), read: jest.fn(async () => 'stream') };
  const notif = { writeForUser: jest.fn(async () => ({})) };
  const wa = { sendMessage: jest.fn(async () => ({ status: 'SENT' })) };
  const audit = { catat: jest.fn(async () => undefined) };
  const service = new PembayaranHonorService(db, new PolicyService(), transfer as never, audit as never, storage as never, notif as never, wa as never);
  return { service, db, transfer, storage, notif, wa, audit, rows };
}

describe('PembayaranHonorService', () => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(tabelOpsional, 'tabelOpsionalAda').mockResolvedValue(true);
  });
  afterEach(() => spy.mockRestore());

  it('status satu bulan: hitungan sebulan penuh, instruktur tanpa honor tidak tampil', async () => {
    const { service, transfer } = setup();
    const s = await service.status(finance, { period: '2026-11' }, NOW);
    expect(transfer.ringkasan).toHaveBeenCalledWith(finance, { from: '2026-11-01', until: '2026-11-30' }, NOW);
    expect(s.baris.map((b) => [b.instructorId, b.status])).toEqual([['i1', 'BELUM'], ['i2', 'BELUM']]);
    expect(s.totalHonorRp).toBe(2_000_000);
    expect(s.baris[0]!.rekening).toEqual({ bankName: 'BCA', akhiran: '7890' });
  });

  it('mencatat transfer dengan satu bukti, nominal dari sistem, lalu memberi tahu tiap instruktur', async () => {
    const { service, rows, storage, notif, wa } = setup();
    const hasil = await service.catat(finance, { period: '2026-11', instructorIds: 'i1,i2' }, { buffer: PNG }, NOW);
    expect(hasil).toMatchObject({ periode: '2026-11', dibayar: 2, totalRp: 2_000_000 });
    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(rows.map((r) => [r.instructorId, r.jumlahRp, r.batchId === hasil.batchId])).toEqual([
      ['i1', 1_200_000, true],
      ['i2', 800_000, true],
    ]);
    expect(notif.writeForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'i1', eventKey: 'honor.dibayar:2026-11', title: 'Honor sudah ditransfer' }),
    );
    const pesan = (wa.sendMessage.mock.calls[0] as any[])[0];
    expect(pesan.text).toContain('Halo Viola');
    expect(pesan.text).toContain('Honor mengajar bulan November 2026 sebesar Rp1.200.000 sudah ditransfer ke rekening BCA ****7890');
    expect(pesan).toMatchObject({ recipientType: 'INSTRUCTOR', reminderType: 'HONOR_DIBAYAR:2026-11', branchId: 'gg' });

    const s = await service.status(finance, { period: '2026-11' }, NOW);
    expect(s.baris.every((b) => b.status === 'DIBAYAR')).toBe(true);
  });

  it('menolak: tanpa bukti, sudah dibayar, honor Rp0, periode masa depan, dan bukan Finance/Super Owner', async () => {
    const { service, db } = setup({ dibayar: [{ id: 'p1', periode: '2026-11', instructorId: 'i1', jumlahRp: 1_200_000, dibayarPada: NOW, batchId: 'b0' }] });
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i2' }, undefined, NOW)).rejects.toMatchObject({ response: 'RECEIPT_REQUIRED' });
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i1,i2' }, { buffer: PNG }, NOW)).rejects.toMatchObject({
      response: 'PAYOUT_REJECTED',
    });
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i3' }, { buffer: PNG }, NOW)).rejects.toMatchObject({
      response: 'PAYOUT_REJECTED',
    });
    await expect(service.catat(finance, { period: '2027-01', instructorIds: 'i2' }, { buffer: PNG }, NOW)).rejects.toMatchObject({
      response: 'VALIDATION_ERROR',
    });
    await expect(service.status(admin, { period: '2026-11' }, NOW)).rejects.toMatchObject({ response: 'FORBIDDEN' });
    expect(db.pembayaranHonor.createMany).not.toHaveBeenCalled();
  });

  it('honor berubah setelah dibayar (koreksi jam): selisih ditandai', async () => {
    const { service } = setup({ dibayar: [{ id: 'p1', periode: '2026-11', instructorId: 'i1', jumlahRp: 1_000_000, dibayarPada: NOW, batchId: 'b0' }] });
    const s = await service.status(finance, { period: '2026-11' }, NOW);
    expect(s.baris[0]).toMatchObject({ status: 'DIBAYAR', selisihRp: 200_000 });
  });

  it('instruktur melihat status bayarnya sendiri; tanpa tabel: null', async () => {
    const { service } = setup({ dibayar: [{ id: 'p1', periode: '2026-11', instructorId: 'i1', jumlahRp: 1_200_000, dibayarPada: NOW, batchId: 'b0' }] });
    expect(await service.milikSaya('i1', '2026-11')).toEqual({ jumlahRp: 1_200_000, dibayarPada: NOW.toISOString() });
    expect(await service.milikSaya('i2', '2026-11')).toBeNull();
    spy.mockResolvedValue(false);
    expect(await service.milikSaya('i1', '2026-11')).toBeNull();
    expect(namaPeriode('2026-01')).toBe('Januari 2026');
  });
});
