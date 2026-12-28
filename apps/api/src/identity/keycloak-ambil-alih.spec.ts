import { KeycloakJitService } from './keycloak-jit.service';

/**
 * Celah ambil alih akun lewat sinkronisasi HR Group (audit BugHunter): akun HR Group dan akun Daily Dose
 * hanya boleh tertaut bila orangnya membuktikan kepemilikan, dan kata sandi lama tidak boleh tetap berlaku.
 */
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const encode = (data: Record<string, unknown>) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');

describe('KeycloakJitService: tidak ada ambil alih akun', () => {
  const originalFetch = globalThis.fetch;
  const env = process.env as Record<string, string | undefined>;
  const saved = { HRG_ISSUER: env.HRG_ISSUER, HRG_CLIENT_ID: env.HRG_CLIENT_ID, HRG_CLIENT_SECRET: env.HRG_CLIENT_SECRET };

  beforeEach(() => {
    env.HRG_ISSUER = 'http://localhost:8080/realms/hrgroup';
    env.HRG_CLIENT_ID = 'dailydose';
    env.HRG_CLIENT_SECRET = 'dd_test_secret';
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  });

  it('pendaftar dengan email staf HR Group tidak menimpa sandi HR Group dan tidak tertaut', async () => {
    const calls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/protocol/openid-connect/token')) {
        const gt = new URLSearchParams(String(init?.body || '')).get('grant_type');
        if (gt === 'client_credentials') return json({ access_token: 'sa', expires_in: 60 });
        return json({ error: 'invalid_grant' }, 401); // sandi penyerang bukan sandi HR Group korban
      }
      if (url.includes('/users?email=')) return json([{ id: 'kc-korban', username: 'korban.staf' }]);
      if (url.includes('/users?username=')) return json([]);
      if (url.endsWith('/reset-password')) return new Response(null, { status: 204 });
      return json([]);
    }) as never;
    const create = jest.fn();
    const svc = new KeycloakJitService({ akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create } } as never);

    const out = await svc.checkAndSyncUser(
      { id: 'usr-penyerang', email: 'korban@hrgroup.local', displayName: 'Penyerang' },
      'SandiPenyerang1!',
    );

    expect(out).toBe('deferred');
    expect(calls.some((c) => c.startsWith('PUT') && c.endsWith('/reset-password'))).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('akun HR Group yang sama baru tertaut bila sandi HR Group-nya sendiri benar', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) return json({ access_token: 'tok', expires_in: 60 });
      if (url.includes('/users?email=')) return json([{ id: 'kc-sama', username: 'sarah.dd' }]);
      if (url.includes('/clients?clientId=')) return json([{ id: 'cl', clientId: 'dailydose' }]);
      if (url.endsWith('/roles/member')) return json({ id: 'r', name: 'member' });
      if (url.endsWith('/reset-password')) throw new Error('sandi HR Group tidak boleh ditimpa');
      return new Response(null, { status: 204 });
    }) as never;
    const create = jest.fn().mockResolvedValue({});
    const svc = new KeycloakJitService({ akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create } } as never);

    await svc.checkAndSyncUser({ id: 'usr-sarah', email: 'sarah@dailydose.local', displayName: 'Sarah' }, 'SandiHrg1!');

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ hrgSub: 'kc-sama' }) }));
  });

  it('akun HR Group baru tidak diklaim emailnya terverifikasi', async () => {
    let body: Record<string, unknown> | null = null;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) return json({ access_token: 'tok', expires_in: 60 });
      if (url.endsWith('/admin/realms/hrgroup/users') && init?.method === 'POST') {
        body = JSON.parse(String(init.body));
        return new Response(null, { status: 201, headers: { Location: 'http://x/users/kc-baru' } });
      }
      if (url.includes('/users?')) return json([]);
      if (url.includes('/clients?clientId=')) return json([{ id: 'cl', clientId: 'dailydose' }]);
      if (url.endsWith('/roles/member')) return json({ id: 'r', name: 'member' });
      return new Response(null, { status: 204 });
    }) as never;
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
    } as never);

    await svc.checkAndSyncUser({ id: 'usr-baru', email: 'baru@dailydose.local', displayName: 'Baru' }, 'Sandi123!');

    expect(body).toEqual(expect.objectContaining({ emailVerified: false }));
  });

  it('fallback login HR Group tidak dicoba untuk akun yang belum tertaut', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as never;
    const svc = new KeycloakJitService({ akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null) } } as never);

    const out = await svc.verifyDirectGrantAndSync(
      { id: 'usr-lokal', username: 'budi', email: 'budi@dailydose.local', displayName: 'Budi' },
      'sandi-budi-hrg',
    );

    expect(out).toBe('unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login HR Group tidak mengambil alih akun lokal dengan email/username sama yang belum tertaut', async () => {
    const token = `${encode({ alg: 'RS256' })}.${encode({
      sub: 'kc-lain',
      email: 'owner@dailydose.local',
      preferred_username: 'owner',
      resource_access: { dailydose: { roles: ['member'] } },
    })}.sig`;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) {
        const gt = new URLSearchParams(String(init?.body || '')).get('grant_type');
        return json({ access_token: gt === 'password' ? token : 'sa', expires_in: 60 });
      }
      return json({ id: 'kc-lain', enabled: true });
    }) as never;
    const update = jest.fn();
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      user: { findFirst: jest.fn().mockResolvedValue({ id: 'usr-owner' }), findUnique: jest.fn(), update, create: jest.fn() },
    } as never);

    const out = await svc.provisionFromKeycloak('owner', 'sandi-hrg-orang-lain');

    expect(out.status).toBe('invalid');
    expect(update).not.toHaveBeenCalled();
  });

  it('provisionFromKeycloak tidak menyimpan email yang belum terverifikasi saat membuat akun baru', async () => {
    const token = `${encode({ alg: 'RS256' })}.${encode({
      sub: 'kc-unverified',
      email: 'palsu@hrgroup.local',
      email_verified: false,
      preferred_username: 'user_unverified',
      resource_access: { dailydose: { roles: ['member'] } },
    })}.sig`;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) {
        const gt = new URLSearchParams(String(init?.body || '')).get('grant_type');
        return json({ access_token: gt === 'password' ? token : 'sa', expires_in: 60 });
      }
      return json({ id: 'kc-unverified', enabled: true, emailVerified: false });
    }) as never;
    const create = jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'usr-baru-unv',
      ...data,
    }));
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      user: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), update: jest.fn(), create },
    } as never);

    const out = await svc.provisionFromKeycloak('user_unverified', 'SandiValid1!');

    expect(out.status).toBe('ok');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: null, username: 'user_unverified', role: 'CUSTOMER' }),
      }),
    );
  });

  it('provisionFromKeycloak menyimpan email yang sudah terverifikasi bila belum dipakai akun lain', async () => {
    const token = `${encode({ alg: 'RS256' })}.${encode({
      sub: 'kc-verified',
      email: 'sah@hrgroup.local',
      email_verified: true,
      preferred_username: 'user_verified',
      resource_access: { dailydose: { roles: ['member'] } },
    })}.sig`;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) {
        const gt = new URLSearchParams(String(init?.body || '')).get('grant_type');
        return json({ access_token: gt === 'password' ? token : 'sa', expires_in: 60 });
      }
      return json({ id: 'kc-verified', enabled: true, emailVerified: true });
    }) as never;
    const create = jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'usr-baru-ver',
      ...data,
    }));
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      user: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), update: jest.fn(), create },
    } as never);

    const out = await svc.provisionFromKeycloak('user_verified', 'SandiValid1!');

    expect(out.status).toBe('ok');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'sah@hrgroup.local', username: 'user_verified', role: 'CUSTOMER' }),
      }),
    );
  });

  it('sandi baru gagal dikirim ke HR Group: tautan diputus agar sandi lama tidak berlaku', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) return json({ access_token: 'sa', expires_in: 60 });
      return new Response(null, { status: 500 });
    }) as never;
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue({ userId: 'usr-1', hrgSub: 'kc-1' }), deleteMany },
    } as never);

    await svc.samakanSandiTertaut('usr-1', 'SandiBaru1!');

    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'usr-1' } });
  });

  it('sandi baru terkirim ke HR Group: tautan tetap', async () => {
    let putBody = '';
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/protocol/openid-connect/token')) return json({ access_token: 'sa', expires_in: 60 });
      if (url.endsWith('/users/kc-1/reset-password') && init?.method === 'PUT') putBody = String(init.body);
      return new Response(null, { status: 204 });
    }) as never;
    const deleteMany = jest.fn();
    const svc = new KeycloakJitService({
      akunGrupTautan: { findFirst: jest.fn().mockResolvedValue({ userId: 'usr-1', hrgSub: 'kc-1' }), deleteMany },
    } as never);

    await svc.samakanSandiTertaut('usr-1', 'SandiBaru1!');

    expect(JSON.parse(putBody)).toEqual(expect.objectContaining({ value: 'SandiBaru1!' }));
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
