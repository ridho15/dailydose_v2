import * as tabelOpsional from '../foundation/tabel-opsional';
import { PolicyService } from '../identity/policy.service';
import { namaPeriode, PembayaranHonorService, tanggalTransferSah } from './pembayaran-honor.service';

const NOW = new Date('2026-12-01T03:00:00Z');
const finance = { sessionId: 's', userId: 'fin-1', roles: [{ role: 'FINANCE', branchId: null }], capabilities: ['finance:export'], branchIds: [] } as never;
const admin = { sessionId: 's', userId: 'adm-1', roles: [{ role: 'ADMIN', branchId: 'gg' }], capabilities: ['expense:create'], branchIds: ['gg'] } as never;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function setup(o: { dibayar?: Array<Record<string, unknown>>; rincian?: Array<Record<string, unknown>>; rincianGagal?: boolean } = {}) {
  const rows: Array<Record<string, any>> = [...(o.dibayar ?? [])];
  const rincian: Array<Record<string, any>> = [...(o.rincian ?? [])];
  const db: any = {
    pembayaranHonorCabang: {
      findMany: jest.fn(async ({ where }: any) => rincian.filter((r) => where.pembayaranHonorId.in.includes(r.pembayaranHonorId))),
      createMany: jest.fn(async ({ data }: any) => {
        if (o.rincianGagal) throw new Error('koneksi putus');
        rincian.push(...data);
        return { count: data.length };
      }),
    },
    // Transaksi tiruan: semua tulisan dibatalkan bila salah satu gagal.
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const [r0, c0] = [rows.length, rincian.length];
      try {
        return await fn(db);
      } catch (e) {
        rows.splice(r0);
        rincian.splice(c0);
        throw e;
      }
    }),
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
        {
          instructorId: 'i1',
          nama: 'Viola Putri',
          totalRp: 1_200_000,
          rekening: { bankName: 'BCA', accountNumber: '1234567890' },
          perCabang: [{ branchId: 'gg', jumlahRp: 700_001 }, { branchId: 'mk', jumlahRp: 499_999 }],
        },
        { instructorId: 'i2', nama: 'Budi', totalRp: 800_000, rekening: null, perCabang: [{ branchId: 'mk', jumlahRp: 800_000 }] },
        { instructorId: 'i3', nama: 'Tanpa Kelas', totalRp: 0, rekening: null, perCabang: [] },
        // Hanya koreksi tanpa cabang: honornya tidak bisa dibebankan ke cabang mana pun.
        { instructorId: 'i4', nama: 'Tanpa Cabang', totalRp: 50_000, rekening: null, perCabang: [] },
      ],
    })),
  };
  const storage = { put: jest.fn(async () => undefined), delete: jest.fn(async () => undefined), read: jest.fn(async () => 'stream') };
  const notif = { writeForUser: jest.fn(async () => ({})) };
  const wa = { sendMessage: jest.fn(async () => ({ status: 'SENT' })) };
  const audit = { catat: jest.fn(async () => undefined) };
  const service = new PembayaranHonorService(db, new PolicyService(), transfer as never, audit as never, storage as never, notif as never, wa as never);
  return { service, db, transfer, storage, notif, wa, audit, rows, rincian };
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
    expect(s.baris.map((b) => [b.instructorId, b.status])).toEqual([['i1', 'BELUM'], ['i2', 'BELUM'], ['i4', 'BELUM']]);
    expect(s.totalHonorRp).toBe(2_050_000);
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
    expect(s.baris.filter((b) => b.instructorId !== 'i4').every((b) => b.status === 'DIBAYAR')).toBe(true);
    expect(s.tanpaRincian).toBe(0);
  });

  it('menyimpan rincian per cabang dalam satu transaksi; jumlah rincian = jumlahRp, tanggal transfer jadi dibayarPada', async () => {
    const { service, rows, rincian, db, wa } = setup();
    await service.catat(finance, { period: '2026-11', instructorIds: 'i1,i2', tanggalTransfer: '2026-11-30' }, { buffer: PNG }, NOW);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    const tgl = new Date('2026-11-30T05:00:00.000Z');
    for (const r of rows) {
      expect(r.dibayarPada).toEqual(tgl);
      const milik = rincian.filter((c) => c.pembayaranHonorId === r.id);
      expect(milik.reduce((s, c) => s + c.jumlahRp, 0)).toBe(r.jumlahRp);
      expect(milik.every((c) => c.dibayarPada.getTime() === tgl.getTime() && c.periode === '2026-11' && c.instructorId === r.instructorId)).toBe(true);
    }
    expect(rincian.map((c) => [c.instructorId, c.branchId, c.jumlahRp])).toEqual([
      ['i1', 'gg', 700_001],
      ['i1', 'mk', 499_999],
      ['i2', 'mk', 800_000],
    ]);
    // Pesan ke instruktur memakai tanggal transfer, bukan tanggal pencatatan.
    expect((wa.sendMessage.mock.calls[0] as any[])[0].text).toContain('pada 30 November 2026');
  });

  it('rincian gagal disimpan: tidak ada baris pembayaran yang tertinggal dan bukti dihapus', async () => {
    const { service, rows, rincian, storage, notif } = setup({ rincianGagal: true });
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i1' }, { buffer: PNG }, NOW)).rejects.toThrow('koneksi putus');
    expect(rows).toEqual([]);
    expect(rincian).toEqual([]);
    expect(storage.delete).toHaveBeenCalledTimes(1);
    expect(notif.writeForUser).not.toHaveBeenCalled();
  });

  it('tanggal transfer: masa depan, sebelum bulan honor, dan format salah ditolak 422', async () => {
    const { service, db } = setup();
    for (const [tanggalTransfer, issue] of [
      ['2026-12-02', 'FUTURE'],
      ['2026-10-31', 'BEFORE_PERIOD'],
      ['2026-11-31', 'INVALID'],
      ['30/11/2026', 'INVALID'],
    ])
      await expect(
        service.catat(finance, { period: '2026-11', instructorIds: 'i1', tanggalTransfer }, { buffer: PNG }, NOW),
      ).rejects.toMatchObject({ status: 422, response: 'VALIDATION_ERROR', details: [{ field: 'tanggalTransfer', issue }] });
    expect(db.$transaction).not.toHaveBeenCalled();
    // Bawaan hari ini menurut WIB: 1 Des 03.00 UTC = 1 Des WIB; 30 Nov 20.00 UTC juga sudah 1 Des WIB.
    expect(tanggalTransferSah(undefined, '2026-11', NOW).toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(tanggalTransferSah('', '2026-11', new Date('2026-11-30T20:00:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(tanggalTransferSah('2026-11-01', '2026-11', NOW).toISOString()).toBe('2026-11-01T05:00:00.000Z');
  });

  it('honor tanpa cabang ditolak NO_BRANCH; tabel rincian belum ada: 503 dan status belum siap', async () => {
    const { service, db } = setup();
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i4' }, { buffer: PNG }, NOW)).rejects.toMatchObject({
      response: 'PAYOUT_REJECTED',
      details: [{ field: 'i4', issue: 'NO_BRANCH' }],
    });
    spy.mockImplementation(async (_db: unknown, tabel: string) => tabel !== 'pembayaran_honor_cabang');
    await expect(service.catat(finance, { period: '2026-11', instructorIds: 'i1' }, { buffer: PNG }, NOW)).rejects.toMatchObject({
      response: 'PAYOUT_UNAVAILABLE',
      status: 503,
    });
    expect((await service.status(finance, { period: '2026-11' }, NOW)).siap).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('transfer lama tanpa rincian per cabang dihitung sebagai peringatan', async () => {
    const { service } = setup({
      dibayar: [
        { id: 'p1', periode: '2026-11', instructorId: 'i1', jumlahRp: 1_200_000, dibayarPada: NOW, batchId: 'b0' },
        { id: 'p2', periode: '2026-11', instructorId: 'i2', jumlahRp: 800_000, dibayarPada: NOW, batchId: 'b0' },
      ],
      rincian: [{ pembayaranHonorId: 'p2', branchId: 'mk', jumlahRp: 800_000 }],
    });
    expect((await service.status(finance, { period: '2026-11' }, NOW)).tanpaRincian).toBe(1);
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
