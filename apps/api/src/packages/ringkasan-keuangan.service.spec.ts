import * as tabelOpsional from '../foundation/tabel-opsional';
import { PolicyService } from '../identity/policy.service';
import { RingkasanKeuanganService } from './ringkasan-keuangan.service';

const NOW = new Date('2026-10-28T03:00:00Z');
const superOwner = {
  sessionId: 's',
  userId: 'u-so',
  roles: [{ role: 'SUPER_OWNER', branchId: null }],
  capabilities: ['finance:read', 'branch:all'],
  branchIds: [],
} as never;
const admin = {
  sessionId: 's',
  userId: 'u-admin',
  roles: [{ role: 'ADMIN', branchId: 'gg' }],
  capabilities: ['expense:create'],
  branchIds: ['gg'],
} as never;

const slot = (branchId: string) => ({
  branchId,
  classTypeId: 'ct',
  startAt: new Date('2026-10-20T02:00:00Z'),
  endAt: new Date('2026-10-20T03:00:00Z'),
  instructor: { id: 'i-a', displayName: 'Asrida' },
  classType: { name: 'Group' },
  instructorAttendance: { id: 'att', instructorId: 'i-a' },
  instructorFeeRp: null,
  isManualFee: false,
});

function setup() {
  const db = {
    pembayarPengeluaran: { findMany: jest.fn(async () => []) },
    cabang: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'gg', name: 'Green Garden', monthlyTargetRp: 100_000_000 },
        { id: 'mk', name: 'Muara Karang', monthlyTargetRp: null },
      ]),
    },
    pembelian: {
      aggregate: jest.fn(async () => ({
        _sum: { totalAmountRp: 1_850_000 },
        _count: { _all: 1 },
      })),
      findMany: jest.fn(async (args: { select?: { invoiceNumber?: boolean } }) =>
        args.select?.invoiceNumber
          ? [
              {
                id: 'p1',
                branchId: 'gg',
                invoiceNumber: 'INV-1',
                totalAmountRp: 1_850_000,
                paymentMethod: 'BANK_TRANSFER',
                paidAt: new Date('2026-10-21T02:00:00Z'),
                user: { displayName: 'Lia' },
                package: { name: 'Group 10 sesi' },
                verifiedBy: { displayName: 'Rina' },
              },
            ]
          : [
              { branchId: 'gg', totalAmountRp: 1_850_000 },
              { branchId: 'gg', totalAmountRp: 1_000_000, paymentMethod: 'CASH' },
              { branchId: 'mk', totalAmountRp: 500_000 },
            ],
      ),
    },
    // Sesi terpakai bulan ini: GG 10 Group + 5 Private, MK 4 Group.
    pemesananKelas: {
      findMany: jest.fn(async () => [
        ...Array.from({ length: 10 }, () => ({
          classSlot: {
            branchId: 'gg',
            classTypeId: 'grp',
            startAt: new Date('2026-10-21T02:00:00Z'),
          },
        })),
        ...Array.from({ length: 5 }, () => ({
          classSlot: {
            branchId: 'gg',
            classTypeId: 'pvt',
            startAt: new Date('2026-10-22T02:00:00Z'),
          },
        })),
        ...Array.from({ length: 4 }, () => ({
          classSlot: {
            branchId: 'mk',
            classTypeId: 'grp',
            startAt: new Date('2026-10-22T02:00:00Z'),
          },
        })),
      ]),
    },
    // Modal per sesi: Group GG Rp50.000; tipe lain di GG Rp80.000; Muara Karang belum diatur.
    modalSesi: {
      findMany: jest.fn(async () => [
        {
          id: 'm1',
          branchId: 'gg',
          classTypeId: 'grp',
          modalPerSesiRp: 50_000,
          effectiveDate: new Date('2026-01-01'),
          createdAt: new Date('2026-01-01'),
        },
        {
          id: 'm2',
          branchId: 'gg',
          classTypeId: null,
          modalPerSesiRp: 80_000,
          effectiveDate: new Date('2026-01-01'),
          createdAt: new Date('2026-01-01'),
        },
      ]),
    },
    otherCost: {
      aggregate: jest.fn(async () => ({ _sum: { amountRp: 450_000 }, _count: { _all: 1 } })),
      count: jest.fn(async () => 1),
      findMany: jest.fn(async (args: { select?: { description?: boolean } }) =>
        args.select?.description
          ? [
              {
                id: 'c1',
                branchId: 'gg',
                incurredOn: new Date('2026-10-22T00:00:00Z'),
                period: '2026-10',
                category: 'SUPPLIES',
                description: 'Beli handuk 10 pcs',
                amountRp: 450_000,
                createdAt: new Date('2026-10-22T05:00:00Z'),
                createdBy: { displayName: 'Rina' },
              },
            ]
          : [
              { branchId: 'gg', category: 'SUPPLIES', amountRp: 450_000 },
              { branchId: 'gg', category: 'RENT', amountRp: 5_000_000 },
              { branchId: 'mk', category: 'SUPPLIES', amountRp: 100_000 },
            ],
      ),
    },
    slotKelas: { findMany: jest.fn().mockResolvedValue([slot('gg'), slot('gg'), slot('mk')]) },
    instructorFee: {
      findMany: jest.fn().mockResolvedValue([
        {
          instructorId: 'i-a',
          branchId: 'gg',
          classTypeId: 'ct',
          effectiveDate: new Date('2026-01-01'),
          feePerJamRp: 200_000,
        },
      ]),
    },
    auditLog: {
      findMany: jest.fn().mockResolvedValue([
        {
          objectId: 'k1',
          branchId: 'gg',
          actorId: null,
          reason: null,
          detail: { after: { classStartAt: '2026-10-20T02:00:00Z', amountRp: 100_000 } },
          createdAt: new Date('2026-10-21T00:00:00Z'),
        },
      ]),
    },
  };
  return { db, service: new RingkasanKeuanganService(db as never, new PolicyService()) };
}

describe('RingkasanKeuanganService.ringkasanBulanan', () => {
  it('laba = omzet − modal sesi − pengeluaran; payroll ditampilkan terpisah', async () => {
    const { service } = setup();
    const hasil = await service.ringkasanBulanan(superOwner, { period: '2026-10' }, NOW);

    const gg = hasil.cabang.find((c) => c.branchId === 'gg')!;
    expect(gg).toMatchObject({
      omsetRp: 2_850_000,
      payrollRp: 500_000, // 2 kelas × 1 jam × 200.000 + koreksi 100.000
      koreksiPayrollRp: 100_000,
      pengeluaranRp: 5_450_000,
      // 10 sesi Group x 50.000 + 5 sesi Private x 80.000 (tarif semua tipe kelas GG).
      modalSesiRp: 500_000 + 400_000,
      sesiTerpakai: 15,
      sesiTanpaModal: 0,
      profitRp: 2_850_000 - 900_000 - 5_450_000,
      // Dana aktual tidak dikurangi modal: omzet − pengeluaran; bagian tunai dilaporkan terpisah.
      danaAktualRp: 2_850_000 - 5_450_000,
      omsetTunaiRp: 1_000_000,
      targetRp: 100_000_000,
    });
    expect(gg.pengeluaranPerKategori[0]).toEqual({ category: 'RENT', amountRp: 5_000_000 });

    // Muara Karang belum punya tarif: memakai tarif bawaan dan dilaporkan.
    const mk = hasil.cabang.find((c) => c.branchId === 'mk')!;
    expect(mk.targetRp).toBeNull();
    // Muara Karang belum punya modal sesi: dihitung Rp0 dan dilaporkan.
    expect(mk).toMatchObject({
      modalSesiRp: 0,
      sesiTanpaModal: 4,
      profitRp: 500_000 - mk.pengeluaranRp,
    });
    expect(hasil.tarifBelumDipasang).toBe(1);

    expect(hasil.total.omsetRp).toBe(3_350_000);
    expect(hasil.total.profitRp).toBe(gg.profitRp + mk.profitRp);
    expect(hasil.total.danaAktualRp).toBe(gg.danaAktualRp + mk.danaAktualRp);
    expect(hasil.total.omsetTunaiRp).toBe(1_000_000);
    expect(hasil.total.targetRp).toBe(100_000_000);
  });

  it('hanya untuk peran yang boleh membaca keuangan', async () => {
    const { service } = setup();
    await expect(service.ringkasanBulanan(admin, {}, NOW)).rejects.toBeDefined();
  });

  it('Oktober 2026 tetap aturan lama dan tanpa kas payroll simpanan', async () => {
    const { service } = setup();
    const hasil = await service.ringkasanBulanan(superOwner, { period: '2026-10' }, NOW);
    expect(hasil.metodeModal).toBe('PEMAKAIAN');
    expect(hasil.kasPayroll.berlaku).toBe(false);
  });

  it('mulai November: modal paket terjual, payroll keluar dari kas simpanan dan tidak mengurangi laba', async () => {
    const { service, db } = setup();
    // Setiap bulan GG menjual 1 paket Group 10 sesi Rp2.000.000 (modal Group GG Rp50.000/sesi).
    db.pembelian.findMany = jest.fn(
      async (args: { select?: Record<string, unknown>; where?: { paidAt?: { gte: Date } } }) => {
        if (args.select?.package) {
          const gte = args.where!.paidAt!.gte;
          return [
            {
              id: `p-${gte.toISOString().slice(0, 7)}`,
              branchId: 'gg',
              status: 'PAID',
              paidAt: new Date(gte.getTime() + 2 * 86_400_000),
              package: { sessionCount: 10, classTypeId: 'grp' },
              customerPackage: { totalSessions: 10 },
            },
          ];
        }
        return [{ branchId: 'gg', totalAmountRp: 2_000_000 }];
      },
    ) as never;
    const hasil = await service.ringkasanBulanan(superOwner, { period: '2026-12' }, NOW);
    expect(hasil.metodeModal).toBe('PAKET_TERJUAL');
    const gg = hasil.cabang.find((c) => c.branchId === 'gg')!;
    expect(gg).toMatchObject({
      omsetRp: 2_000_000,
      sesiTerjual: 10,
      modalSesiRp: 500_000,
      payrollRp: 400_000, // 2 kelas x 1 jam x 200.000; koreksi jam Oktober tidak ikut
      // Laba tidak dikurangi payroll.
      profitRp: 2_000_000 - 500_000 - gg.pengeluaranRp,
    });
    // Sesi terpakai tidak dibaca untuk bulan aturan baru.
    expect(db.pemesananKelas.findMany).not.toHaveBeenCalled();
    const kas = hasil.kasPayroll.cabang.find((c) => c.branchId === 'gg')!;
    expect(hasil.kasPayroll.berlaku).toBe(true);
    // Honor belum dicatat ditransfer: kas tidak berkurang, honornya tampil sebagai terhutang.
    // Saldo awal Desember = masuk November 500.000 − honor ditransfer November 0.
    expect(kas).toEqual({
      branchId: 'gg',
      branchName: 'Green Garden',
      saldoAwalRp: 500_000,
      masukRp: 500_000,
      keluarPayrollRp: 0,
      keluarBalikRp: 0,
      saldoAkhirRp: 1_000_000,
      honorTerhutangRp: 400_000,
    });
    expect(gg.honorDitransferRp).toBe(0);
    expect(gg.danaAktualRp).toBe(2_000_000 - gg.pengeluaranRp);
  });

  describe('honor yang dicatat ditransfer (pembayaran_honor_cabang)', () => {
    // Honor November: GG 300.000 + MK 100.000 ditransfer 30 Nov, GG 50.000 ditransfer 1 Des 12.00 WIB.
    // Honor Oktober GG 70.000 ditransfer 5 Nov: masuk kas November, bukan pengurang honor terhutang November.
    const rincianUji = [
      { pembayaranHonorId: 'p1', periode: '2026-11', branchId: 'gg', jumlahRp: 300_000, dibayarPada: new Date('2026-11-30T05:00:00Z') },
      { pembayaranHonorId: 'p1', periode: '2026-11', branchId: 'mk', jumlahRp: 100_000, dibayarPada: new Date('2026-11-30T05:00:00Z') },
      { pembayaranHonorId: 'p2', periode: '2026-11', branchId: 'gg', jumlahRp: 50_000, dibayarPada: new Date('2026-12-01T05:00:00Z') },
      { pembayaranHonorId: 'p0', periode: '2026-10', branchId: 'gg', jumlahRp: 70_000, dibayarPada: new Date('2026-11-05T05:00:00Z') },
    ];
    const pasangRincian = (db: Record<string, unknown>, rincian: typeof rincianUji) => {
      db.pembayaranHonorCabang = {
        findMany: jest.fn(async ({ where }: { where: { branchId: { in: string[] }; periode?: string; dibayarPada?: { gte: Date; lt: Date } } }) =>
          rincian.filter(
            (r) =>
              where.branchId.in.includes(r.branchId) &&
              (where.periode === undefined || r.periode === where.periode) &&
              (!where.dibayarPada || (r.dibayarPada >= where.dibayarPada.gte && r.dibayarPada < where.dibayarPada.lt)),
          ),
        ),
      };
    };
    let spy: jest.SpyInstance;
    beforeEach(() => {
      spy = jest.spyOn(tabelOpsional, 'tabelOpsionalAda').mockResolvedValue(true);
    });
    afterEach(() => spy.mockRestore());

    it('November: dana aktual dan kas payroll berkurang persis sebesar honor yang ditransfer; laba sama persis', async () => {
      const sebelum = setup();
      pasangRincian(sebelum.db, []);
      const sesudah = setup();
      pasangRincian(sesudah.db, rincianUji);
      const a = await sebelum.service.ringkasanBulanan(superOwner, { period: '2026-11' }, NOW);
      const b = await sesudah.service.ringkasanBulanan(superOwner, { period: '2026-11' }, NOW);

      const ditransfer: Record<string, number> = { gg: 300_000 + 70_000, mk: 100_000 };
      for (const id of ['gg', 'mk']) {
        const x = a.cabang.find((c) => c.branchId === id)!;
        const y = b.cabang.find((c) => c.branchId === id)!;
        // Kontrol negatif: laba, payroll, dan modal tidak bergerak sedikit pun.
        expect(y.profitRp).toBe(x.profitRp);
        expect(y.payrollRp).toBe(x.payrollRp);
        expect(y.modalSesiRp).toBe(x.modalSesiRp);
        expect(x.honorDitransferRp).toBe(0);
        expect(y.honorDitransferRp).toBe(ditransfer[id]);
        expect(x.danaAktualRp - y.danaAktualRp).toBe(ditransfer[id]);
        const kx = a.kasPayroll.cabang.find((c) => c.branchId === id)!;
        const ky = b.kasPayroll.cabang.find((c) => c.branchId === id)!;
        expect(kx.keluarPayrollRp).toBe(0);
        expect(ky.keluarPayrollRp).toBe(ditransfer[id]);
        expect(kx.saldoAkhirRp - ky.saldoAkhirRp).toBe(ditransfer[id]);
      }
      expect(b.total.profitRp).toBe(a.total.profitRp);
      expect(b.total.honorDitransferRp).toBe(470_000);
      expect(a.total.danaAktualRp - b.total.danaAktualRp).toBe(470_000);
      expect(b.kasPayroll.total.keluarPayrollRp).toBe(470_000);
      // Transfer 1 Des (honor November) tidak masuk November.
      expect(b.cabang.find((c) => c.branchId === 'gg')!.honorDitransferRp).not.toBe(300_000 + 70_000 + 50_000);
      // Terhutang November = payroll November − transfer untuk honor November (termasuk yang 1 Des); honor Oktober tidak ikut.
      const gg = b.cabang.find((c) => c.branchId === 'gg')!;
      const mk = b.cabang.find((c) => c.branchId === 'mk')!;
      expect(b.kasPayroll.cabang.find((c) => c.branchId === 'gg')!.honorTerhutangRp).toBe(gg.payrollRp - 350_000);
      expect(b.kasPayroll.cabang.find((c) => c.branchId === 'mk')!.honorTerhutangRp).toBe(mk.payrollRp - 100_000);
    });

    it('Desember: transfer bertanggal Desember masuk Desember; saldo awal memakai honor yang ditransfer November', async () => {
      const { db, service } = setup();
      pasangRincian(db, rincianUji);
      const nov = await service.ringkasanBulanan(superOwner, { period: '2026-11' }, NOW);
      const des = await service.ringkasanBulanan(superOwner, { period: '2026-12' }, NOW);
      const kasNov = nov.kasPayroll.cabang.find((c) => c.branchId === 'gg')!;
      const kasDes = des.kasPayroll.cabang.find((c) => c.branchId === 'gg')!;
      expect(des.cabang.find((c) => c.branchId === 'gg')!.honorDitransferRp).toBe(50_000);
      expect(kasDes.keluarPayrollRp).toBe(50_000);
      expect(kasDes.saldoAwalRp).toBe(kasNov.saldoAkhirRp);
      expect(kasDes.saldoAwalRp).toBe(kasNov.masukRp - 370_000 - kasNov.keluarBalikRp);
    });

    it('Owner satu cabang hanya menjumlah transfer cabangnya', async () => {
      const { db, service } = setup();
      pasangRincian(db, rincianUji);
      db.cabang.findMany.mockResolvedValue([{ id: 'mk', name: 'Muara Karang', monthlyTargetRp: null }]);
      const owner = { ...(superOwner as object), roles: [{ role: 'OWNER', branchId: 'mk' }], capabilities: ['finance:read'], branchIds: ['mk'] } as never;
      const r = await service.ringkasanBulanan(owner, { period: '2026-11' }, NOW);
      expect(r.total.honorDitransferRp).toBe(100_000);
      const where = ((db as any).pembayaranHonorCabang.findMany.mock.calls[0][0] as { where: { branchId: { in: string[] } } }).where;
      expect(where.branchId.in).toEqual(['mk']);
    });

    it('tabel rincian belum dibuat: angka sama seperti sebelum fitur ini', async () => {
      spy.mockResolvedValue(false);
      const { db, service } = setup();
      pasangRincian(db, rincianUji);
      const r = await service.ringkasanBulanan(superOwner, { period: '2026-11' }, NOW);
      expect(r.total.honorDitransferRp).toBe(0);
      expect(r.kasPayroll.total.keluarPayrollRp).toBe(0);
      expect((db as any).pembayaranHonorCabang.findMany).not.toHaveBeenCalled();
    });
  });
});

describe('RingkasanKeuanganService.jurnalKas', () => {
  it('menggabungkan uang masuk dan keluar satu cabang untuk admin pencatat pengeluaran', async () => {
    const { service, db } = setup();
    const hasil = await service.jurnalKas(admin, { branchId: 'gg', period: '2026-10' }, NOW);

    expect(hasil).toMatchObject({ masukRp: 1_850_000, terpotong: false });
    expect(hasil.rows.map((r) => [r.tanggal, r.arah])).toEqual([
      ['2026-10-22', 'KELUAR'],
      ['2026-10-21', 'MASUK'],
    ]);
    expect(hasil.rows[1]!.keterangan).toBe('Group 10 sesi · Lia (INV-1)');
    expect(db.otherCost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ branchId: 'gg' }) }),
    );
  });

  it('menyembunyikan total pengeluaran dan selisih dari peran tanpa finance:read', async () => {
    const { service, db } = setup();
    const hasil = await service.jurnalKas(admin, { branchId: 'gg', period: '2026-10' }, NOW);
    expect(hasil.keluarRp).toBeNull();
    expect(hasil.selisihRp).toBeNull();
    expect(hasil.masukRp).toBe(1_850_000);
    // Staf cabang hanya melihat pengeluaran yang ia catat sendiri.
    expect(db.otherCost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ createdById: 'u-admin' }),
      }),
    );
    expect(db.otherCost.aggregate).not.toHaveBeenCalled();
  });

  it('memberi total lengkap kepada finance:read dan menandai baris yang terpotong', async () => {
    const { service, db } = setup();
    db.pembelian.aggregate.mockResolvedValue({
      _sum: { totalAmountRp: 9_000_000 },
      _count: { _all: 600 },
    });
    const hasil = await service.jurnalKas(superOwner, { branchId: 'gg', period: '2026-10' }, NOW);
    expect(hasil).toMatchObject({
      masukRp: 9_000_000,
      keluarRp: 450_000,
      selisihRp: 8_550_000,
      terpotong: true,
    });
  });

  it('menolak cabang lain dan mewajibkan cabang untuk staf cabang', async () => {
    const { service } = setup();
    await expect(service.jurnalKas(admin, { branchId: 'mk' }, NOW)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.jurnalKas(admin, {}, NOW)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});
