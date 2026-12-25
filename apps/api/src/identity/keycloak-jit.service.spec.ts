import { KeycloakJitService } from './keycloak-jit.service';

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('KeycloakJitService (DailyDose - HRG_* Service Account)', () => {
  const originalFetch = globalThis.fetch;
  const mutableEnv = process.env as Record<string, string | undefined>;
  const savedEnv = {
    HRG_ISSUER: mutableEnv.HRG_ISSUER,
    HRG_CLIENT_ID: mutableEnv.HRG_CLIENT_ID,
    HRG_CLIENT_SECRET: mutableEnv.HRG_CLIENT_SECRET,
    KEYCLOAK_ADMIN_USER: mutableEnv.KEYCLOAK_ADMIN_USER,
    KEYCLOAK_ADMIN_PASSWORD: mutableEnv.KEYCLOAK_ADMIN_PASSWORD,
  };

  beforeEach(() => {
    delete mutableEnv.KEYCLOAK_ADMIN_USER;
    delete mutableEnv.KEYCLOAK_ADMIN_PASSWORD;
    mutableEnv.HRG_ISSUER = 'http://localhost:8080/realms/hrgroup';
    mutableEnv.HRG_CLIENT_ID = 'dailydose';
    mutableEnv.HRG_CLIENT_SECRET = 'dd_test_secret';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete mutableEnv[k];
      else mutableEnv[k] = v;
    }
  });

  it('migrates new user using client_credentials (HRG_* only) and opens active OIDC session', async () => {
    const db = {
      akunGrupTautan: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'lnk-dd-1' }),
      },
    } as any;

    let memberRoleAssigned = false;
    const grants: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        const gt = params.get('grant_type') || '';
        grants.push(gt);
        return jsonRes({ access_token: gt === 'client_credentials' ? 'sa-tok' : 'oidc-tok', expires_in: 60 });
      }
      if (url.includes('/admin/realms/hrgroup/users?')) return jsonRes([]);
      if (url.includes('/admin/realms/hrgroup/clients?clientId=dailydose')) {
        return jsonRes([{ id: 'client-dd-uuid', clientId: 'dailydose' }]);
      }
      if (url.endsWith('/admin/realms/hrgroup/clients/client-dd-uuid/roles/member')) {
        return jsonRes({ id: 'role-dd-member', name: 'member' });
      }
      if (url.endsWith('/role-mappings/clients/client-dd-uuid') && init?.method === 'POST') {
        memberRoleAssigned = true;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/admin/realms/hrgroup/users') && init?.method === 'POST') {
        return new Response(null, {
          status: 201,
          headers: { Location: 'http://localhost:8080/admin/realms/hrgroup/users/kc-sub-dd-1' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    const ok = await svc.migrateUserJit(
      { id: 'usr-dd-1', email: 'sarah@dailydose.local', displayName: 'Sarah Wijaya' },
      'Pass123!',
    );

    expect(ok).toBe(true);
    expect(memberRoleAssigned).toBe(true);
    expect(grants).toEqual(['client_credentials', 'password']);
  });

  it('recovers from invalid_grant on existing link via Service Account reset-password', async () => {
    const db = {
      akunGrupTautan: {
        findFirst: jest.fn().mockResolvedValue({ id: 'link-2', userId: 'usr-dd-2', hrgSub: 'kc-sub-dd-2' }),
        create: jest.fn(),
      },
    } as any;

    let passwordAttempt = 0;
    let resetCalled = false;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        if (params.get('grant_type') === 'client_credentials') {
          return jsonRes({ access_token: 'sa-tok', expires_in: 60 });
        }
        passwordAttempt++;
        if (passwordAttempt === 1) return jsonRes({ error: 'invalid_grant' }, 401);
        return jsonRes({ access_token: 'oidc-recovered' });
      }
      if (url.endsWith('/admin/realms/hrgroup/users/kc-sub-dd-2') && (!init?.method || init.method === 'GET')) {
        return jsonRes({ id: 'kc-sub-dd-2', username: 'sarah.dd', enabled: true });
      }
      if (url.includes('/admin/realms/hrgroup/clients?clientId=dailydose')) {
        return jsonRes([{ id: 'client-dd-uuid', clientId: 'dailydose' }]);
      }
      if (url.endsWith('/admin/realms/hrgroup/clients/client-dd-uuid/roles/member')) {
        return jsonRes({ id: 'role-dd-member', name: 'member' });
      }
      if (url.endsWith('/users/kc-sub-dd-2/role-mappings/clients/client-dd-uuid')) {
        return jsonRes([{ id: 'role-dd-member', name: 'member' }]);
      }
      if (url.endsWith('/admin/realms/hrgroup/users/kc-sub-dd-2/reset-password') && init?.method === 'PUT') {
        resetCalled = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    const ok = await svc.migrateUserJit(
      { id: 'usr-dd-2', email: 'sarah@dailydose.local', displayName: 'Sarah Wijaya' },
      'PassBaru2026!',
    );

    expect(ok).toBe(true);
    expect(passwordAttempt).toBe(2);
    expect(resetCalled).toBe(true);
  });

  it('fails safely without throwing when HRG_CLIENT_SECRET is missing', async () => {
    delete mutableEnv.HRG_CLIENT_SECRET;
    const db = { akunGrupTautan: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() } } as any;
    const svc = new KeycloakJitService(db);
    await expect(
      svc.migrateUserJit({ id: 'usr-dd-3', email: 'x@dd.local', displayName: 'X' }, 'pw'),
    ).resolves.toBe(false);
  });

  it('returns blocked when user is disabled or app client role was revoked in Keycloak', async () => {
    const db = {
      akunGrupTautan: {
        findFirst: jest.fn().mockResolvedValue({ id: 'link-4', userId: 'usr-dd-4', hrgSub: 'kc-sub-dd-4' }),
        create: jest.fn(),
      },
    } as any;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        return jsonRes({ access_token: 'sa-tok', expires_in: 60 });
      }
      if (url.endsWith('/admin/realms/hrgroup/users/kc-sub-dd-4')) {
        return jsonRes({ id: 'kc-sub-dd-4', username: 'blocked.dd', enabled: true });
      }
      if (url.includes('/admin/realms/hrgroup/clients?clientId=dailydose')) {
        return jsonRes([{ id: 'client-dd-uuid', clientId: 'dailydose' }]);
      }
      if (url.endsWith('/admin/realms/hrgroup/clients/client-dd-uuid/roles/member')) {
        return jsonRes({ id: 'role-dd-member', name: 'member' });
      }
      if (url.endsWith('/users/kc-sub-dd-4/role-mappings/clients/client-dd-uuid')) {
        return jsonRes([]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    await expect(
      svc.checkAndSyncUser({ id: 'usr-dd-4', email: 'blocked@dd.local', displayName: 'Blocked' }, 'pw'),
    ).resolves.toBe('blocked');
  });

  it('maps SUPER_OWNER to super-owner client role and falls back to studio-manager when absent', async () => {
    const db = {
      akunGrupTautan: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'lnk-dd-so' }),
      },
    } as any;

    let assignedRole = '';
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        return jsonRes({ access_token: params.get('grant_type') === 'client_credentials' ? 'sa-tok' : 'oidc-tok' });
      }
      if (url.includes('/admin/realms/hrgroup/users?')) return jsonRes([]);
      if (url.includes('/admin/realms/hrgroup/clients?clientId=dailydose')) {
        return jsonRes([{ id: 'client-dd-uuid', clientId: 'dailydose' }]);
      }
      if (url.endsWith('/roles/super-owner')) {
        return new Response(null, { status: 404 });
      }
      if (url.endsWith('/roles/studio-manager')) {
        return jsonRes({ id: 'role-dd-mgr', name: 'studio-manager' });
      }
      if (url.endsWith('/role-mappings/clients/client-dd-uuid') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body));
        assignedRole = parsed?.[0]?.name || '';
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/admin/realms/hrgroup/users') && init?.method === 'POST') {
        return new Response(null, {
          status: 201,
          headers: { Location: 'http://localhost:8080/admin/realms/hrgroup/users/kc-sub-so' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    await expect(
      svc.migrateUserJit({ id: 'usr-so-1', email: 'owner@dailydose.local', displayName: 'Owner', role: 'SUPER_OWNER' }, 'Pass123!'),
    ).resolves.toBe(true);
    expect(assignedRole).toBe('studio-manager');
  });

  it('auto-provisions a member account (never staff) from Keycloak direct grant; role and branch stay in Daily Dose', async () => {
    const encode = (data: Record<string, unknown>) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
    const accessToken = `${encode({ alg: 'RS256' })}.${encode({
      sub: 'kc-sub-taryuni',
      email: 'taryuni@hrgroup.local',
      preferred_username: 'taryuni_untar',
      name: 'Taryuni Untar',
      email_verified: true,
      resource_access: {
        dailydose: { roles: ['admin'] },
      },
    })}.sig`;

    const createUserMock = jest.fn().mockImplementation(async ({ data }) => ({ ...data }));
    const createLinkMock = jest.fn().mockResolvedValue({ id: 'lnk-tar' });
    const db = {
      cabang: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'branch-untar', code: 'UNTAR', name: 'Daily Dose Untar Kampus 2' },
        ]),
      },
      akunGrupTautan: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: createLinkMock,
      },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: createUserMock,
      },
    } as any;

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        if (params.get('grant_type') === 'password') {
          return jsonRes({ access_token: accessToken });
        }
        return jsonRes({ access_token: 'sa-tok', expires_in: 60 });
      }
      if (url.endsWith('/admin/realms/hrgroup/users/kc-sub-taryuni')) {
        return jsonRes({
          id: 'kc-sub-taryuni',
          enabled: true,
          email: 'taryuni@hrgroup.local',
          username: 'taryuni_untar',
          firstName: 'Taryuni',
          lastName: 'Untar',
          attributes: { unit_codes: ['UNTAR'] },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    const out = await svc.provisionFromKeycloak('taryuni@hrgroup.local', '12345678');
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.user.email).toBe('taryuni@hrgroup.local');
      expect(out.user.username).toBe('taryuni_untar');
      expect(out.user.role).toBe('CUSTOMER');
      expect(out.user.preferredBranchId).toBeNull();
      expect(out.user.passwordHash).toMatch(/^\$argon2id\$/u);
    }
    expect(createLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ hrgSub: 'kc-sub-taryuni' }) }),
    );
  });

  it('blocks auto-provisioning when Keycloak user has no role on dailydose client', async () => {
    const encode = (data: Record<string, unknown>) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
    const accessToken = `${encode({ alg: 'RS256' })}.${encode({
      sub: 'kc-sub-other',
      email: 'other@hrgroup.local',
      resource_access: { limitless: { roles: ['trainer'] } },
    })}.sig`;

    const db = { user: { create: jest.fn() } } as any;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/realms/hrgroup/protocol/openid-connect/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        return jsonRes({ access_token: params.get('grant_type') === 'password' ? accessToken : 'sa-tok' });
      }
      if (url.endsWith('/admin/realms/hrgroup/users/kc-sub-other')) {
        return jsonRes({ id: 'kc-sub-other', enabled: true });
      }
      if (url.includes('/admin/realms/hrgroup/clients?clientId=dailydose')) {
        return jsonRes([{ id: 'client-dd-uuid', clientId: 'dailydose' }]);
      }
      if (url.endsWith('/roles/member')) {
        return jsonRes({ id: 'r-m', name: 'member' });
      }
      if (url.endsWith('/users/kc-sub-other/role-mappings/clients/client-dd-uuid')) {
        return jsonRes([]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as any;

    const svc = new KeycloakJitService(db);
    await expect(svc.provisionFromKeycloak('other@hrgroup.local', '12345678')).resolves.toEqual({ status: 'blocked' });
    expect(db.user.create).not.toHaveBeenCalled();
  });
});
