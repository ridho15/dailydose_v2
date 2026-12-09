import * as tabelOpsional from '../foundation/tabel-opsional';
import { PublicPackageQueryService } from '../public-content/public-package-query.service';

const branchId = '00000000-0000-4000-8000-000000000002';

describe('PublicPackageQueryService', () => {
  const db = {
    cabang: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { id: branchId, code: 'GG', name: 'Green Garden', timezone: 'Asia/Jakarta' },
        ]),
    },
    packagePromotion: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
    paket: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: '00000000-0000-4000-8000-000000000004',
          branchId,
          businessKey: 'PRIVATE-4',
          name: 'Pilates Starter',
          sessionCount: 4,
          durationDays: 30,
          priceRp: 1200000,
          effectiveUntil: null,
          updatedAt: new Date('2026-07-27T00:00:00.000Z'),
          classTypeScopes: [
            {
              classType: {
                id: '00000000-0000-4000-8000-000000000003',
                code: 'PRIVATE',
                name: 'Private Class',
              },
            },
          ],
        },
      ]),
    },
  };
  const service = new PublicPackageQueryService(db as never);

  beforeEach(() => jest.clearAllMocks());

  it('returns branch discovery without exposing packages before explicit selection', async () => {
    const result = await service.list();
    expect(result.branches).toHaveLength(1);
    expect(result.items).toEqual([]);
    expect(db.paket.findMany).not.toHaveBeenCalled();
    expect(db.cabang.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          supportWhatsappE164: true,
          address: true,
        }),
      }),
    );
  });

  it('returns only an active effective public commercial projection', async () => {
    const result = await service.list(branchId);
    expect(result.items).toEqual([
      expect.objectContaining({
        branchId,
        name: 'Pilates Starter',
        priceRp: 1200000,
        classTypes: [expect.objectContaining({ name: 'Private Class' })],
      }),
    ]);
    expect(result.items[0]).not.toHaveProperty('businessKey');
    expect(result.items[0]).not.toHaveProperty('version');
    expect(result.items[0]).not.toHaveProperty('createdAt');
    expect(db.paket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          OR: [{ branchId }, { branchId: null }],
        }),
      }),
    );
  });

  it('deduplicates overlapping legacy seed records by commercial business key', async () => {
    db.paket.findMany.mockResolvedValueOnce([
      {
        id: '00000000-0000-4000-8000-000000000004',
        branchId,
        businessKey: 'PRIVATE-4',
        name: 'Pilates Starter',
        sessionCount: 4,
        durationDays: 30,
        priceRp: 1200000,
        effectiveUntil: null,
        updatedAt: new Date('2026-07-27T00:00:00.000Z'),
        classTypeScopes: [
          {
            classType: {
              id: '00000000-0000-4000-8000-000000000003',
              code: 'PRIVATE',
              name: 'Private Class',
            },
          },
        ],
      },
      {
        id: '00000000-0000-4000-8000-000000000005',
        branchId,
        businessKey: 'PRIVATE-4',
        name: 'Legacy duplicate',
        sessionCount: 4,
        durationDays: 30,
        priceRp: 1200000,
        effectiveUntil: null,
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        classTypeScopes: [
          {
            classType: {
              id: '00000000-0000-4000-8000-000000000003',
              code: 'PRIVATE',
              name: 'Private Class',
            },
          },
        ],
      },
    ]);

    const result = await service.list(branchId);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.name).toBe('Pilates Starter');
  });

  it('rejects malformed and unavailable branch identifiers', async () => {
    await expect(service.list('invalid')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(service.list('00000000-0000-4000-8000-000000000099')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('shows the promotional price when a promotion is live for the package', async () => {
    const now = Date.now();
    db.packagePromotion.findMany.mockResolvedValueOnce([
      {
        id: 'promo-1',
        packageId: '00000000-0000-4000-8000-000000000004',
        name: 'Promo Akhir Tahun',
        label: 'Hemat 20%',
        discountType: 'PERCENTAGE',
        discountValue: 20,
        activeFrom: new Date(now - 3_600_000),
        activeUntil: new Date(now + 3_600_000),
        version: 2,
      },
    ]);
    const result = await service.list(branchId);
    expect(result.items[0]).toMatchObject({
      priceRp: 1200000,
      effectivePriceRp: 960000,
      discountedPriceRp: 960000,
      isDiscounted: true,
      discountPercent: 20,
      promotion: {
        id: 'promo-1',
        label: 'Hemat 20%',
        discountType: 'PERCENTAGE',
        discountRp: 240000,
        promotionalPriceRp: 960000,
        version: 2,
      },
    });
    expect(db.packagePromotion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'ACTIVE', packageId: { in: expect.any(Array) } }),
      }),
    );
  });

  it('menampilkan nama instruktur di katalog dan menyaring contoh jadwal detail untuk paket khusus instruktur', async () => {
    const spy = jest.spyOn(tabelOpsional, 'tabelOpsionalAda').mockResolvedValue(true);
    const pkgId = '00000000-0000-4000-8000-000000000004';
    const rinaId = '00000000-0000-4000-8000-000000000011';
    const dbKhusus: any = {
      ...db,
      cabang: {
        ...db.cabang,
        findFirst: jest.fn().mockResolvedValue({
          id: branchId,
          code: 'GG',
          name: 'Green Garden',
          timezone: 'Asia/Jakarta',
          address: 'Jl. Panjang',
          supportWhatsappE164: '+62811111111',
        }),
      },
      paket: {
        ...db.paket,
        findFirst: jest.fn().mockResolvedValue({
          id: pkgId,
          branchId,
          isMultiBranch: false,
          code: 'PRIVATE-RINA',
          name: 'Private Rina',
          description: null,
          sessionCount: 4,
          validityDays: 30,
          priceRp: 1200000,
          createdAt: new Date('2026-07-27T00:00:00.000Z'),
          classTypeId: 'ct-1',
          classType: { id: 'ct-1', code: 'PRIVATE', name: 'Private Class' },
          branch: { id: branchId, code: 'GG', name: 'Green Garden', timezone: 'Asia/Jakarta', address: 'Jl. Panjang', supportWhatsappE164: '+62811111111' },
        }),
      },
      paketInstruktur: {
        findMany: jest.fn().mockResolvedValue([{ packageId: pkgId, instructorId: rinaId }]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: rinaId, displayName: 'Rina' }]),
      },
      slotKelas: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    try {
      const svc = new PublicPackageQueryService(dbKhusus);
      const list = await svc.list(branchId);
      expect(list.items[0]?.instructors).toEqual(['Rina']);

      const detail = await svc.detail(pkgId);
      expect(detail.instructors).toEqual(['Rina']);
      expect(dbKhusus.slotKelas.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            instructorId: { in: [rinaId] },
          }),
        }),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('detail() mengembalikan maksTeman untuk paket bawa teman / shareable, dan 0 untuk paket biasa maupun perpanjangan', async () => {
    const spy = jest.spyOn(tabelOpsional, 'tabelOpsionalAda').mockResolvedValue(true);
    const pkgId = '00000000-0000-4000-8000-000000000004';
    const baseBranch = {
      id: branchId,
      code: 'GG',
      name: 'Green Garden',
      timezone: 'Asia/Jakarta',
      address: 'Jl. Panjang',
      supportWhatsappE164: '+62811111111',
    };
    const basePkg = {
      id: pkgId,
      branchId,
      isMultiBranch: false,
      isShareable: false,
      code: 'DUO-4',
      name: 'Double Trouble Deal',
      description: null,
      sessionCount: 4,
      validityDays: 30,
      priceRp: 1200000,
      createdAt: new Date('2026-07-27T00:00:00.000Z'),
      classTypeId: 'ct-1',
      classType: { id: 'ct-1', code: 'REFORMER', name: 'Reformer' },
      branch: baseBranch,
    };
    const makeDbTeman = (pkgOver: Record<string, unknown>, maksRow?: number, isPerpanjangan = false): any => ({
      ...db,
      cabang: { ...db.cabang, findFirst: jest.fn().mockResolvedValue(baseBranch) },
      paket: { ...db.paket, findFirst: jest.fn().mockResolvedValue({ ...basePkg, ...pkgOver }) },
      paketBawaTeman: {
        findMany: jest.fn().mockResolvedValue(maksRow !== undefined ? [{ packageId: pkgId, maksTeman: maksRow }] : []),
      },
      paketPerpanjangan: {
        findMany: jest.fn().mockResolvedValue(isPerpanjangan ? [{ packageId: pkgId }] : []),
        findUnique: jest.fn().mockResolvedValue(isPerpanjangan ? { packageId: pkgId } : null),
      },
      slotKelas: { findMany: jest.fn().mockResolvedValue([]) },
    });

    try {
      expect((await new PublicPackageQueryService(makeDbTeman({}, 2)).detail(pkgId)).maksTeman).toBe(2);
      expect((await new PublicPackageQueryService(makeDbTeman({})).detail(pkgId)).maksTeman).toBe(0);
      expect((await new PublicPackageQueryService(makeDbTeman({ isShareable: true })).detail(pkgId)).maksTeman).toBe(1);
      expect(
        (await new PublicPackageQueryService(makeDbTeman({ sessionCount: 0 }, 2, true)).detail(pkgId)).maksTeman,
      ).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});
