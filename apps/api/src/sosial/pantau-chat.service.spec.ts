import { PolicyService } from '../identity/policy.service';
import { PantauChatService } from './pantau-chat.service';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

const superOwner = {
  sessionId: 's',
  userId: 'so',
  capabilities: ['member-chat:monitor'],
  branchIds: [],
  roles: [{ role: 'SUPER_OWNER', branchId: null }],
} as never;
const managerDiberiIzin = {
  sessionId: 's',
  userId: 'm1',
  capabilities: ['member-chat:monitor', 'member-report:manage'],
  branchIds: ['gg'],
  roles: [{ role: 'MANAGER', branchId: 'gg' }],
} as never;
const owner = {
  sessionId: 's',
  userId: 'o1',
  capabilities: ['member-report:manage'],
  branchIds: ['gg'],
  roles: [{ role: 'OWNER', branchId: 'gg' }],
} as never;

const pengguna = [
  { id: A, displayName: 'Ani' },
  { id: B, displayName: 'Budi' },
  { id: C, displayName: 'Citra' },
];

function dbTiruan(over: Record<string, unknown> = {}) {
  return {
    user: { findMany: jest.fn().mockResolvedValue(pengguna) },
    pertemanan: { findMany: jest.fn().mockResolvedValue([]) },
    pesanMember: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), updateMany: jest.fn() },
    blokirMember: { findMany: jest.fn().mockResolvedValue([]) },
    ...over,
  };
}

describe('PantauChatService', () => {
  it('hanya Super Owner: peran lain ditolak walau diberi izin member-chat:monitor', async () => {
    const service = new PantauChatService(dbTiruan() as never, new PolicyService());
    await expect(service.daftarPercakapan(owner, {})).rejects.toMatchObject({ response: 'FORBIDDEN', status: 403 });
    await expect(service.daftarPertemanan(managerDiberiIzin, {})).rejects.toMatchObject({ response: 'FORBIDDEN', status: 403 });
    await expect(service.isiPercakapan(managerDiberiIzin, A, B, {})).rejects.toMatchObject({ response: 'FORBIDDEN', status: 403 });
  });

  it('memberId, id pasangan, dan kursor yang tidak sah ditolak 422', async () => {
    const service = new PantauChatService(dbTiruan() as never, new PolicyService());
    await expect(service.daftarPertemanan(superOwner, { memberId: 'abc' })).rejects.toMatchObject({ status: 422 });
    await expect(service.daftarPertemanan(superOwner, { cursor: 'bukan-kursor' })).rejects.toMatchObject({ status: 422 });
    await expect(service.isiPercakapan(superOwner, A, A, {})).rejects.toMatchObject({ status: 422 });
  });

  it('tanpa tabel fitur teman: daftar kosong dengan siap = false, isi chat 503', async () => {
    const service = new PantauChatService({ user: { findMany: jest.fn() } } as never, new PolicyService());
    expect(await service.daftarPercakapan(superOwner, {})).toEqual({ siap: false, items: [], nextCursor: null });
    expect(await service.daftarPertemanan(superOwner, {})).toEqual({ siap: false, items: [], nextCursor: null });
    await expect(service.isiPercakapan(superOwner, A, B, {})).rejects.toMatchObject({ response: 'SOCIAL_UNAVAILABLE', status: 503 });
  });

  it('daftar pertemanan: semua status, nama, dan kursor halaman berikutnya', async () => {
    const waktu = (n: number) => new Date(Date.UTC(2026, 11, n));
    const rows = Array.from({ length: 31 }, (_, i) => ({
      id: `p${String(100 - i)}`,
      pengajakId: A,
      diajakId: i % 2 ? B : C,
      status: i === 0 ? 'ACCEPTED' : i === 1 ? 'PENDING' : 'DECLINED',
      diajakPada: waktu(1),
      dijawabPada: i === 1 ? null : waktu(2),
      dibatalkanPada: i === 3 ? waktu(3) : null,
    }));
    const db = dbTiruan({ pertemanan: { findMany: jest.fn().mockResolvedValue(rows) } });
    const service = new PantauChatService(db as never, new PolicyService());
    const hasil = await service.daftarPertemanan(superOwner, { memberId: A });
    expect(hasil.items).toHaveLength(30);
    expect(hasil.items.slice(0, 4).map((i) => i.status)).toEqual(['BERTEMAN', 'MENUNGGU', 'DITOLAK', 'DIBATALKAN']);
    expect(hasil.items[0]).toMatchObject({ pengajak: { id: A, nama: 'Ani' }, diajak: { id: C, nama: 'Citra' } });
    expect(hasil.nextCursor).toEqual(expect.any(String));

    await service.daftarPertemanan(superOwner, { memberId: A, cursor: hasil.nextCursor! });
    const where = (db.pertemanan.findMany as jest.Mock).mock.calls[1][0].where;
    expect(where.AND[0]).toEqual({ OR: [{ pengajakId: A }, { diajakId: A }] });
    expect(where.AND[1]).toEqual({ OR: [{ diajakPada: { lt: waktu(1) } }, { diajakPada: waktu(1), id: { lt: 'p71' } }] });
  });

  it('isi chat: urut lama ke baru, kursor ke pesan lebih lama, tidak menandai pesan dibaca', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({
      id: `m${String(200 - i)}`,
      pengirimId: i % 2 ? A : B,
      isi: `pesan ${51 - i}`,
      dibacaPada: null,
      createdAt: new Date(Date.UTC(2026, 11, 5, 10, 0, 51 - i)),
    }));
    const db = dbTiruan({ pesanMember: { findMany: jest.fn().mockResolvedValue(rows), updateMany: jest.fn() } });
    const service = new PantauChatService(db as never, new PolicyService());
    const hasil = await service.isiPercakapan(superOwner, A, B, {});
    expect(hasil.pesan).toHaveLength(50);
    expect(hasil.pesan[0]!.isi).toBe('pesan 2');
    expect(hasil.pesan[49]!.isi).toBe('pesan 51');
    expect(hasil.a).toEqual({ id: A, nama: 'Ani' });
    expect(hasil.nextCursor).toEqual(expect.any(String));
    expect(db.pesanMember.updateMany).not.toHaveBeenCalled();
  });

  it('mode aktif: hanya pesan 24 jam terakhir, dengan 5 pesan terbaru urut lama ke baru', async () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    const queryRaw = jest.fn().mockResolvedValue([{ a: A, b: B, terakhir: new Date('2026-12-07T09:00:00.000Z'), jumlah: BigInt(7) }]);
    const findMany = jest.fn().mockResolvedValue(
      [5, 4, 3, 2, 1].map((n) => ({ id: `m${n}`, pengirimId: n % 2 ? A : B, isi: `pesan ${n}`, createdAt: new Date(Date.UTC(2026, 11, 7, 8, n)) })),
    );
    const db = dbTiruan({ $queryRaw: queryRaw, pesanMember: { findMany, updateMany: jest.fn() } });
    const service = new PantauChatService(db as never, new PolicyService());
    const hasil = await service.daftarPercakapan(superOwner, { aktif: '1' }, now);
    const nilaiSql = queryRaw.mock.calls[0].slice(1).flatMap((v: unknown) => (v && typeof v === 'object' && 'values' in v ? (v as { values: unknown[] }).values : [v]));
    expect(nilaiSql).toContainEqual(new Date('2026-12-06T10:00:00.000Z'));
    expect(findMany.mock.calls[0][0].take).toBe(5);
    expect(hasil.items[0]).toMatchObject({ jumlahPesan: 7, pesanTerakhir: { isi: 'pesan 5' } });
    expect(hasil.items[0]!.pesanTerbaru!.map((p) => p.isi)).toEqual(['pesan 1', 'pesan 2', 'pesan 3', 'pesan 4', 'pesan 5']);

    await service.daftarPercakapan(superOwner, {}, now);
    const nilaiBiasa = queryRaw.mock.calls[1].slice(1).flatMap((v: unknown) => (v && typeof v === 'object' && 'values' in v ? (v as { values: unknown[] }).values : [v]));
    expect(nilaiBiasa).not.toContainEqual(new Date('2026-12-06T10:00:00.000Z'));
    expect(findMany.mock.calls[1][0].take).toBe(1);
  });
});
