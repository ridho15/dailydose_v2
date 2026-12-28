import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { hashPassword, normalizeEmail } from './credential-security';
import { newId } from './security';

interface TokenCache {
  accessToken: string;
  expiresAt: number;
}

export interface UserToMigrate {
  id: string;
  email?: string | null;
  phone?: string | null;
  username?: string | null;
  displayName: string;
  preferredBranchId?: string | null;
  role?: string;
}

type GrantResult = 'ok' | 'invalid_grant' | 'error';
export type JitSyncStatus = 'ok' | 'blocked' | 'deferred';

@Injectable()
export class KeycloakJitService {
  private readonly logger = new Logger(KeycloakJitService.name);
  private tokenCache: TokenCache | null = null;
  private clientMetaCache: { uuid: string; rolesByName: Record<string, { id: string; name: string }> } | null = null;

  constructor(private readonly db: PrismaService) {}

  private get issuerRaw(): string {
    return (process.env.HRG_ISSUER || process.env.KEYCLOAK_BASE_URL || 'http://localhost:8080/realms/hrgroup').trim();
  }

  private get baseUrl(): string {
    return this.issuerRaw.replace(/\/realms\/.*$/u, '').replace(/\/+$/u, '');
  }

  private get realm(): string {
    const match = this.issuerRaw.match(/\/realms\/([^/]+)/u);
    return match?.[1] || process.env.KEYCLOAK_REALM || 'hrgroup';
  }

  private get clientId(): string {
    return process.env.HRG_CLIENT_ID || 'dailydose';
  }

  private get clientSecret(): string {
    return process.env.HRG_CLIENT_SECRET?.trim() || '';
  }

  /**
   * Mendapatkan Service Account Token (client_credentials) memakai HRG_CLIENT_ID & HRG_CLIENT_SECRET.
   */
  private async getServiceToken(): Promise<string | null> {
    if (!this.clientSecret) {
      this.logger.warn('[KeycloakJIT] HRG_CLIENT_SECRET belum diisi; sinkronisasi dilewati.');
      return null;
    }

    const now = Date.now();
    if (this.tokenCache && this.tokenCache.expiresAt > now + 10_000) {
      return this.tokenCache.accessToken;
    }

    try {
      const response = await fetch(`${this.baseUrl}/realms/${this.realm}/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'client_credentials',
        }).toString(),
        signal: AbortSignal.timeout(4000),
      });

      if (!response.ok) {
        this.logger.warn(`Gagal otentikasi Service Account Keycloak (HTTP ${response.status})`);
        return null;
      }

      const data = (await response.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) return null;

      this.tokenCache = {
        accessToken: data.access_token,
        expiresAt: now + (data.expires_in ?? 60) * 1000,
      };

      return data.access_token;
    } catch (err) {
      this.logger.warn(`Koneksi Service Account Keycloak gagal: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Membuka sesi aktif dan mencatat event LOGIN di Keycloak via Direct Access Grants.
   */
  private async triggerDirectGrantSession(username: string, plainPassword: string): Promise<GrantResult> {
    if (!this.clientSecret) {
      this.logger.warn('[KeycloakJIT] HRG_CLIENT_SECRET belum diisi; sesi OIDC tidak dibuat.');
      return 'error';
    }

    try {
      const resp = await fetch(`${this.baseUrl}/realms/${this.realm}/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'password',
          username,
          password: plainPassword,
          scope: 'openid profile email',
        }).toString(),
        signal: AbortSignal.timeout(4000),
      });

      if (resp.ok) {
        this.logger.log(`[KeycloakJIT] Sesi OIDC aktif berhasil dibuat di Keycloak untuk user: ${username}`);
        return 'ok';
      }

      const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
      if ((resp.status === 400 || resp.status === 401) && errBody.error === 'invalid_grant') {
        return 'invalid_grant';
      }

      this.logger.warn(`[KeycloakJIT] Direct grant session status: HTTP ${resp.status} (${errBody.error || 'unknown'})`);
      return 'error';
    } catch (err) {
      this.logger.warn(`[KeycloakJIT] Direct grant deferred: ${(err as Error).message}`);
      return 'error';
    }
  }

  /**
   * Memulihkan sesi bila username/password di Keycloak tidak sinkron dengan login lokal terbaru.
   */
  private async recoverSessionBySub(hrgSub: string, plainPassword: string): Promise<boolean> {
    const token = await this.getServiceToken();
    if (!token) return false;

    const userRes = await fetch(
      `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(hrgSub)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
    );
    if (!userRes.ok) return false;

    const kcUser = (await userRes.json()) as { username?: string; email?: string };
    const realUsername = (kcUser.username || kcUser.email || '').trim();
    if (!realUsername) return false;

    const resetRes = await fetch(
      `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(hrgSub)}/reset-password`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'password', value: plainPassword, temporary: false }),
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!resetRes.ok) return false;

    return (await this.triggerDirectGrantSession(realUsername, plainPassword)) === 'ok';
  }

  private resolveTargetRoleName(localRole?: string): string {
    const r = (localRole || '').trim().toUpperCase();
    switch (r) {
      case 'SUPER_OWNER':
      case 'SUPERADMIN':
        return 'super-owner';
      case 'OWNER':
        return 'owner';
      case 'MANAGER':
        return 'studio-manager';
      case 'ADMIN':
        return 'admin';
      case 'FINANCE':
        return 'finance';
      case 'INSTRUCTOR':
      case 'COACH':
        return 'instructor';
      default:
        return 'member';
    }
  }

  private async resolveClientMeta(
    token: string,
    roleName = 'member',
  ): Promise<{ uuid: string; targetRole: { id: string; name: string } | null } | null> {
    if (!this.clientMetaCache) {
      try {
        const cRes = await fetch(
          `${this.baseUrl}/admin/realms/${this.realm}/clients?clientId=${encodeURIComponent(this.clientId)}&exact=true`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
        );
        if (!cRes.ok) return null;
        const clients = (await cRes.json()) as Array<{ id: string }>;
        const uuid = clients?.[0]?.id;
        if (!uuid) return null;
        this.clientMetaCache = { uuid, rolesByName: {} };
      } catch {
        return null;
      }
    }

    const uuid = this.clientMetaCache.uuid;
    if (!(roleName in this.clientMetaCache.rolesByName)) {
      try {
        const rRes = await fetch(
          `${this.baseUrl}/admin/realms/${this.realm}/clients/${uuid}/roles/${encodeURIComponent(roleName)}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
        );
        if (rRes.ok) {
          const role = (await rRes.json()) as { id?: string; name?: string };
          if (role?.id && role?.name) {
            this.clientMetaCache.rolesByName[roleName] = { id: role.id, name: role.name };
          }
        }
      } catch {
        // fallback below
      }
    }

    let targetRole = this.clientMetaCache.rolesByName[roleName] || null;
    if (!targetRole && ['super-owner', 'owner', 'admin', 'finance'].includes(roleName)) {
      return this.resolveClientMeta(token, 'studio-manager');
    }
    if (!targetRole && roleName !== 'member') {
      return this.resolveClientMeta(token, 'member');
    }
    return { uuid, targetRole };
  }

  private async ensureAppMemberRole(token: string, keycloakUserId: string, localRole?: string): Promise<void> {
    const meta = await this.resolveClientMeta(token, this.resolveTargetRoleName(localRole));
    if (!meta?.targetRole) return;
    await fetch(
      `${this.baseUrl}/admin/realms/${this.realm}/users/${keycloakUserId}/role-mappings/clients/${meta.uuid}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify([meta.targetRole]),
        signal: AbortSignal.timeout(4000),
      },
    ).catch(() => {});
  }

  private async checkKeycloakAccess(
    token: string,
    keycloakUserId: string,
  ): Promise<'allowed' | 'blocked' | 'unknown'> {
    try {
      const userRes = await fetch(
        `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(keycloakUserId)}`,
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
      );
      if (userRes.ok) {
        const u = (await userRes.json()) as { enabled?: boolean };
        if (u?.enabled === false) return 'blocked';
      } else if (userRes.status === 404) {
        return 'unknown';
      }

      const meta = await this.resolveClientMeta(token);
      if (!meta) return 'unknown';

      const roleRes = await fetch(
        `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(keycloakUserId)}/role-mappings/clients/${meta.uuid}`,
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
      );
      if (!roleRes.ok) return 'unknown';
      const roles = (await roleRes.json()) as Array<{ id: string; name: string }>;
      return Array.isArray(roles) && roles.length > 0 ? 'allowed' : 'blocked';
    } catch {
      return 'unknown';
    }
  }

  /**
   * Sinkronisasi dua arah (Opsi B):
   * - User baru: buat/temukan di Keycloak + assign role 'member' pada client aplikasi + buka sesi OIDC.
   * - User tertaut: cek status enabled & akses client di Keycloak ('blocked' jika dinonaktifkan/dicabut).
   */
  async checkAndSyncUser(user: UserToMigrate, plainPassword: string | null): Promise<JitSyncStatus> {
    try {
      const cleanUsername = (user.username || user.email || user.phone || `dd_${user.id.slice(0, 8)}`)
        .trim()
        .toLowerCase();

      const existingLink = await this.db.akunGrupTautan.findFirst({
        where: { userId: user.id },
      });

      if (existingLink) {
        const token = await this.getServiceToken();
        if (token) {
          const access = await this.checkKeycloakAccess(token, existingLink.hrgSub);
          if (access === 'blocked') {
            this.logger.warn(`[KeycloakJIT] Akses ditolak untuk user ${user.id} (dinonaktifkan/dicabut di HR Group)`);
            return 'blocked';
          }
        }

        if (!plainPassword) {
          return token ? 'ok' : 'deferred';
        }

        const result = await this.triggerDirectGrantSession(cleanUsername, plainPassword);
        if (result === 'ok') return 'ok';
        if (result === 'invalid_grant') {
          return (await this.recoverSessionBySub(existingLink.hrgSub, plainPassword)) ? 'ok' : 'deferred';
        }
        return 'deferred';
      }

      const token = await this.getServiceToken();
      if (!token) {
        this.logger.warn(`Keycloak JIT tertunda untuk user ${user.id}: Service token tidak tersedia`);
        return 'deferred';
      }

      let keycloakUserId: string | null = null;
      let resolvedUsername = cleanUsername;

      if (user.email) {
        const searchRes = await fetch(
          `${this.baseUrl}/admin/realms/${this.realm}/users?email=${encodeURIComponent(user.email)}&exact=true`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
        );
        if (searchRes.ok) {
          const list = (await searchRes.json()) as Array<{ id: string; username?: string }>;
          if (list?.[0]) {
            keycloakUserId = list[0].id;
            if (list[0].username) resolvedUsername = list[0].username;
          }
        }
      }

      if (!keycloakUserId && cleanUsername) {
        const userRes = await fetch(
          `${this.baseUrl}/admin/realms/${this.realm}/users?username=${encodeURIComponent(cleanUsername)}&exact=true`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
        );
        if (userRes.ok) {
          const list = (await userRes.json()) as Array<{ id: string; username?: string }>;
          if (list?.[0]) {
            keycloakUserId = list[0].id;
            if (list[0].username) resolvedUsername = list[0].username;
          }
        }
      }

      if (keycloakUserId) {
        // Akun HR Group yang sudah ada tetapi belum tertaut: email/username Daily Dose belum tentu milik orang
        // yang sama (pendaftaran tidak memverifikasi email). Tautkan hanya bila orang ini membuktikan
        // kepemilikan dengan kata sandi HR Group-nya sendiri; kata sandi HR Group tidak pernah ditimpa.
        if (!plainPassword || (await this.triggerDirectGrantSession(resolvedUsername, plainPassword)) !== 'ok') {
          this.logger.warn(
            `[KeycloakJIT] User ${user.id} cocok dengan akun HR Group yang belum tertaut; tidak ditautkan tanpa bukti kata sandi HR Group.`,
          );
          return 'deferred';
        }
      } else {
        const parts = (user.displayName || 'Member').trim().split(/\s+/u);
        const firstName = parts[0] || 'Member';
        const lastName = parts.slice(1).join(' ') || '';

        const createRes = await fetch(`${this.baseUrl}/admin/realms/${this.realm}/users`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: cleanUsername,
            email: user.email || undefined,
            firstName,
            lastName: lastName || undefined,
            enabled: true,
            // Email Daily Dose tidak diverifikasi saat pendaftaran; jangan klaim terverifikasi ke aplikasi lain.
            emailVerified: false,
            ...(plainPassword
              ? { credentials: [{ type: 'password', value: plainPassword, temporary: false }] }
              : {}),
            attributes: {
              source_app: ['dailydose'],
              dailydose_user_id: [user.id],
              branch: user.preferredBranchId ? [user.preferredBranchId] : [],
              phone: user.phone ? [user.phone] : [],
            },
          }),
          signal: AbortSignal.timeout(4000),
        });

        if (!createRes.ok && createRes.status !== 409) {
          this.logger.warn(`Gagal membuat user di Keycloak (HTTP ${createRes.status})`);
          return 'deferred';
        }

        const locationHeader = createRes.headers.get('Location');
        if (locationHeader) {
          keycloakUserId = locationHeader.split('/').pop() || null;
        }

        if (!keycloakUserId) {
          const reSearch = await fetch(
            `${this.baseUrl}/admin/realms/${this.realm}/users?username=${encodeURIComponent(cleanUsername)}&exact=true`,
            { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
          );
          if (reSearch.ok) {
            const reList = (await reSearch.json()) as Array<{ id: string }>;
            if (reList?.[0]) keycloakUserId = reList[0].id;
          }
        }
      }

      if (keycloakUserId) {
        await this.ensureAppMemberRole(token, keycloakUserId, user.role);
        try {
          await this.db.akunGrupTautan.create({
            data: {
              id: newId(),
              hrgSub: keycloakUserId,
              userId: user.id,
            },
          });
          this.logger.log(
            `[KeycloakJIT] Akun ${user.email || user.username || user.id} berhasil dimigrasikan ke Keycloak (sub: ${keycloakUserId})`,
          );
          if (plainPassword) {
            await this.triggerDirectGrantSession(resolvedUsername, plainPassword);
          }
          return 'ok';
        } catch (dbErr: any) {
          if (dbErr?.code === 'P2002') {
            if (plainPassword) {
              await this.triggerDirectGrantSession(resolvedUsername, plainPassword);
            }
            return 'ok';
          }
          this.logger.warn(`Gagal menyimpan tautan lokal: ${dbErr.message}`);
        }
      }

      return 'deferred';
    } catch (err: any) {
      this.logger.warn(`Keycloak JIT deferred untuk user ${user.id}: ${err.message}`);
      return 'deferred';
    }
  }

  /**
   * Setelah kata sandi Daily Dose diganti (ganti sendiri, lupa sandi, atau reset oleh admin): samakan di HR Group.
   * Bila gagal, tautan diputus supaya kata sandi lama yang masih tersimpan di HR Group tidak bisa membuka akun
   * ini lewat fallback login. Tautan terbentuk lagi saat orang itu login HR Group atau memakai sandi yang sama.
   */
  async samakanSandiTertaut(userId: string, plainPassword: string): Promise<void> {
    if (!this.clientSecret) return;
    try {
      const link = await this.db.akunGrupTautan.findFirst({ where: { userId } });
      if (!link) return;
      const token = await this.getServiceToken();
      const res = token
        ? await fetch(`${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(link.hrgSub)}/reset-password`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'password', value: plainPassword, temporary: false }),
            signal: AbortSignal.timeout(4000),
          }).catch(() => null)
        : null;
      if (res?.ok) return;
      await this.db.akunGrupTautan.deleteMany({ where: { userId } });
      this.logger.warn(`[KeycloakJIT] Sandi HR Group user ${userId} gagal disamakan; tautan diputus.`);
    } catch (err) {
      this.logger.warn(`[KeycloakJIT] Gagal menyamakan sandi HR Group user ${userId}: ${(err as Error).message}`);
      await this.db.akunGrupTautan.deleteMany({ where: { userId } }).catch(() => undefined);
    }
  }

  async revokeLocalSessions(hrgSub: string | null, all: boolean): Promise<number> {
    if (all) {
      const res = await this.db.userSession.updateMany({
        where: { revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'HRG_GLOBAL_LOGOUT' },
      });
      return res.count;
    }
    if (!hrgSub) return 0;
    const link = await this.db.akunGrupTautan.findFirst({ where: { hrgSub } });
    if (!link) return 0;
    const res = await this.db.userSession.updateMany({
      where: { userId: link.userId, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: 'HRG_SESSION_REVOKED' },
    });
    return res.count;
  }

  async migrateUserJit(user: UserToMigrate, plainPassword: string): Promise<boolean> {
    return (await this.checkAndSyncUser(user, plainPassword)) === 'ok';
  }

  /**
   * Fallback verifikasi langsung ke Keycloak saat hash lokal kosong atau usang
   * (misalnya pasca-reset password dari portal HRD/Keycloak).
   */
  async verifyDirectGrantAndSync(
    user: UserToMigrate,
    plainPassword: string,
  ): Promise<'verified' | 'invalid' | 'blocked' | 'unavailable'> {
    if (!this.clientSecret || !plainPassword) {
      return 'unavailable';
    }

    try {
      const existingLink = await this.db.akunGrupTautan.findFirst({
        where: { userId: user.id },
      });

      // Hanya akun yang sudah tertaut, dan hanya terhadap identitas HR Group tautannya. Mencoba username/email
      // lokal ke Keycloak bisa mengenai orang lain dengan username sama dan menyerahkan akun lokal kepadanya.
      if (!existingLink) return 'unavailable';
      const candidates = new Set<string>();

      {
        const token = await this.getServiceToken();
        if (token) {
          const access = await this.checkKeycloakAccess(token, existingLink.hrgSub);
          if (access === 'blocked') {
            return 'blocked';
          }
          const userRes = await fetch(
            `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(existingLink.hrgSub)}`,
            { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
          ).catch(() => null);
          if (userRes?.ok) {
            const kcUser = (await userRes.json()) as { username?: string; email?: string };
            if (kcUser.username?.trim()) candidates.add(kcUser.username.trim().toLowerCase());
            if (kcUser.email?.trim()) candidates.add(kcUser.email.trim().toLowerCase());
          }
        }
      }

      if (candidates.size === 0) {
        return 'unavailable';
      }

      let sawInvalid = false;
      for (const candidate of candidates) {
        const grant = await this.triggerDirectGrantSession(candidate, plainPassword);
        if (grant === 'ok') {
          return 'verified';
        }
        if (grant === 'invalid_grant') {
          sawInvalid = true;
        }
      }

      return sawInvalid ? 'invalid' : 'unavailable';
    } catch (err) {
      this.logger.warn(`[KeycloakJIT] Fallback direct grant gagal: ${(err as Error).message}`);
      return 'unavailable';
    }
  }

  private decodeJwtPayload(jwt?: string): Record<string, any> | null {
    if (!jwt) return null;
    try {
      const parts = jwt.split('.');
      if (parts.length < 2 || !parts[1]) return null;
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, any>;
    } catch {
      return null;
    }
  }

  /**
   * JIT Auto-Provisioning saat login password: bila akun belum ada di DB Daily Dose
   * namun valid di Keycloak dan memiliki role pada client `dailydose`, buat/tautkan otomatis.
   */
  async provisionFromKeycloak(
    identifier: string,
    plainPassword: string,
  ): Promise<{ status: 'ok'; user: any } | { status: 'invalid' | 'blocked' | 'unavailable' }> {
    if (!this.clientSecret || !plainPassword || !identifier.trim()) {
      return { status: 'unavailable' };
    }

    try {
      const resp = await fetch(`${this.baseUrl}/realms/${this.realm}/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'password',
          username: identifier.trim(),
          password: plainPassword,
          scope: 'openid profile email',
        }).toString(),
        signal: AbortSignal.timeout(4000),
      });

      if (!resp.ok) {
        const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
        if ((resp.status === 400 || resp.status === 401) && errBody.error === 'invalid_grant') {
          return { status: 'invalid' };
        }
        return { status: 'unavailable' };
      }

      const tokens = (await resp.json()) as { access_token?: string; id_token?: string };
      const accessClaims = this.decodeJwtPayload(tokens.access_token);
      const idClaims = this.decodeJwtPayload(tokens.id_token);
      const claims = { ...(idClaims ?? {}), ...(accessClaims ?? {}) };
      const sub = typeof claims.sub === 'string' ? claims.sub : '';
      if (!sub) return { status: 'unavailable' };

      let clientRoles: string[] = Array.isArray(accessClaims?.resource_access?.[this.clientId]?.roles)
        ? accessClaims.resource_access[this.clientId].roles.filter((r: unknown): r is string => typeof r === 'string')
        : [];
      let email = typeof claims.email === 'string' && claims.email.trim() ? normalizeEmail(claims.email) : null;
      let username =
        typeof claims.preferred_username === 'string' && claims.preferred_username.trim()
          ? claims.preferred_username.trim().toLowerCase()
          : null;
      let displayName =
        typeof claims.name === 'string' && claims.name.trim()
          ? claims.name.trim()
          : username || email?.split('@')[0] || 'Pengguna HR Group';

      const serviceToken = await this.getServiceToken();
      if (serviceToken) {
        const kcUserRes = await fetch(
          `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(sub)}`,
          { headers: { Authorization: `Bearer ${serviceToken}` }, signal: AbortSignal.timeout(4000) },
        ).catch(() => null);

        if (kcUserRes?.ok) {
          const kcUser = (await kcUserRes.json()) as {
            enabled?: boolean;
            email?: string;
            username?: string;
            firstName?: string;
            lastName?: string;
            attributes?: Record<string, string[]>;
          };
          if (kcUser.enabled === false) {
            return { status: 'blocked' };
          }
          if (!email && kcUser.email?.trim()) email = normalizeEmail(kcUser.email);
          if (!username && kcUser.username?.trim()) username = kcUser.username.trim().toLowerCase();
          const fullName = [kcUser.firstName, kcUser.lastName].filter(Boolean).join(' ').trim();
          if (fullName) displayName = fullName;
        }

        if (clientRoles.length === 0) {
          const meta = await this.resolveClientMeta(serviceToken);
          if (meta) {
            const roleRes = await fetch(
              `${this.baseUrl}/admin/realms/${this.realm}/users/${encodeURIComponent(sub)}/role-mappings/clients/${meta.uuid}`,
              { headers: { Authorization: `Bearer ${serviceToken}` }, signal: AbortSignal.timeout(4000) },
            ).catch(() => null);
            if (roleRes?.ok) {
              const roleList = (await roleRes.json()) as Array<{ name?: string }>;
              clientRoles = roleList.map((r) => r.name).filter((n): n is string => typeof n === 'string');
            }
          }
        }
      }

      if (clientRoles.length === 0) {
        this.logger.warn(`[KeycloakJIT] User ${sub} tidak memiliki role pada client ${this.clientId}; akses ditolak.`);
        return { status: 'blocked' };
      }

      const emailTerverifikasi = claims.email_verified === true;
      const freshHash = await hashPassword(plainPassword);

      // Cari apakah akun sudah ada berdasarkan sub tautan, email, atau username
      let localUser: any = null;
      const existingLink = this.db.akunGrupTautan?.findFirst
        ? await this.db.akunGrupTautan.findFirst({ where: { hrgSub: sub } })
        : null;
      if (existingLink && this.db.user?.findUnique) {
        localUser = await this.db.user.findUnique({ where: { id: existingLink.userId } });
      }
      if (!localUser && (email || username) && this.db.user?.findFirst) {
        // Akun lokal dengan email/username sama tetapi belum tertaut tidak diambil alih: bisa milik orang lain
        // (email HR Group belum tentu terverifikasi, username bisa kebetulan sama). Penautan lewat login HR Group.
        const or: Record<string, unknown>[] = [];
        if (email) or.push({ email });
        if (username) or.push({ username });
        const bentrok = await this.db.user.findFirst({ where: { OR: or }, select: { id: true } });
        if (bentrok) {
          this.logger.warn(`[KeycloakJIT] Akun HR Group ${sub} cocok dengan akun lokal yang belum tertaut; tidak diambil alih.`);
          return { status: 'invalid' };
        }
      }

      if (localUser) {
        if (localUser.status !== 'ACTIVE') {
          return { status: 'blocked' };
        }
        localUser = await this.db.user.update({
          where: { id: localUser.id },
          data: {
            passwordHash: freshHash,
            ...(!localUser.email && email && emailTerverifikasi ? { email } : {}),
            ...(!localUser.username && username ? { username } : {}),
          },
        });
      } else {
        const emailFree =
          Boolean(email) && emailTerverifikasi && this.db.user?.findFirst
            ? !(await this.db.user.findFirst({ where: { email }, select: { id: true } }))
            : Boolean(email && emailTerverifikasi);
        const usernameFree = username && this.db.user?.findFirst
          ? !(await this.db.user.findFirst({ where: { username }, select: { id: true } }))
          : Boolean(username);

        localUser = await this.db.user.create({
          data: {
            id: newId(),
            displayName: displayName.slice(0, 128),
            email: emailFree ? email : null,
            username: usernameFree ? username : null,
            // Peran dan cabang staf hanya diatur di Daily Dose (menu Pengguna), sama dengan login HR Group:
            // akun yang dibuat otomatis selalu member.
            role: 'CUSTOMER' as any,
            status: 'ACTIVE',
            preferredBranchId: null,
            passwordHash: freshHash,
          },
        });
        this.logger.log(`[KeycloakJIT] Akun ${email || username || localUser.id} (CUSTOMER) dibuat otomatis dari Keycloak.`);
      }

      if (this.db.akunGrupTautan?.findFirst && this.db.akunGrupTautan?.create) {
        const linked = await this.db.akunGrupTautan.findFirst({ where: { userId: localUser.id } });
        if (!linked) {
          await this.db.akunGrupTautan
            .create({ data: { id: newId(), hrgSub: sub, userId: localUser.id } })
            .catch(() => {});
        }
      }

      return { status: 'ok', user: localUser };
    } catch (err) {
      this.logger.warn(`[KeycloakJIT] Auto-provision Keycloak gagal: ${(err as Error).message}`);
      return { status: 'unavailable' };
    }
  }
}
