import { PolicyService } from '../identity/policy.service';
import { ROLE_CAPABILITIES } from '../identity/role-capabilities';
import { AsetService } from './aset.service';

const GG = '00000000-0000-4000-8000-0000000000a1';
const BSD = '00000000-0000-4000-8000-0000000000b2';
const ID = '00000000-0000-4000-8000-0000000000c3';

const akun = (role: string, branchIds: string[]) =>
  ({
    sessionId: 's',
    userId: `u-${role}`,
    roles: [{ role, branchId: branchIds[0] ?? null }],
    capabilities: [...(ROLE_CAPABILITIES as Record<string, readonly string[]>)[role]!],
    branchIds,
  }) as never;

const admin = akun('ADMIN', [GG]);
const manager = akun('MANAGER', [GG]);
const owner = akun('OWNER', [GG]);
const finance = { ...(akun('FINANCE', []) as object), capabilityGrants: [{ capability: 'asset:read', branchId: null }, { capability: 'asset:price', branchId: null }] } as never;
const superOwner = akun('SUPER_OWNER', []);

const baris = (o: Record<string, unknown> = {}) => ({
  id: ID,
  kode: '47393',
  nama: 'Pec Fly (Rear/Delt)',
  merek: 'DHZ',
  model: 'U2007C',
  branchId: GG,
  lokasi: 'Lantai 2',
  kondisi: 'BAIK',
  tanggalBeli: null,
  hargaRp: BigInt(35_000_000),
  catatan: null,
  dibuatOleh: 'u-ADMIN',
  hargaDiubahPada: null,
  createdAt: new Date('2026-12-08T01:00:00.000Z'),
  updatedAt: new Date('2026-12-08T01:00:00.000Z'),
  ...o,
});

function dbTiruan() {
  const db = {
    asetPeralatan: {
      findMany: jest.fn().mockResolvedValue([baris()]),
      findFirst: jest.fn().mockResolvedValue(baris()),
      count: jest.fn().mockResolvedValue(1),
      aggregate: jest.fn().mockResolvedValue({ _sum: { hargaRp: BigInt(35_000_000) } }),
      create: jest.fn(async ({ data }) => baris(data)),
      update: jest.fn(async ({ data }) => baris(data)),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    cabang: {
      findMany: jest.fn().mockResolvedValue([{ id: GG, name: 'Green Garden' }]),
      findFirst: jest.fn().mockResolvedValue({ id: GG }),
    },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'u-ADMIN', displayName: 'Admin GG' }]) },
    $queryRaw: jest.fn().mockResolvedValue([{ maks: BigInt(47393) }]),
  };
  return db;
}

const layanan = (db = dbTiruan()) => ({ db, s: new AsetService(db as never, new PolicyService()) });

describe('AsetService', () => {
  it('peta izin: Admin/Manager tambah saja, Owner semua, Finance lihat + harga', () => {
    const caps = ROLE_CAPABILITIES as Record<string, readonly string[]>;
    const aset = (r: string) => caps[r]!.filter((c) => c.startsWith('asset:')).sort();
    expect(aset('ADMIN')).toEqual(['asset:create', 'asset:read']);
    expect(aset('MANAGER')).toEqual(['asset:create', 'asset:read']);
    expect(aset('OWNER')).toEqual(['asset:create', 'asset:manage', 'asset:price', 'asset:read']);
    expect(aset('FINANCE')).toEqual(['asset:price', 'asset:read']);
    expect(aset('SUPER_OWNER')).toEqual(['asset:create', 'asset:manage', 'asset:price', 'asset:read']);
    expect(aset('INSTRUCTOR')).toEqual([]);
    expect(aset('CUSTOMER')).toEqual([]);
  });

  it('admin menambah aset dengan nomor otomatis berikutnya, tanpa harga', async () => {
    const { db, s } = layanan();
    const hasil = await s.tambah(admin, { branchId: GG, nama: 'Pec Fly (Rear/Delt)', merek: 'DHZ', model: 'U2007C' });
    expect(db.asetPeralatan.create.mock.calls[0]![0].data).toMatchObject({ kode: '47394', hargaRp: null, dibuatOleh: 'u-ADMIN', kondisi: 'BAIK' });
    expect(hasil.label).toBe('Pec Fly (Rear/Delt) DHZ U2007C');
    expect(hasil).not.toHaveProperty('hargaRp');
  });

  it('admin dan manager tidak bisa mengisi harga, mengubah, atau menghapus', async () => {
    const { db, s } = layanan();
    await expect(s.tambah(admin, { branchId: GG, nama: 'Reformer', hargaRp: 1000 })).rejects.toMatchObject({ response: 'ASSET_PRICE_FORBIDDEN', status: 403 });
    await expect(s.ubah(admin, ID, { nama: 'Ganti' })).rejects.toMatchObject({ status: 403 });
    await expect(s.ubah(manager, ID, { hargaRp: 1000 })).rejects.toMatchObject({ status: 403 });
    await expect(s.hapus(admin, ID)).rejects.toMatchObject({ status: 403 });
    await expect(s.hapus(manager, ID)).rejects.toMatchObject({ status: 403 });
    expect(db.asetPeralatan.update).not.toHaveBeenCalled();
    expect(db.asetPeralatan.updateMany).not.toHaveBeenCalled();
  });

  it('admin tidak menerima harga di daftar; owner menerima harga dan total nilai', async () => {
    const { s } = layanan();
    const a = await s.daftar(admin, {});
    expect(a.items[0]).not.toHaveProperty('hargaRp');
    expect(a.ringkasan).toEqual({ jumlah: 1 });
    expect(a.izin).toEqual({ tambah: true, harga: false, kelola: false });
    const o = await s.daftar(owner, {});
    expect(o.items[0]!.hargaRp).toBe(35_000_000);
    expect(o.ringkasan).toMatchObject({ jumlah: 1, totalHargaRp: 35_000_000 });
    expect(o.izin).toEqual({ tambah: true, harga: true, kelola: true });
  });

  it('finance hanya bisa mengubah harga, bukan data lain', async () => {
    const { db, s } = layanan();
    await expect(s.ubah(finance, ID, { nama: 'Ganti nama' })).rejects.toMatchObject({ status: 403 });
    const hasil = await s.ubah(finance, ID, { hargaRp: '35.500.000' });
    expect(db.asetPeralatan.update.mock.calls[0]![0].data).toMatchObject({ hargaRp: BigInt(35_500_000), hargaDiubahOleh: finance['userId' as never] });
    expect(hasil.hargaRp).toBe(35_500_000);
    await expect(s.tambah(finance, { branchId: GG, nama: 'Reformer' })).rejects.toMatchObject({ status: 403 });
  });

  it('owner menghapus (hapus lunak); aset cabang lain dijawab 404', async () => {
    const { db, s } = layanan();
    expect(await s.hapus(owner, ID)).toEqual({ ok: true });
    expect(db.asetPeralatan.updateMany.mock.calls[0]![0].data).toMatchObject({ dihapusOleh: 'u-OWNER' });
    db.asetPeralatan.findFirst.mockResolvedValueOnce(baris({ branchId: BSD }));
    await expect(s.hapus(owner, ID)).rejects.toMatchObject({ status: 404 });
    await expect(s.tambah(admin, { branchId: BSD, nama: 'Reformer' })).rejects.toMatchObject({ status: 403 });
  });

  it('nomor manual yang sudah dipakai ditolak 409; isian tidak sah 422', async () => {
    const { db, s } = layanan();
    db.asetPeralatan.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(s.tambah(admin, { branchId: GG, nama: 'Reformer', kode: '47393' })).rejects.toMatchObject({ response: 'ASSET_CODE_TAKEN', status: 409 });
    await expect(s.tambah(admin, { branchId: GG, nama: 'R' })).rejects.toMatchObject({ status: 422 });
    await expect(s.tambah(admin, { branchId: GG, nama: 'Reformer', kode: 'a b' })).rejects.toMatchObject({ status: 422 });
    await expect(s.tambah(admin, { branchId: GG, nama: 'Reformer', kondisi: 'HILANG' })).rejects.toMatchObject({ status: 422 });
    await expect(s.ubah(owner, ID, { hargaRp: -5 })).rejects.toMatchObject({ status: 422 });
  });

  it('tanpa tabel aset: 503 dengan kode yang jelas', async () => {
    const s = new AsetService({ cabang: {}, user: {} } as never, new PolicyService());
    await expect(s.daftar(admin, {})).rejects.toMatchObject({ response: 'ASSET_UNAVAILABLE', status: 503 });
  });
});
