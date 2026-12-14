import { PolicyService } from '../identity/policy.service';
import { mapUserToEffectiveRoles } from '../identity/identity.service';
import { peranKeuanganSemuaCabang } from '../identity/role-capabilities';
import { FinanceService } from './finance.service';

// Finance cabang (14 Desember 2026): Finance dengan cabang hanya melihat cabang itu, hanya baca.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const untar = id(1);
const ggreen = id(2);
const policy = new PolicyService();

function sesiFinance(branchId: string | null) {
  const roles = mapUserToEffectiveRoles({ role: 'FINANCE', preferredBranchId: branchId });
  const akses = policy.resolveAccess(id(900), roles);
  return {
    sessionId: 's',
    userId: id(900),
    roles,
    capabilities: akses.capabilities,
    branchIds: akses.branchIds,
  };
}

describe('Finance cabang: peran dan izin', () => {
  it('Finance dengan cabang terikat ke cabang itu dan hanya membaca', () => {
    const p = sesiFinance(untar);
    expect(p.roles).toEqual([{ role: 'FINANCE', branchId: untar }]);
    expect(p.branchIds).toEqual([untar]);
    expect(p.capabilities).toEqual(['finance:read', 'ledger:read']);
    expect(p.capabilities).not.toContain('branch:all');
    expect(peranKeuanganSemuaCabang(p.roles)).toBe(false);
  });

  it('Finance tanpa cabang tetap semua cabang dengan izin penuh seperti sebelumnya', () => {
    const p = sesiFinance(null);
    expect(p.capabilities).toEqual(
      expect.arrayContaining(['branch:all', 'finance:manage', 'payment:decide', 'voucher:manage']),
    );
    expect(peranKeuanganSemuaCabang(p.roles)).toBe(true);
  });

  it('katalog peran: Finance boleh dengan atau tanpa cabang', () => {
    expect(policy.roleCatalog().find((r) => r.role === 'FINANCE')?.scope).toBe('BRANCH_OPTIONAL');
  });
});

describe('Finance cabang: laporan keuangan', () => {
  const pembelian = (n: number, paket: { id: string; name: string; sessionCount: number }, rp: number) => ({
    id: id(400 + n),
    packageId: paket.id,
    branchId: untar,
    status: 'PAID',
    invoiceNumber: `INV-${n}`,
    totalAmountRp: rp,
    paymentMethod: 'TRANSFER',
    paidAt: new Date('2026-12-05T03:00:00Z'),
    createdAt: new Date('2026-12-05T03:00:00Z'),
    branch: { id: untar, code: 'UT', name: 'Untar' },
    user: { id: id(5), displayName: 'Member Contoh', email: 'm@x.test' },
    package: { ...paket, classTypeId: null },
    customerPackage: { totalSessions: paket.sessionCount },
  });
  const p10 = { id: id(60), name: 'Reformer 10x', sessionCount: 10 };
  const p1 = { id: id(61), name: 'Single class', sessionCount: 1 };

  function setup() {
    const db = {
      pembelian: {
        findMany: jest
          .fn()
          .mockResolvedValue([pembelian(1, p10, 3_000_000), pembelian(2, p10, 3_000_000), pembelian(3, p1, 350_000)]),
      },
      otherCost: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: id(500),
            branchId: untar,
            period: '2026-12',
            incurredOn: new Date('2026-12-10T00:00:00Z'),
            category: 'LISTRIK',
            description: 'Token listrik',
            amountRp: 400_000,
            createdAt: new Date('2026-12-10T08:00:00Z'),
            branch: { id: untar, code: 'UT', name: 'Untar' },
            createdBy: { id: id(7), displayName: 'Admin' },
          },
        ]),
      },
      cabang: { findUnique: jest.fn().mockResolvedValue({ id: untar, name: 'Untar' }) },
      slotKelas: { findMany: jest.fn().mockResolvedValue([]) },
      instructorFee: { findMany: jest.fn().mockResolvedValue([]) },
      modalSesi: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: id(70),
            branchId: untar,
            classTypeId: null,
            modalPerSesiRp: 80_000,
            effectiveDate: new Date('2026-01-01T00:00:00Z'),
            createdAt: new Date('2026-01-01T00:00:00Z'),
          },
        ]),
      },
      paket: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return { db, service: new FinanceService(db as never, policy, { catat: jest.fn() } as never) };
  }

  it('rincian laba cabangnya sendiri tanpa memilih cabang, dan semua rincian cocok dengan laba', async () => {
    const { service, db } = setup();
    const r = await service.rincianLabaCabang(sesiFinance(untar), { period: '2026-12' });
    // Semua query terkunci ke Untar.
    for (const call of db.pembelian.findMany.mock.calls) {
      const lingkup = (call[0] as { where: { branchId: unknown } }).where.branchId;
      expect([untar, { in: [untar] }]).toContainEqual(lingkup);
    }
    expect(r.cabang).toEqual({ id: untar, name: 'Untar' });
    // 2 x Rp3.000.000 + Rp350.000; modal (10 + 10 + 1) x Rp80.000 = Rp1.680.000; listrik Rp400.000.
    expect(r.laba).toEqual({
      pendapatanPaketRp: 6_350_000,
      penjualanMinumanRp: 0,
      modalSesiRp: 1_680_000,
      pengeluaranRp: 400_000,
      labaRp: 6_350_000 - 1_680_000 - 400_000,
    });
    expect(r.cocok).toBe(true);
    expect(r.paket).toEqual([
      expect.objectContaining({ nama: 'Reformer 10x', transaksi: 2, sesi: 20, pendapatanRp: 6_000_000, pendapatanPerSesiRp: 300_000, modalRp: 1_600_000 }),
      expect.objectContaining({ nama: 'Single class', transaksi: 1, sesi: 1, pendapatanRp: 350_000, pendapatanPerSesiRp: 350_000, modalRp: 80_000 }),
    ]);
    expect(r.pengeluaranPerKategori).toEqual([{ kategori: 'LISTRIK', jumlah: 1, amountRp: 400_000 }]);
  });

  it('cabang lain ditolak, termasuk lewat laporan laba dan omzet biasa', async () => {
    const { service } = setup();
    const p = sesiFinance(untar);
    await expect(service.rincianLabaCabang(p, { branchId: ggreen, period: '2026-12' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.profitReport(p, { branchId: ggreen, period: '2026-12' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.omsetReport(p, { branchId: ggreen, period: '2026-12' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('tanpa cabang dipilih, laporan omzet ditolak (tidak pernah jatuh ke semua cabang)', async () => {
    const { service, db } = setup();
    await expect(service.omsetReport(sesiFinance(untar), { period: '2026-12' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(db.pembelian.findMany).not.toHaveBeenCalled();
  });

  it('tidak bisa mengubah data: catat, ubah, hapus pengeluaran ditolak', async () => {
    const { service, db } = setup();
    // Pengeluaran Untar yang dicatat admin lain hari ini.
    (db.otherCost as Record<string, unknown>).findUnique = jest.fn().mockResolvedValue({
      id: id(500),
      branchId: untar,
      createdById: id(7),
      createdAt: new Date(),
    });
    const p = sesiFinance(untar);
    await expect(
      service.createOtherCost(p, { branchId: untar, category: 'LISTRIK', description: 'x', amountRp: 1000 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.updateOtherCost(p, id(500), { amountRp: 1 } as never)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.deleteOtherCost(p, id(500), 'alasan uji')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('Finance semua cabang wajib memilih cabang untuk rincian laba', async () => {
    const { service } = setup();
    await expect(service.rincianLabaCabang(sesiFinance(null), { period: '2026-12' })).rejects.toMatchObject({
      status: 422,
    });
    await expect(service.rincianLabaCabang(sesiFinance(null), { branchId: untar, period: '2026-12' })).resolves.toMatchObject({
      cocok: true,
    });
  });
});
