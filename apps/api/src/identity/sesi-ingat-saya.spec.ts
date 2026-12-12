import { createHash } from 'node:crypto';
import { pasangCookieSesi } from './identity.controller';
import { batasSesiStafMs, IdentityService } from './identity.service';
import { PolicyService } from './policy.service';

const digest = (v: string) => createHash('sha256').update(v).digest('hex');

type Sesi = {
  id: string;
  userId: string;
  channel: string;
  tokenFamilyHash: string;
  refreshTokenHash: string;
  accessTokenHash: string;
  refreshExpiresAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
  rotatedAt: Date | null;
  createdAt: Date;
  user: { status: string; role: string };
};

function setup(rows: Sesi[]) {
  const cocok = (r: Sesi, w: Record<string, unknown>): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (k === 'OR') return (v as Record<string, unknown>[]).some((o) => cocok(r, o));
      if (k === 'NOT') return !cocok(r, v as Record<string, unknown>);
      const nilai = (r as unknown as Record<string, unknown>)[k];
      if (v && typeof v === 'object' && 'not' in (v as object)) return nilai !== (v as { not: unknown }).not;
      return nilai === v;
    });
  const db = {
    userSession: {
      findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) => rows.find((r) => cocok(r, where)) ?? null),
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => rows.find((r) => cocok(r, where)) ?? null),
      count: jest.fn(async ({ where }: { where: Record<string, unknown> }) => rows.filter((r) => cocok(r, where)).length),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Sesi> }) => {
        const kena = rows.filter((r) => cocok(r, where));
        kena.forEach((r) => Object.assign(r, data));
        return { count: kena.length };
      }),
    },
  };
  const service = new IdentityService(db as never, new PolicyService(), {} as never, {} as never, {} as never);
  const terbit = jest.spyOn(service, 'issueSession').mockResolvedValue({ baru: true } as never);
  return { service, terbit, rows };
}

const sesi = (o: Partial<Sesi>): Sesi => ({
  id: 's1',
  userId: 'u1',
  channel: 'WEB',
  tokenFamilyHash: 'fam',
  refreshTokenHash: digest('r1'),
  accessTokenHash: digest('a1'),
  refreshExpiresAt: new Date(Date.now() + 86_400_000),
  revokedAt: null,
  revocationReason: null,
  rotatedAt: null,
  createdAt: new Date(Date.now() - 60_000),
  user: { status: 'ACTIVE', role: 'CUSTOMER' },
  ...o,
});

describe('Ingat saya: cookie permanen untuk member dan Super Owner', () => {
  const pasang = (roles: string[]) => {
    const cookies: Array<[string, string, Record<string, unknown>]> = [];
    const response = { cookie: (n: string, v: string, o: Record<string, unknown>) => cookies.push([n, v, o]) } as never;
    const habis = new Date(Date.now() + 30 * 86_400_000);
    const body = pasangCookieSesi(response, { webCookieToken: 'akses', webRefreshToken: 'segar', refreshExpiresAt: habis.toISOString(), user: { roles } } as never);
    return { cookies, body };
  };

  it('staf (admin, manager, owner, finance, instruktur, petugas): cookie sesi browser, hilang saat browser ditutup', () => {
    for (const roles of [['ADMIN'], ['MANAGER'], ['OWNER'], ['FINANCE'], ['INSTRUCTOR'], ['CHECKIN_STAFF'], ['CUSTOMER', 'ADMIN'], []]) {
      const { cookies } = pasang(roles);
      expect(cookies.map((c) => c[0])).toEqual(['dd_session', 'dd_refresh']);
      for (const [, , o] of cookies) expect(o.maxAge).toBeUndefined();
    }
  });

  it('member dan Super Owner: kedua cookie bertahan sampai refresh token habis (bukan cookie sesi browser)', () => {
    for (const roles of [['SUPER_OWNER'], ['SUPERADMIN']]) {
      const { cookies } = pasang(roles);
      for (const [, , o] of cookies) expect(o.maxAge as number).toBeGreaterThan(30 * 86_400_000 - 5_000);
    }
    const { cookies, body } = pasang(['CUSTOMER']);
    expect(cookies.map((c) => c[0])).toEqual(['dd_session', 'dd_refresh']);
    for (const [, , o] of cookies) {
      expect(o.httpOnly).toBe(true);
      expect(o.maxAge as number).toBeGreaterThan(30 * 86_400_000 - 5_000);
      expect(o.maxAge as number).toBeLessThanOrEqual(30 * 86_400_000);
    }
    expect(JSON.stringify(body)).not.toMatch(/akses|segar/);
  });
});

describe('Refresh bersamaan dari beberapa tab', () => {
  it('token yang baru diputar (< 30 detik) dan keluarga masih aktif: sesi baru, keluarga tidak dicabut', async () => {
    const { service, terbit, rows } = setup([
      sesi({ revokedAt: new Date(), revocationReason: 'ROTATED', rotatedAt: new Date(Date.now() - 5_000) }),
      sesi({ id: 's2', refreshTokenHash: digest('r2'), accessTokenHash: digest('a2') }),
    ]);
    await expect(service.refresh('r1')).resolves.toEqual({ baru: true });
    expect(terbit).toHaveBeenCalledWith('u1', 'WEB', 'fam');
    expect(rows[1]!.revokedAt).toBeNull();
  });

  it('dua tab refresh pada saat yang sama: sesi baru tab pertama belum tersimpan, tab kedua tetap dilayani', async () => {
    const { service, terbit } = setup([
      // Satu-satunya baris keluarga: baru saja diputar oleh tab lain yang belum selesai membuat sesi baru.
      sesi({ revokedAt: new Date(), revocationReason: 'ROTATED', rotatedAt: new Date(Date.now() - 50) }),
    ]);
    await expect(service.refresh('r1')).resolves.toEqual({ baru: true });
    expect(terbit).toHaveBeenCalledWith('u1', 'WEB', 'fam');
  });

  it('dipakai ulang setelah 30 detik: dianggap pencurian, seluruh keluarga dicabut', async () => {
    const { service, terbit, rows } = setup([
      sesi({ revokedAt: new Date(), revocationReason: 'ROTATED', rotatedAt: new Date(Date.now() - 31_000) }),
      sesi({ id: 's2', refreshTokenHash: digest('r2'), accessTokenHash: digest('a2') }),
    ]);
    await expect(service.refresh('r1')).rejects.toMatchObject({ response: 'SESSION_REVOKED' });
    expect(terbit).not.toHaveBeenCalled();
    expect(rows[1]!.revocationReason).toBe('REFRESH_REUSE_DETECTED');
  });

  it('setelah logout (keluarga tidak punya sesi aktif) refresh tetap ditolak walau baru diputar', async () => {
    const { service, terbit } = setup([
      sesi({ revokedAt: new Date(), revocationReason: 'ROTATED', rotatedAt: new Date(Date.now() - 5_000) }),
      sesi({ id: 's2', refreshTokenHash: digest('r2'), accessTokenHash: digest('a2'), revokedAt: new Date(), revocationReason: 'LOGOUT' }),
    ]);
    await expect(service.refresh('r1')).rejects.toMatchObject({ response: 'SESSION_REVOKED' });
    expect(terbit).not.toHaveBeenCalled();
  });

  it('sesi dicabut karena alasan lain (bukan rotasi) tidak mendapat toleransi', async () => {
    const { service, terbit } = setup([
      sesi({ revokedAt: new Date(), revocationReason: 'LOGOUT', rotatedAt: null }),
      sesi({ id: 's2', refreshTokenHash: digest('r2'), accessTokenHash: digest('a2') }),
    ]);
    await expect(service.refresh('r1')).rejects.toMatchObject({ response: 'SESSION_REVOKED' });
    expect(terbit).not.toHaveBeenCalled();
  });
});

describe('Staf wajib login lagi', () => {
  it('staf: refresh ditolak setelah 12 jam sejak login pertama; sebelum itu tetap jalan', async () => {
    const staf = { status: 'ACTIVE', role: 'ADMIN' };
    const lama = setup([sesi({ user: staf, createdAt: new Date(Date.now() - 13 * 3_600_000) })]);
    await expect(lama.service.refresh('r1')).rejects.toMatchObject({ response: 'SESSION_EXPIRED', status: 401 });
    expect(lama.rows[0]!.revocationReason).toBe('STAFF_SESSION_LIMIT');
    const baru = setup([sesi({ user: staf, createdAt: new Date(Date.now() - 3_600_000) })]);
    await expect(baru.service.refresh('r1')).resolves.toEqual({ baru: true });
  });

  it('member dan Super Owner tidak dibatasi 12 jam', async () => {
    const { service } = setup([sesi({ createdAt: new Date(Date.now() - 40 * 86_400_000) })]);
    await expect(service.refresh('r1')).resolves.toEqual({ baru: true });
    for (const role of ['SUPER_OWNER', 'SUPERADMIN']) {
      const so = setup([sesi({ user: { status: 'ACTIVE', role }, createdAt: new Date(Date.now() - 20 * 86_400_000) })]);
      await expect(so.service.refresh('r1')).resolves.toEqual({ baru: true });
    }
  });

  it('owner dan finance tetap dibatasi 12 jam', async () => {
    for (const role of ['OWNER', 'FINANCE']) {
      const x = setup([sesi({ user: { status: 'ACTIVE', role }, createdAt: new Date(Date.now() - 13 * 3_600_000) })]);
      await expect(x.service.refresh('r1')).rejects.toMatchObject({ response: 'SESSION_EXPIRED' });
    }
  });

  it('batas bisa diatur lewat AUTH_STAFF_SESSION_SECONDS', () => {
    expect(batasSesiStafMs({})).toBe(12 * 3_600_000);
    expect(batasSesiStafMs({ AUTH_STAFF_SESSION_SECONDS: '3600' })).toBe(3_600_000);
    expect(batasSesiStafMs({ AUTH_STAFF_SESSION_SECONDS: 'abc' })).toBe(12 * 3_600_000);
  });
});

describe('Logout tanpa token akses yang masih berlaku', () => {
  it('cookie refresh saja cukup: seluruh keluarga sesi perangkat itu dicabut', async () => {
    const { service, rows } = setup([
      sesi({}),
      sesi({ id: 's2', refreshTokenHash: digest('r2'), accessTokenHash: digest('a2') }),
      sesi({ id: 'lain', tokenFamilyHash: 'fam-hp', refreshTokenHash: digest('r9'), accessTokenHash: digest('a9') }),
    ]);
    await service.logoutDariToken({ access: 'kedaluwarsa', refresh: 'r2' });
    expect(rows.filter((r) => r.tokenFamilyHash === 'fam').every((r) => r.revocationReason === 'LOGOUT')).toBe(true);
    // Perangkat lain (keluarga lain) tetap masuk.
    expect(rows[2]!.revokedAt).toBeNull();
    await expect(service.refresh('r2')).rejects.toMatchObject({ response: 'SESSION_REVOKED' });
  });

  it('tanpa cookie apa pun: tidak melakukan apa-apa', async () => {
    const { service, rows } = setup([sesi({})]);
    await service.logoutDariToken({});
    expect(rows[0]!.revokedAt).toBeNull();
  });
});
