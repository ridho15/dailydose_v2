import { bacaOpsional } from '../foundation/tabel-opsional';
import { TABEL_PREFERENSI_BAHASA, bahasaValid } from '../bahasa/bahasa';
import { nomorWajib, perluLengkapiNomor } from './nomor-wajib';
import { catatPersetujuan, sudahSetujuVersiIni, VERSI_SYARAT, wajibSetuju } from './persetujuan-syarat';
import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { phoneVariants } from './hr-group';
import { KeycloakJitService } from './keycloak-jit.service';

function normalizeIndonesianPhone(raw: string): string {
  const compact = raw.replace(/[\s().-]/gu, '');
  if (compact.startsWith('0')) return `+62${compact.slice(1)}`;
  if (compact.startsWith('62')) return `+${compact}`;
  return compact;
}
export type SessionChannel = 'WEB' | 'MOBILE' | string;
import { PrismaService } from '../database/prisma.service';
import { alasanPenolakanSelfie, statusSelfie } from './verifikasi-selfie';
import { AuditService } from '../foundation/audit.service';
import { versiFoto } from './foto-profil.service';
import { IdempotencyService } from '../foundation/idempotency.service';
import { RuntimeConfigService } from '../configuration/runtime-config.service';
import { PRIVATE_FILE_STORAGE, type PrivateFileStorage } from './private-file-storage';
import {
  ConfigGatedGoogleProvider,
} from './provider-adapters';
import { RateLimitService } from './rate-limit.service';
import { PolicyService } from './policy.service';
import type { CapabilityGrant } from './policy.service';
import type { ApplicationRole } from './role-capabilities';
import { QueuedPasswordEmailProvider } from './email-provider';
import {
  canonicalEmailHash,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  passwordHashNeedsUpgrade,
  verifyPassword,
} from './credential-security';
import {
  ApiProblem,
  configurationRequired,
  digest,
  newId,
  opaqueToken,
  syntheticConfigSeconds,
} from './security';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { canonicalRole } from './role-aliases';
import { cabangPetugasCheckin } from './petugas-checkin';

export interface SessionPrincipal {
  sessionId: string;
  userId: string;
  roles: { role: ApplicationRole; branchId: string | null }[];
  capabilities: string[];
  branchIds: string[];
  capabilityGrants?: CapabilityGrant[];
  capabilityDenials?: Array<{ capability: string; branchId: string | null; sourceId: string }>;
  sessionExpiresAt?: Date;
  passwordChangeRequired?: boolean;
}

export function mapUserToEffectiveRoles(
  user: {
    role: string;
    preferredBranchId?: string | null;
    ownedBranches?: Array<{ branchId: string }>;
  },
  /** Cabang petugas check-in (lihat `cabangPetugasCheckin`); bila ada, peran lain diabaikan. */
  cabangPetugas: string | null = null,
): Array<{ role: ApplicationRole; branchId: string | null }> {
  if (cabangPetugas) return [{ role: 'CHECKIN_STAFF', branchId: cabangPetugas }];
  switch (canonicalRole(user.role)) {
    case 'SUPER_OWNER':
      return [{ role: 'SUPER_OWNER', branchId: null }];
    case 'FINANCE':
      // Finance dengan cabang = Finance cabang (hanya cabang itu, hanya baca); tanpa cabang = semua cabang.
      return [{ role: 'FINANCE', branchId: user.preferredBranchId ?? null }];
    case 'OWNER': {
      const owned = user.ownedBranches ?? [];
      if (owned.length > 0) {
        return owned.map((ob) => ({ role: 'OWNER' as ApplicationRole, branchId: ob.branchId }));
      }
      return [{ role: 'OWNER', branchId: user.preferredBranchId ?? null }];
    }
    case 'MANAGER':
      return [{ role: 'MANAGER', branchId: user.preferredBranchId ?? null }];
    case 'ADMIN':
      return [{ role: 'ADMIN', branchId: user.preferredBranchId ?? null }];
    case 'INSTRUCTOR':
      return [{ role: 'INSTRUCTOR', branchId: user.preferredBranchId ?? null }];
    case 'CUSTOMER':
    default:
      return [{ role: 'CUSTOMER', branchId: user.preferredBranchId ?? null }];
  }
}

/**
 * Batas sesi staf sejak login (bawaan 12 jam, satu hari kerja). Setelah itu staf wajib login lagi walau
 * browser belum ditutup. Bisa diubah lewat `AUTH_STAFF_SESSION_SECONDS`.
 */
export function batasSesiStafMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.AUTH_STAFF_SESSION_SECONDS);
  return (Number.isInteger(n) && n > 0 ? n : 43_200) * 1000;
}

/**
 * "Ingat saya" dicentang saat login: keluarga sesi ditandai dengan awalan `i` pada `tokenFamilyHash` (hash
 * sha256 biasa hanya berisi 0-9a-f). Tanda dibuat server, tidak bisa dipasang dari browser, dan ikut ke setiap
 * sesi hasil refresh karena keluarganya sama. Tanpa kolom atau tabel baru.
 */
export const keluargaIngatBaru = (): string => `i${digest(opaqueToken()).slice(1)}`;
export const keluargaDiingat = (familyHash: string | null | undefined): boolean => Boolean(familyHash?.startsWith('i'));

/** Member selalu diingat (keputusan pemilik 30 November 2026), dicentang atau tidak. */
export function semuaPeranMember(roles: readonly string[]): boolean {
  return roles.length > 0 && roles.every((r) => canonicalRole(r) === 'CUSTOMER');
}

/** Jendela toleransi refresh bersamaan dari beberapa tab (lihat `refreshBersamaan`). */
const REFRESH_BERSAMAAN_MS = 30_000;

@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    private readonly google: ConfigGatedGoogleProvider,
    private readonly rateLimit: RateLimitService,
    private readonly passwordEmail: QueuedPasswordEmailProvider,
    @Optional() private readonly idempotency?: IdempotencyService,
    @Optional() private readonly runtimeConfig?: RuntimeConfigService,
    @Optional() private readonly notificationWriter?: NotificationWriterService,
    @Optional() @Inject(PRIVATE_FILE_STORAGE) private readonly privateStorage?: PrivateFileStorage,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly keycloakJit?: KeycloakJitService,
  ) {}

  /** Peristiwa keamanan akun (tanpa kata sandi, token, atau email mentah). Tidak pernah menggagalkan alur utama. */
  private securityEvent(action: string, userId: string, correlationId: string, detail?: Record<string, string | number | boolean | null>) {
    return this.audit?.catat(null, {
      actorId: userId,
      correlationId,
      action,
      objectType: 'Account',
      objectId: userId,
      targetUserId: userId,
      afterMasked: detail,
    });
  }

  async verificationStatus(userId: string) {
    const profile = await this.db.profilPengguna.findUnique({
      where: { userId },
    });
    const status = statusSelfie(profile);
    const documents: Array<{ kind: 'SELFIE'; status: string }> = profile?.selfieUrl
      ? [{ kind: 'SELFIE', status: 'APPROVED' }]
      : [];
    return { status, documents };
  }

  async requireCustomerVerification(_userId: string) {
    return;
  }

  async me(userId: string, _at = new Date()) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { ownedBranches: true },
    });
    if (!user || user.status !== 'ACTIVE')
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);

    const effectiveRoles = mapUserToEffectiveRoles(user, await cabangPetugasCheckin(this.db as never, user.id));
    const access = this.policy.resolveAccess(user.id, effectiveRoles);

    const preferredBranch = user.preferredBranchId
      ? await this.db.cabang.findUnique({
          where: { id: user.preferredBranchId },
          select: {
            id: true,
            code: true,
            name: true,
            timezone: true,
            supportWhatsappE164: true,
            active: true,
          },
        })
      : null;

    return {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      roles: effectiveRoles.map(({ role }) => role),
      customRoleCodes: [],
      branchIds: access.branchIds,
      capabilities: access.capabilities,
      globalCapabilities: access.capabilities,
      preferredBranch: preferredBranch?.active ? preferredBranch : null,
      passwordChangeRequired: false,
    };
  }

  private async sessionMe(userId: string, sessionExpiresAt: Date, at = new Date()) {
    const projection = await this.me(userId, at);
    const branchScope = projection.capabilities.includes('branch:all')
      ? undefined
      : { in: projection.branchIds };
    const branches = await this.db.cabang.findMany({
      where: { active: true, ...(branchScope ? { id: branchScope } : {}) },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      select: { id: true, code: true, name: true, timezone: true },
    });

    const isCustomerOnly = projection.roles.every((r) => r === 'CUSTOMER');
    let identityVerificationStatus = 'APPROVED';
    // Member tanpa nomor WhatsApp (biasanya daftar lewat Google) diminta melengkapinya lebih dulu.
    let phoneRequired = false;
    let termsRequired = false;
    if (isCustomerOnly) {
      // Nomor wajib hanya bila PHONE_REQUIRED=true (lihat nomor-wajib.ts); bawaannya tidak.
      const pemilik =
        nomorWajib() && this.db.user?.findUnique
          ? await this.db.user.findUnique({ where: { id: userId }, select: { phone: true } })
          : null;
      phoneRequired = Boolean(pemilik) && perluLengkapiNomor(pemilik?.phone);
      const profile = (this.db as any).profilPengguna?.findUnique
        ? await (this.db as any).profilPengguna.findUnique({ where: { userId } })
        : null;
      // Selfie saja: punya foto berarti terverifikasi.
      identityVerificationStatus = statusSelfie(profile);
      // Member (termasuk yang daftar lewat Google dan member lama) wajib menyetujui versi syarat terbaru.
      termsRequired = !(await sudahSetujuVersiIni(this.db as never, userId));
    }

    // Penanda versi foto profil (null = belum ada) untuk avatar di header; bukan kunci berkasnya.
    const foto =
      typeof (this.db as any).profilPengguna?.findUnique === 'function'
        ? await (this.db as any).profilPengguna
            .findUnique({ where: { userId }, select: { avatarUrl: true } })
            .catch(() => null)
        : null;

    // Bahasa tampilan tersimpan di akun (null = belum memilih / tabel belum ada); web memakainya bila
    // browser belum punya cookie `dd_bahasa`.
    const preferensiBahasa = (this.db as any).preferensiBahasa;
    const bahasaAkun =
      typeof preferensiBahasa?.findUnique === 'function'
        ? await bacaOpsional<{ bahasa: string } | null>(
            TABEL_PREFERENSI_BAHASA,
            () => preferensiBahasa.findUnique({ where: { userId }, select: { bahasa: true } }),
            null,
          ).catch(() => null)
        : null;

    return {
      ...projection,
      bahasa: bahasaValid(bahasaAkun?.bahasa) ? bahasaAkun.bahasa : null,
      fotoProfil: versiFoto(foto?.avatarUrl?.startsWith('profile-photos/') ? foto.avatarUrl : null),
      identityVerificationStatus,
      phoneRequired,
      termsRequired,
      termsVersion: VERSI_SYARAT,
      sessionExpiresAt: sessionExpiresAt.toISOString(),
      branches,
    };
  }

  /** Member menyetujui versi Syarat & Ketentuan yang berlaku (layar Lengkapi akun). */
  async setujuiSyarat(
    principal: SessionPrincipal,
    input: { setuju?: unknown; userAgent?: string },
  ) {
    wajibSetuju(input.setuju, 'setuju');
    if (await sudahSetujuVersiIni(this.db as never, principal.userId)) return { versi: VERSI_SYARAT, tercatat: true };
    const tercatat = await catatPersetujuan(this.db as never, this.db, {
      userId: principal.userId,
      jenis: 'DAFTAR',
      userAgent: input.userAgent,
    });
    if (!tercatat) throw new ApiProblem('TERMS_CONSENT_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return { versi: VERSI_SYARAT, tercatat };
  }

  meForSession(principal: SessionPrincipal, at = new Date()) {
    if (!principal.sessionExpiresAt)
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);
    return this.sessionMe(principal.userId, principal.sessionExpiresAt, at);
  }

  async authenticatePassword(
    input: { email: string; password: string; channel: SessionChannel; ingatSaya?: unknown },
    _correlationId = 'unknown',
    requestFingerprint = 'unknown',
  ) {
    if (process.env.AUTH_PASSWORD_ENABLED !== 'true') configurationRequired();
    if (!input?.email || typeof input.email !== 'string' || !input.password || typeof input.password !== 'string') {
      throw new ApiProblem('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, false, [
        { field: 'email', issue: 'Email and password are required' },
      ]);
    }
    const rawIdentifier = input.email.trim();
    const isPhone = /^(\+?[0-9\s().-]{7,20})$/.test(rawIdentifier) && !rawIdentifier.includes('@');
    const isEmail = rawIdentifier.includes('@');
    const originHash = digest(requestFingerprint);
    let subjectHash = '';
    let user: any = null;

    if (isPhone) {
      const cleanPhone = rawIdentifier.replace(/[\s().-]/g, '');
      const e164 = normalizeIndonesianPhone(cleanPhone);
      const variants = [...new Set([...phoneVariants(e164), cleanPhone, rawIdentifier])];
      subjectHash = digest(e164);
      this.rateLimit.recordSubjectOrigin?.(subjectHash, originHash);
      await Promise.all([
        this.rateLimit.consume('PASSWORD_LOGIN_SUBJECT', subjectHash, 5, 900),
        this.rateLimit.consume('PASSWORD_LOGIN_ORIGIN', originHash, 50, 900),
      ]);
      user = this.db.user.findFirst
        ? await this.db.user.findFirst({
            where: {
              phone: { in: variants },
            },
          })
        : await this.db.user.findUnique({ where: { email: rawIdentifier } });
    } else if (isEmail) {
      const email = normalizeEmail(rawIdentifier);
      subjectHash = canonicalEmailHash(email);
      this.rateLimit.recordSubjectOrigin?.(subjectHash, originHash);
      await Promise.all([
        this.rateLimit.consume('PASSWORD_LOGIN_SUBJECT', subjectHash, 5, 900),
        this.rateLimit.consume('PASSWORD_LOGIN_ORIGIN', originHash, 50, 900),
      ]);
      user = await this.db.user.findUnique({
        where: { email },
      });
    } else {
      const cleanUsername = rawIdentifier.toLowerCase();
      subjectHash = digest(cleanUsername);
      this.rateLimit.recordSubjectOrigin?.(subjectHash, originHash);
      await Promise.all([
        this.rateLimit.consume('PASSWORD_LOGIN_SUBJECT', subjectHash, 5, 900),
        this.rateLimit.consume('PASSWORD_LOGIN_ORIGIN', originHash, 50, 900),
      ]);
      user = await this.db.user.findFirst({
        where: {
          OR: [
            { username: rawIdentifier },
            { username: cleanUsername },
            { email: rawIdentifier },
          ],
        },
      });
    }

    let valid = user?.passwordHash
      ? await verifyPassword(user.passwordHash, input.password)
      : await verifyPassword(
          '$argon2id$v=19$m=65536,t=3,p=1$OQ7j5B/1n5Tt6+Ww8bi6Iw$FDfbEPDKqHJFt1NDZll1WrMu46qpFcQteLeQSGho8Es',
          input.password,
        );

    let syncedFromKeycloak = false;
    if (!user && this.keycloakJit?.provisionFromKeycloak) {
      const provisioned = await this.keycloakJit.provisionFromKeycloak(rawIdentifier, input.password);
      if (provisioned.status === 'blocked') {
        throw new ApiProblem('ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN, false, [
          { field: 'email', issue: 'Akses akun Anda untuk aplikasi ini sedang dinonaktifkan oleh administrator.' },
        ]);
      }
      if (provisioned.status === 'ok') {
        user = provisioned.user;
        valid = true;
        syncedFromKeycloak = true;
      }
    }

    if (user && user.status === 'ACTIVE' && !valid && this.keycloakJit?.verifyDirectGrantAndSync) {
      const kcFallback = await this.keycloakJit.verifyDirectGrantAndSync(
        {
          id: user.id,
          email: user.email,
          phone: user.phone,
          username: user.username,
          displayName: user.displayName,
          preferredBranchId: user.preferredBranchId,
          role: user.role,
        },
        input.password,
      );
      if (kcFallback === 'blocked') {
        throw new ApiProblem('ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN, false, [
          { field: 'email', issue: 'Akses akun Anda untuk aplikasi ini sedang dinonaktifkan oleh administrator.' },
        ]);
      }
      if (kcFallback === 'verified') {
        valid = true;
        syncedFromKeycloak = true;
        const freshHash = await hashPassword(input.password);
        await this.db.user.update({
          where: { id: user.id },
          data: { passwordHash: freshHash },
        });
      }
    }

    if (!user || !valid || user.status !== 'ACTIVE')
      throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);

    if (subjectHash) {
      await this.rateLimit.clear?.('PASSWORD_LOGIN_SUBJECT', subjectHash);
    }

    if (!syncedFromKeycloak && user.passwordHash && passwordHashNeedsUpgrade(user.passwordHash)) {
      const upgradedHash = await hashPassword(input.password);
      await this.db.user.update({
        where: { id: user.id },
        data: { passwordHash: upgradedHash },
      });
    }

    // Sinkronisasi dua arah dengan Keycloak IAM (Opsi B)
    if (this.keycloakJit && !syncedFromKeycloak) {
      const jitStatus = await this.keycloakJit
        .checkAndSyncUser(
          {
            id: user.id,
            email: user.email,
            phone: user.phone,
            username: user.username,
            displayName: user.displayName,
            preferredBranchId: user.preferredBranchId,
            role: user.role,
          },
          input.password,
        )
        .catch((err) => {
          this.logger.warn(`Lazy migration tertunda untuk user ${user.id}: ${err.message}`);
          return 'deferred' as const;
        });

      if (jitStatus === 'blocked') {
        throw new ApiProblem('ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN, false, [
          { field: 'email', issue: 'Akses akun Anda untuk aplikasi ini sedang dinonaktifkan oleh administrator.' },
        ]);
      }
    }

    return this.issueSession(user.id, input.channel, undefined, input.ingatSaya === true);
  }

  async issueSession(userId: string, channel: SessionChannel, existingFamilyHash?: string, ingatSaya = false) {
    const accessTtl = syntheticConfigSeconds('AUTH_ACCESS_TTL_SECONDS', 900);
    const refreshTtl = syntheticConfigSeconds('AUTH_REFRESH_TTL_SECONDS', 2_592_000);
    const accessToken = opaqueToken();
    const refreshToken = opaqueToken();
    const familyHash = existingFamilyHash ?? (ingatSaya ? keluargaIngatBaru() : digest(opaqueToken()));
    const expiresAt = new Date(Date.now() + accessTtl * 1000);
    const refreshExpiresAt = new Date(Date.now() + refreshTtl * 1000);

    await this.db.userSession.create({
      data: {
        userId,
        channel,
        tokenFamilyHash: familyHash,
        accessTokenHash: digest(accessToken),
        refreshTokenHash: digest(refreshToken),
        expiresAt,
        refreshExpiresAt,
      },
    });

    return {
      accessToken: channel === 'MOBILE' ? accessToken : null,
      refreshToken: channel === 'MOBILE' ? refreshToken : null,
      user: await this.sessionMe(userId, expiresAt),
      channel,
      expiresAt: expiresAt.toISOString(),
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      webCookieToken: channel === 'WEB' ? accessToken : null,
      webRefreshToken: channel === 'WEB' ? refreshToken : null,
      /** "Ingat saya" dicentang saat login keluarga sesi ini. */
      ingatSaya: keluargaDiingat(familyHash),
    };
  }

  async refresh(rawRefreshToken: string, _correlationId = 'unknown') {
    const session = await this.db.userSession.findUnique({
      where: { refreshTokenHash: digest(rawRefreshToken) },
      include: { user: true },
    });
    if (!session || session.refreshExpiresAt === null || session.refreshExpiresAt <= new Date())
      throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);

    if (session.user.status !== 'ACTIVE')
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);

    // Staf wajib login lagi: sesinya tidak diperpanjang melewati batas sejak login pertama keluarga ini,
    // kecuali "Ingat saya" dicentang saat login. Member selalu diingat.
    if (canonicalRole(session.user.role) !== 'CUSTOMER' && !keluargaDiingat(session.tokenFamilyHash)) {
      const awal = await this.db.userSession.findFirst({
        where: { tokenFamilyHash: session.tokenFamilyHash },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      if (awal && Date.now() - awal.createdAt.getTime() > batasSesiStafMs()) {
        await this.db.userSession.updateMany({
          where: { tokenFamilyHash: session.tokenFamilyHash, revokedAt: null },
          data: { revokedAt: new Date(), revocationReason: 'STAFF_SESSION_LIMIT' },
        });
        throw new ApiProblem('SESSION_EXPIRED', HttpStatus.UNAUTHORIZED);
      }
    }

    if (session.revokedAt) {
      if (await this.refreshBersamaan(session)) return this.issueSession(session.userId, session.channel as SessionChannel, session.tokenFamilyHash);
      await this.db.userSession.updateMany({
        where: { tokenFamilyHash: session.tokenFamilyHash, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'REFRESH_REUSE_DETECTED' },
      });
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);
    }

    const claimed = await this.db.userSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: 'ROTATED', rotatedAt: new Date() },
    });

    if (claimed.count !== 1) {
      const terbaru = await this.db.userSession.findUnique({ where: { id: session.id } });
      if (terbaru && (await this.refreshBersamaan(terbaru)))
        return this.issueSession(session.userId, session.channel as SessionChannel, session.tokenFamilyHash);
      await this.db.userSession.updateMany({
        where: { tokenFamilyHash: session.tokenFamilyHash, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'REFRESH_REUSE_DETECTED' },
      });
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);
    }

    return this.issueSession(session.userId, session.channel as SessionChannel, session.tokenFamilyHash);
  }

  /**
   * Dua tab (atau tab + aplikasi) memakai refresh token yang sama hampir bersamaan: yang kedua melihat
   * token sudah diputar. Bila itu terjadi dalam 30 detik dan keluarga sesinya belum pernah dicabut
   * (logout, cabut semua sesi, pencurian), anggap wajar dan terbitkan sesi baru di keluarga yang sama, alih-alih
   * mencabut seluruh keluarga dan membuat member ter-logout. Di luar itu tetap dianggap pencurian token.
   */
  private async refreshBersamaan(session: {
    tokenFamilyHash: string;
    revocationReason: string | null;
    rotatedAt: Date | null;
  }): Promise<boolean> {
    if (session.revocationReason !== 'ROTATED' || !session.rotatedAt) return false;
    if (Date.now() - session.rotatedAt.getTime() > REFRESH_BERSAMAAN_MS) return false;
    // Tab lain yang menang bisa saja belum selesai menyimpan sesi barunya, jadi jangan mensyaratkan ada
    // sesi aktif. Yang menolak toleransi: keluarga ini pernah dicabut karena hal lain (logout, cabut
    // semua sesi, atau terdeteksi pencurian).
    const dimatikan = await this.db.userSession.count({
      where: {
        tokenFamilyHash: session.tokenFamilyHash,
        revokedAt: { not: null },
        NOT: { revocationReason: 'ROTATED' },
      },
    });
    return dimatikan === 0;
  }

  /**
   * Logout dari cookie, tanpa mewajibkan token akses yang masih berlaku (sesi diingat lama, token akses
   * hanya 15 menit). Seluruh keluarga sesi perangkat ini dicabut supaya refresh token tidak bisa dipakai lagi.
   */
  async logoutDariToken(tokens: { access?: string | null; refresh?: string | null }): Promise<void> {
    const or = [
      ...(tokens.access ? [{ accessTokenHash: digest(tokens.access) }] : []),
      ...(tokens.refresh ? [{ refreshTokenHash: digest(tokens.refresh) }] : []),
    ];
    if (!or.length) return;
    const sesi = await this.db.userSession.findFirst({ where: { OR: or }, select: { tokenFamilyHash: true } });
    if (!sesi) return;
    await this.db.userSession.updateMany({
      where: { tokenFamilyHash: sesi.tokenFamilyHash, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: 'LOGOUT' },
    });
  }

  async authenticateBearer(raw: string): Promise<SessionPrincipal> {
    const session = await this.db.userSession.findUnique({
      where: { accessTokenHash: digest(raw) },
      include: {
        user: {
          include: {
            ownedBranches: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    )
      throw new ApiProblem('SESSION_REVOKED', HttpStatus.UNAUTHORIZED);

    const effectiveRoles = mapUserToEffectiveRoles(
      session.user,
      await cabangPetugasCheckin(this.db as never, session.userId),
    );
    const access = this.policy.resolveAccess(session.userId, effectiveRoles);

    return {
      sessionId: session.id,
      userId: session.userId,
      roles: effectiveRoles,
      capabilities: access.capabilities,
      branchIds: access.branchIds,
      capabilityGrants: access.grants,
      capabilityDenials: access.denials,
      sessionExpiresAt: session.expiresAt,
      passwordChangeRequired: false,
    };
  }

  async logout(sessionId: string, _correlationId = 'unknown'): Promise<void> {
    await this.db.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: 'LOGOUT' },
    });
  }

  async revokeAll(
    userId: string,
    reason: string,
    exceptSessionId?: string,
    _correlationId = 'unknown',
  ): Promise<void> {
    await this.db.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revocationReason: reason.slice(0, 300) },
    });
  }

  async roleCatalog(principal: SessionPrincipal) {
    this.policy.requireCapability(principal.capabilities, 'user:read');
    return { items: await this.policy.databaseRoleCatalog() };
  }

  async changePassword(
    principal: SessionPrincipal,
    currentPassword: string,
    nextPassword: string,
    _correlationId = 'unknown',
  ) {
    if (process.env.AUTH_PASSWORD_ENABLED !== 'true') configurationRequired();

    const user = await this.db.user.findUnique({
      where: { id: principal.userId },
    });

    if (!user || user.status !== 'ACTIVE')
      throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);

    const valid = user.passwordHash
      ? await verifyPassword(user.passwordHash, currentPassword)
      : false;

    if (!valid) throw new ApiProblem('CURRENT_PASSWORD_INVALID', HttpStatus.UNPROCESSABLE_ENTITY);

    const passwordHash = await hashPassword(nextPassword);
    await this.db.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    await this.keycloakJit?.samakanSandiTertaut?.(user.id, nextPassword);
    await this.revokeAll(user.id, 'PASSWORD_CHANGED', principal.sessionId);
    await this.securityEvent('auth.password_changed', user.id, _correlationId, { otherSessionsRevoked: true });
    return { status: 'CHANGED' as const };
  }

  async requestPasswordReset(
    email: string,
    _correlationId = 'unknown',
    requestFingerprint = 'unknown',
  ) {
    if (process.env.AUTH_PASSWORD_ENABLED !== 'true') configurationRequired();
    const normalized = normalizeEmail(email);
    const emailHash = canonicalEmailHash(normalized);
    await Promise.all([
      this.rateLimit.consume('PASSWORD_RESET_SUBJECT', emailHash, 5, 900),
      this.rateLimit.consume('PASSWORD_RESET_ORIGIN', digest(requestFingerprint), 30, 900),
    ]);

    const user = await this.db.user.findUnique({ where: { email: normalized } });
    if (user) {
      try {
        const token = opaqueToken();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
        await this.db.passwordActionToken.create({
          data: {
            kind: 'RESET',
            tokenHash: digest(token),
            emailHash,
            userId: user.id,
            expiresAt,
          },
        });
        await this.passwordEmail.send('RESET', normalized, token);
        await this.securityEvent('auth.password_reset_requested', user.id, _correlationId, { expiresInMinutes: 15 });
      } catch {
        // generic response to avoid disclosing account existence
      }
    }
    return { status: 'ACCEPTED' as const };
  }

  async resetPassword(token: string, password: string, _correlationId = 'unknown') {
    if (process.env.AUTH_PASSWORD_ENABLED !== 'true') configurationRequired();
    const action = await this.db.passwordActionToken.findUnique({
      where: { tokenHash: digest(token) },
    });
    if (
      !action ||
      action.kind !== 'RESET' ||
      !action.userId ||
      action.consumedAt ||
      action.expiresAt <= new Date()
    )
      throw new ApiProblem('CHALLENGE_EXPIRED', HttpStatus.GONE);

    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      // Klaim atomik: token yang sama dikirim dua kali bersamaan hanya berlaku sekali.
      const klaim = await tx.passwordActionToken.updateMany({
        where: { id: action.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (klaim.count !== 1) throw new ApiProblem('CHALLENGE_EXPIRED', HttpStatus.GONE);
      await tx.user.update({
        where: { id: action.userId! },
        data: { passwordHash },
      });
      await tx.userSession.updateMany({
        where: { userId: action.userId!, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'PASSWORD_RESET' },
      });
    });
    await this.keycloakJit?.samakanSandiTertaut?.(action.userId, password);
    await this.securityEvent('auth.password_reset_completed', action.userId, _correlationId, { allSessionsRevoked: true });

    return { status: 'CHANGED' as const };
  }

  async activatePassword(token: string, password: string, _correlationId = 'unknown') {
    const action = await this.db.passwordActionToken.findUnique({
      where: { tokenHash: digest(token) },
    });
    if (
      !action ||
      (action.kind !== 'ACTIVATION' && action.kind !== 'SETUP') ||
      !action.userId ||
      action.consumedAt ||
      action.expiresAt <= new Date()
    )
      throw new ApiProblem('CHALLENGE_EXPIRED', HttpStatus.GONE);

    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      await tx.passwordActionToken.update({
        where: { id: action.id },
        data: { consumedAt: new Date() },
      });
      await tx.user.update({
        where: { id: action.userId! },
        data: { passwordHash, status: 'ACTIVE' },
      });
    });
    await this.securityEvent('auth.account_activated', action.userId, _correlationId, { via: action.kind });

    if (this.keycloakJit && action.userId) {
      const activatedUser = await this.db.user.findUnique({ where: { id: action.userId } });
      if (activatedUser) {
        const jitStatus = await this.keycloakJit
          .checkAndSyncUser(
            {
              id: activatedUser.id,
              email: activatedUser.email,
              phone: activatedUser.phone,
              username: activatedUser.username,
              displayName: activatedUser.displayName,
              preferredBranchId: activatedUser.preferredBranchId,
              role: activatedUser.role,
            },
            password,
          )
          .catch(() => 'deferred' as const);
        if (jitStatus === 'blocked') {
          throw new ApiProblem('ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN);
        }
      }
    }

    return this.issueSession(action.userId!, 'WEB');
  }

  async authenticateGoogle(
    input: { idToken: string; nonce: string; channel: SessionChannel },
    _correlationId: string,
  ) {
    const verified = await this.google.verify(input.idToken, input.nonce);
    const cleanEmail = verified.email ? verified.email.trim().toLowerCase().slice(0, 191) : null;
    let user = cleanEmail && this.db.user?.findUnique
      ? await this.db.user.findUnique({ where: { email: cleanEmail } })
      : null;

    if (!user && (this.db as any).userInvitation?.findFirst && cleanEmail) {
      const invitation = await (this.db as any).userInvitation.findFirst({
        where: { email: cleanEmail, status: 'PENDING' },
      });
      if (!invitation && input.channel !== 'WEB') {
        throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);
      }
    }

    if (!user && cleanEmail) {
      const cleanDisplayName = (
        verified.displayName?.trim() ||
        cleanEmail.split('@')[0] ||
        'User'
      ).slice(0, 128);
      user = await this.db.user.create({
        data: {
          id: newId(),
          email: cleanEmail,
          displayName: cleanDisplayName,
          role: 'CUSTOMER',
          status: 'ACTIVE',
        },
      });
    }

    if (!user || user.status !== 'ACTIVE')
      throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);

    if (this.keycloakJit) {
      const jitStatus = await this.keycloakJit
        .checkAndSyncUser(
          {
            id: user.id,
            email: user.email,
            phone: user.phone,
            username: user.username,
            displayName: user.displayName,
            preferredBranchId: user.preferredBranchId,
            role: user.role,
          },
          null,
        )
        .catch(() => 'deferred' as const);
      if (jitStatus === 'blocked') {
        throw new ApiProblem('ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN);
      }
    }

    return this.issueSession(user.id, input.channel);
  }

  async registerCustomer(
    input: {
      displayName: string;
      phone: string;
      email: string;
      password: string;
      consent: boolean;
      selfie?: any;
      ktp?: any;
      userAgent?: string;
    },
    _correlationId?: string,
    _requestFingerprint?: string,
  ) {
    const displayName = input.displayName?.trim();
    const email = input.email ? normalizeEmail(input.email) : '';
    const cleanPhone = input.phone ? input.phone.replace(/[\s().-]/gu, '') : '';
    const phone = cleanPhone ? normalizeIndonesianPhone(cleanPhone) : '';
    if (!displayName || !email || !input.password || !phone) {
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    // Centang Syarat & Ketentuan wajib dan diperiksa di server, bukan hanya di formulir.
    wajibSetuju(input.consent, 'consent');
    if (!isValidEmail(email)) {
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'email', issue: 'Format email tidak valid.' },
      ]);
    }
    // Selfie wajib sejak pendaftaran pertama: staf mencocokkan wajah ini saat check-in, sehingga
    // paket tidak bisa dipakai bergantian oleh orang lain. KTP tidak diminta.
    if (!input.selfie?.buffer) {
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'selfie', issue: 'Foto selfie wajib diambil saat mendaftar.' },
      ]);
    }

    // Pre-check for duplicate email or phone across Indonesian format variants (Zero-crash defensive check)
    const duplicatePhones = [...new Set([...phoneVariants(phone), cleanPhone])];
    const existingUser = await this.db.user.findFirst({
      where: {
        OR: [{ email }, { phone: { in: duplicatePhones } }],
      },
    });
    if (existingUser) {
      if (existingUser.email?.toLowerCase() === email.toLowerCase()) {
        throw new ApiProblem('EMAIL_ALREADY_REGISTERED', HttpStatus.CONFLICT);
      }
      throw new ApiProblem('PHONE_ALREADY_REGISTERED', HttpStatus.CONFLICT);
    }

    const passwordHash = await hashPassword(input.password);
    const userId = newId();
    let ktpUrl: string | null = null;
    let selfieUrl: string | null = null;

    const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    const ALLOWED_EXT = ['jpg', 'jpeg', 'png', 'webp'];

    if (input.ktp?.buffer) {
      const ext = (input.ktp.originalName?.split('.').pop() || '').toLowerCase();
      const mime = (input.ktp.claimedMimeType || '').toLowerCase();
      if (!ALLOWED_EXT.includes(ext) || !ALLOWED_MIME.includes(mime)) {
        throw new ApiProblem('UPLOAD_REJECTED', HttpStatus.UNPROCESSABLE_ENTITY, false, [
          { field: 'ktp', issue: 'Hanya format gambar (JPEG, PNG, WEBP) yang diperbolehkan.' },
        ]);
      }
      const key = `identity-documents/${userId}/ktp-${Date.now()}.${ext}`;
      if (this.privateStorage) {
        await this.privateStorage.put({ key, content: input.ktp.buffer }).catch(() => null);
      }
      ktpUrl = key;
    }

    if (input.selfie?.buffer) {
      const ext = (input.selfie.originalName?.split('.').pop() || '').toLowerCase();
      const mime = (input.selfie.claimedMimeType || '').toLowerCase();
      if (!ALLOWED_EXT.includes(ext) || !ALLOWED_MIME.includes(mime)) {
        throw new ApiProblem('UPLOAD_REJECTED', HttpStatus.UNPROCESSABLE_ENTITY, false, [
          { field: 'selfie', issue: 'Hanya format gambar (JPEG, PNG, WEBP) yang diperbolehkan.' },
        ]);
      }
      const key = `identity-documents/${userId}/selfie-${Date.now()}.${ext}`;
      if (this.privateStorage) {
        await this.privateStorage.put({ key, content: input.selfie.buffer }).catch(() => null);
      }
      selfieUrl = key;
    }

    try {
      const user = await this.db.$transaction(async (tx) => {
        const newUser = await tx.user.create({
          data: {
            id: userId,
            displayName,
            email,
            phone,
            passwordHash,
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
        });
        await tx.profilPengguna.create({
          data: {
            id: newId(),
            userId,
            fullName: displayName,
            ktpUrl,
            selfieUrl,
          },
        });
        await catatPersetujuan(tx as never, tx, { userId, jenis: 'DAFTAR', userAgent: input.userAgent });
        return newUser;
      });
      if (this.keycloakJit) {
        void this.keycloakJit
          .checkAndSyncUser(
            {
              id: user.id,
              email: user.email,
              phone: user.phone,
              username: user.username,
              displayName: user.displayName,
              preferredBranchId: user.preferredBranchId,
              role: user.role,
            },
            input.password,
          )
          .catch((err) => {
            this.logger.warn(`Sinkronisasi registrasi ke Keycloak tertunda untuk user ${user.id}: ${err.message}`);
          });
      }
      return this.issueSession(user.id, 'WEB');
    } catch (error: any) {
      if (error?.code === 'P2002') {
        const target = String(error?.meta?.target ?? '');
        if (target.includes('email')) {
          throw new ApiProblem('EMAIL_ALREADY_REGISTERED', HttpStatus.CONFLICT);
        }
        if (target.includes('phone')) {
          throw new ApiProblem('PHONE_ALREADY_REGISTERED', HttpStatus.CONFLICT);
        }
        throw new ApiProblem('DUPLICATE_ENTRY', HttpStatus.CONFLICT);
      }
      throw error;
    }
  }

  async myVerification(principal: SessionPrincipal) {
    const profile = await this.db.profilPengguna.findUnique({
      where: { userId: principal.userId },
    });

    const isApproved = Boolean(profile?.selfieUrl);
    const documents: any[] = [];
    if (profile?.selfieUrl) {
      documents.push({
        id: `doc-selfie-${principal.userId}`,
        kind: 'SELFIE',
        status: isApproved ? 'APPROVED' : 'PENDING',
        uploadStatus: 'FINALIZED',
        scanStatus: 'CLEAN',
        fileName: 'selfie.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
        rejectionReasonCode: null,
        rejectionNote: null,
        reviewedAt: profile.updatedAt?.toISOString() ?? new Date().toISOString(),
        deletedAt: null,
        version: 1,
      });
    }

    return {
      status: statusSelfie(profile),
      documents,
      /** Alasan foto terakhir ditolak staf, bila member diminta mengambil ulang. */
      rejectionReason: alasanPenolakanSelfie(profile?.notes),
    };
  }

  async passwordSecurityStatus(principal: SessionPrincipal) {
    const user = await this.db.user.findUnique({
      where: { id: principal.userId },
      select: { passwordHash: true, updatedAt: true },
    });
    const hasPassword = Boolean(user?.passwordHash);
    return {
      hasPassword,
      passwordEnabled: hasPassword,
      mustChangePassword: false,
      passwordChangedAt: user?.updatedAt?.toISOString() ?? null,
    };
  }

  async requestPasswordSetup(
    principal: SessionPrincipal,
    _targetId: string,
    _body: { email: string; reason: string },
    _correlationId: string,
  ) {
    this.policy.requireCapability(principal.capabilities, 'user:admin');
    // Belum ada pengiriman tautan setup password; jangan melaporkan "SENT" untuk sesuatu yang tidak terkirim.
    throw new ApiProblem('NOT_IMPLEMENTED', HttpStatus.NOT_IMPLEMENTED);
  }
}
