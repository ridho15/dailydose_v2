import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { statusPaketEfektif } from '../foundation/masa-berlaku';
import { mapUserToEffectiveRoles, type SessionPrincipal } from '../identity/identity.service';
import { cabangPetugasCheckin } from '../identity/petugas-checkin';
import { PolicyService } from '../identity/policy.service';
import { canonicalRole } from '../identity/role-aliases';
import { ApiProblem } from '../identity/security';
import { KODE_PEMBATALAN_TERLAMBAT, sesiTerpotong } from '../bookings/pembatalan-terlambat';
import { PembatalanTerlambatService } from '../bookings/pembatalan-terlambat.service';
import { tutupPembatalanUsang } from '../bookings/tutup-pembatalan-usang';
import { tutupUbahJadwalUsang } from '../bookings/tutup-ubah-jadwal-usang';
import { ReschedulesService, type RescheduleDecisionReasonCode } from '../bookings/ubah-jadwal.service';
import { bookingTeman } from '../packages/bawa-teman';
import { KotakTindakanService, type JenisTindakan } from '../packages/kotak-tindakan.service';
import { ADJUSTMENT_REJECT_CODES, LedgerService } from '../packages/ledger.service';

/**
 * Antrean persetujuan untuk agen AI "Lorium" (LRMagent), yang memutus atas nama satu akun pemilik.
 *
 * Agen tidak punya hak sendiri: setiap keputusan dijalankan sebagai akun `AGENT_APPROVAL_ACTOR_USER_ID`
 * lewat service yang sama dengan kotak "Perlu tindakan" (pembatalan terlambat, reschedule, penyesuaian
 * sesi), sehingga ledger, notifikasi member, dan audit domainnya identik dengan keputusan manusia.
 * Pembayaran (transfer, penjualan langsung) sengaja tidak dibuka untuk agen.
 */

export type JenisPengajuan = 'cancel' | 'reschedule' | 'session_adjustment';

const JENIS_KOTAK: Record<JenisPengajuan, JenisTindakan> = {
  cancel: 'PEMBATALAN',
  reschedule: 'RESCHEDULE',
  session_adjustment: 'PENYESUAIAN',
};
const OBJEK_AUDIT: Record<JenisPengajuan, string> = {
  cancel: 'LateCancellation',
  reschedule: 'Reschedule',
  session_adjustment: 'SessionAdjustRequest',
};
export const KODE_TOLAK_RESCHEDULE: readonly RescheduleDecisionReasonCode[] = [
  'TARGET_UNAVAILABLE',
  'OUTSIDE_POLICY',
  'OUT_OF_SCOPE',
  'OTHER',
];
export const KODE_TOLAK_PENYESUAIAN = ADJUSTMENT_REJECT_CODES;
const MAKS_PER_JENIS = 100;
const HARI_30_MS = 30 * 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function agentApprovalConfig(): { token: string; actorUserId: string } | null {
  const token = process.env.AGENT_APPROVAL_TOKEN?.trim() ?? '';
  const actorUserId = process.env.AGENT_APPROVAL_ACTOR_USER_ID?.trim() ?? '';
  // Token pendek dianggap salah konfigurasi: fitur tetap mati daripada terbuka dengan rahasia lemah.
  if (token.length < 32 || !UUID.test(actorUserId)) return null;
  return { token, actorUserId };
}

/** Waktu ISO 8601 dengan offset zona cabang, mis. 2026-12-12T09:00:00+07:00. */
export function isoZona(waktu: Date, zona: string): string {
  const format = (tz: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'longOffset',
    }).formatToParts(waktu);
  let bagian: Intl.DateTimeFormatPart[];
  try {
    bagian = format(zona);
  } catch {
    bagian = format('Asia/Jakarta');
  }
  const p = Object.fromEntries(bagian.map((x) => [x.type, x.value]));
  const offset = p.timeZoneName === 'GMT' ? '+00:00' : (p.timeZoneName ?? 'GMT+00:00').slice(3);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`;
}

const slotSelect = {
  select: {
    id: true,
    startAt: true,
    endAt: true,
    status: true,
    version: true,
    branchId: true,
    classType: { select: { name: true, modality: true } },
    branch: { select: { id: true, name: true, timezone: true } },
  },
} as const;

const paketSelect = {
  select: {
    id: true,
    remainingSessions: true,
    totalSessions: true,
    validFrom: true,
    validUntil: true,
    status: true,
    updatedAt: true,
    user: { select: { id: true, displayName: true } },
    package: {
      select: {
        id: true,
        name: true,
        branch: { select: { id: true, name: true } },
        classType: { select: { modality: true } },
      },
    },
    purchase: { select: { branch: { select: { id: true, name: true } } } },
  },
} as const;

const bookingSelect = {
  id: true,
  userId: true,
  status: true,
  classSlotId: true,
  bookingNumber: true,
  updatedAt: true,
  user: { select: { id: true, displayName: true } },
  classSlot: slotSelect,
} as const;

const includePenyesuaian = {
  requestedBy: { select: { displayName: true, role: true } },
  customerPackage: paketSelect,
  booking: { select: bookingSelect },
} satisfies Prisma.SessionAdjustRequestInclude;

const includeUbahJadwal = {
  booking: { select: { ...bookingSelect, customerPackage: paketSelect } },
  sourceSlot: slotSelect,
  targetSlot: slotSelect,
} satisfies Prisma.UbahJadwalInclude;

type BarisPenyesuaian = Prisma.SessionAdjustRequestGetPayload<{ include: typeof includePenyesuaian }>;
type BarisUbahJadwal = Prisma.UbahJadwalGetPayload<{ include: typeof includeUbahJadwal }>;
type Slot = BarisUbahJadwal['sourceSlot'];
type Paket = BarisUbahJadwal['booking']['customerPackage'];
type Booking = NonNullable<BarisPenyesuaian['booking']>;

export interface PengajuanAgen {
  id: string;
  type: JenisPengajuan;
  status: string;
  createdAt: string;
  updatedAt: string;
  requestedBy: { name: string | null; role: string | null };
  branch: { id: string; name: string } | null;
  member: { id: string; name: string };
  booking: {
    id: string;
    status: string;
    isGuestSeat: boolean;
    classType: string | null;
    className: string | null;
    startAt: string;
    endAt: string;
    participants: { name: string; isGuest: boolean }[];
    seats: number;
  } | null;
  target: {
    classType: string | null;
    className: string | null;
    startAt: string;
    branch: { id: string; name: string } | null;
  } | null;
  package: {
    id: string;
    name: string;
    classType: string | null;
    branch: { id: string; name: string } | null;
    active: boolean;
    startsAt: string;
    expiresAt: string;
    sessionsTotal: number;
    sessionsLeft: number;
    sessionsLeftAfter: number;
  } | null;
  reason: string | null;
  history30d: {
    cancellationsByMember: number;
    lateCancellationsByMember: number;
    cancellationsRequestedByAdmin: number;
  };
  version: string;
}

/** Pengajuan beserta data mentah yang dibutuhkan saat memutus (tidak dikirim ke agen). */
interface Termuat {
  request: PengajuanAgen;
  versiBaris: number;
  branchId: string | null;
}

type Cakupan = NonNullable<ReturnType<KotakTindakanService['cakupan']>>;

function filterCabang(c: Cakupan): { in: string[] } | { notIn: string[] } | undefined {
  if (!c.all) return { in: c.included };
  return c.excluded.length ? { notIn: c.excluded } : undefined;
}

function dalamCakupan(c: Cakupan, branchId: string | null) {
  if (!branchId) return c.all;
  return c.all ? !c.excluded.includes(branchId) : c.included.includes(branchId);
}

const STATUS: Record<string, string> = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
};

export interface PerintahKeputusan {
  approvedBy: string;
  code: string;
  /** Catatan (approve) atau alasan (reject); untuk pembatalan yang ditolak, teks ini dikirim ke member. */
  text: string | null;
  expectedVersion?: string;
  /** Kode alasan domain untuk penolakan reschedule/penyesuaian. */
  reasonCode?: string;
}

@Injectable()
export class AgentApprovalsService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    private readonly audit: AuditService,
    private readonly kotak: KotakTindakanService,
    private readonly pembatalan: PembatalanTerlambatService,
    private readonly reschedules: ReschedulesService,
    private readonly ledger: LedgerService,
  ) {}

  /** Akun pemilik yang dipinjam agen, dengan hak yang sama seperti saat ia login sendiri. */
  async aktor(actorUserId: string): Promise<SessionPrincipal> {
    const user = await this.db.user.findUnique({
      where: { id: actorUserId },
      include: { ownedBranches: true },
    });
    if (!user || user.status !== 'ACTIVE')
      throw new ApiProblem('AGENT_ACTOR_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    const roles = mapUserToEffectiveRoles(user, await cabangPetugasCheckin(this.db as never, user.id));
    const access = this.policy.resolveAccess(user.id, roles);
    return {
      sessionId: `agent-approval:${user.id}`,
      userId: user.id,
      roles,
      capabilities: access.capabilities,
      branchIds: access.branchIds,
      capabilityGrants: access.grants,
      capabilityDenials: access.denials,
    };
  }

  private superOwner(principal: SessionPrincipal) {
    return principal.roles.some((r) => r.role === 'SUPER_OWNER');
  }

  async daftar(principal: SessionPrincipal, now = new Date()): Promise<{ items: PengajuanAgen[] }> {
    const items: PengajuanAgen[] = [];
    const bebasPisah = this.superOwner(principal);

    for (const jenis of ['cancel', 'session_adjustment'] as const) {
      const c = this.kotak.cakupan(principal, JENIS_KOTAK[jenis]);
      if (!c) continue;
      const cabang = filterCabang(c);
      if (jenis === 'cancel') await tutupPembatalanUsang(this.db, now);
      const rows = await this.db.sessionAdjustRequest.findMany({
        where: {
          status: 'PENDING',
          ...(jenis === 'cancel'
            ? {
                reasonCode: KODE_PEMBATALAN_TERLAMBAT,
                ...(cabang ? { booking: { is: { classSlot: { branchId: cabang } } } } : {}),
              }
            : {
                OR: [{ reasonCode: null }, { reasonCode: { not: KODE_PEMBATALAN_TERLAMBAT } }],
                ...(cabang ? { customerPackage: { is: { purchase: { is: { branchId: cabang } } } } } : {}),
              }),
          // Pemisahan tugas sama dengan kotak masuk: pengaju tidak memutus pengajuannya sendiri.
          ...(bebasPisah ? {} : { requestedById: { not: principal.userId } }),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: MAKS_PER_JENIS,
        include: includePenyesuaian,
      });
      for (const row of rows) items.push((await this.dariPenyesuaian(row, now)).request);
    }

    const c = this.kotak.cakupan(principal, 'RESCHEDULE');
    if (c) {
      await tutupUbahJadwalUsang(this.db, now);
      const cabang = filterCabang(c);
      const rows = await this.db.ubahJadwal.findMany({
        where: { status: 'PENDING', ...(cabang ? { sourceSlot: { branchId: cabang } } : {}) },
        orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
        take: MAKS_PER_JENIS,
        include: includeUbahJadwal,
      });
      for (const row of rows) items.push((await this.dariUbahJadwal(row, now)).request);
    }

    items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    return { items };
  }

  async detail(principal: SessionPrincipal, id: string, now = new Date()): Promise<PengajuanAgen> {
    return (await this.muat(principal, id, now)).request;
  }

  /** Mencari pengajuan di kedua tabel; di luar cakupan akun pemilik dijawab 404 seperti tidak ada. */
  private async muat(principal: SessionPrincipal, id: string, now: Date): Promise<Termuat> {
    if (!UUID.test(id)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const penyesuaian = await this.db.sessionAdjustRequest.findUnique({
      where: { id },
      include: includePenyesuaian,
    });
    if (penyesuaian) {
      const hasil = await this.dariPenyesuaian(penyesuaian, now);
      const c = this.kotak.cakupan(principal, JENIS_KOTAK[hasil.request.type]);
      const milikSendiri = penyesuaian.requestedById === principal.userId && !this.superOwner(principal);
      if (!c || !dalamCakupan(c, hasil.branchId) || milikSendiri)
        throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
      return hasil;
    }
    const ubah = await this.db.ubahJadwal.findUnique({ where: { id }, include: includeUbahJadwal });
    if (ubah) {
      const hasil = await this.dariUbahJadwal(ubah, now);
      const c = this.kotak.cakupan(principal, 'RESCHEDULE');
      if (!c || !dalamCakupan(c, hasil.branchId))
        throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
      return hasil;
    }
    throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
  }

  async putuskan(
    principal: SessionPrincipal,
    id: string,
    keputusan: 'approve' | 'reject',
    perintah: PerintahKeputusan,
    correlationId: string,
    now = new Date(),
  ): Promise<{ ok: true; request: PengajuanAgen }> {
    const sebelum = await this.muat(principal, id, now);
    const jenis = sebelum.request.type;
    if (sebelum.request.status !== 'pending')
      throw new ApiProblem('REQUEST_NOT_PENDING', HttpStatus.CONFLICT, false, [
        { field: 'status', issue: sebelum.request.status.toUpperCase() },
      ]);
    if (perintah.expectedVersion !== undefined && perintah.expectedVersion !== sebelum.request.version)
      throw new ApiProblem('REQUEST_VERSION_MISMATCH', HttpStatus.CONFLICT, false, [
        { field: 'expectedVersion', issue: 'STALE' },
      ]);

    let reasonCode: string | undefined;
    if (keputusan === 'reject' && jenis === 'reschedule') {
      reasonCode = perintah.reasonCode ?? 'OTHER';
      if (!(KODE_TOLAK_RESCHEDULE as readonly string[]).includes(reasonCode))
        throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
          { field: 'reasonCode', issue: 'INVALID' },
        ]);
    }
    if (keputusan === 'reject' && jenis === 'session_adjustment') {
      // Penyesuaian tidak punya kode "lainnya"; agen wajib memilih salah satu kode yang dipakai staf.
      reasonCode = perintah.reasonCode;
      if (!reasonCode || !(KODE_TOLAK_PENYESUAIAN as readonly string[]).includes(reasonCode))
        throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
          { field: 'reasonCode', issue: reasonCode ? 'INVALID' : 'REQUIRED' },
        ]);
    }

    if (jenis === 'cancel')
      await this.pembatalan.putuskan(principal, id, keputusan, {
        expectedVersion: sebelum.versiBaris,
        note: perintah.text ?? undefined,
      });
    else if (jenis === 'session_adjustment')
      await this.ledger.decideAdjustment(principal, id, keputusan, {
        reasonCode: keputusan === 'approve' ? 'CORRECTION_VERIFIED' : reasonCode,
        note: perintah.text ?? undefined,
        expectedVersion: sebelum.versiBaris,
      });
    else
      await this.reschedules.decide(
        principal,
        id,
        keputusan,
        { reasonCode: (keputusan === 'approve' ? 'ELIGIBILITY_VERIFIED' : reasonCode) as RescheduleDecisionReasonCode },
        `agent-${randomUUID()}`,
        correlationId,
      );

    const sesudah = await this.muat(principal, id, new Date());
    await this.audit.catat(null, {
      actorId: principal.userId,
      branchId: sebelum.branchId,
      correlationId,
      action: keputusan === 'approve' ? 'agent_approval.approved' : 'agent_approval.rejected',
      objectType: OBJEK_AUDIT[jenis],
      objectId: id,
      targetUserId: sebelum.request.member.id,
      reason: perintah.text,
      beforeMasked: { status: sebelum.request.status, version: sebelum.request.version },
      afterMasked: {
        actor: `Lorium atas persetujuan ${perintah.approvedBy}`,
        approvedBy: perintah.approvedBy,
        code: perintah.code,
        requestId: id,
        type: jenis,
        decision: keputusan,
        ...(keputusan === 'approve' ? { note: perintah.text } : { reason: perintah.text }),
        ...(reasonCode ? { reasonCode } : {}),
        status: sesudah.request.status,
      },
    });
    return { ok: true, request: sesudah.request };
  }

  private async dariPenyesuaian(row: BarisPenyesuaian, now: Date): Promise<Termuat> {
    const jenis: JenisPengajuan =
      row.reasonCode === KODE_PEMBATALAN_TERLAMBAT ? 'cancel' : 'session_adjustment';
    const slot = row.booking?.classSlot ?? null;
    const pembelian = row.customerPackage.purchase?.branch ?? null;
    const branch = slot?.branch ?? pembelian ?? row.customerPackage.package.branch ?? null;
    const anggota = row.booking?.user ?? row.customerPackage.user;
    let tambah = 0;
    if (row.status === 'PENDING')
      tambah =
        jenis === 'cancel'
          ? row.booking
            ? await sesiTerpotong(this.db as never, row.booking)
            : 0
          : row.sessionCount;
    const request = await this.rakit({
      id: row.id,
      type: jenis,
      status: row.status,
      createdAt: row.createdAt,
      diubah: [row.createdAt, row.decidedAt, row.booking?.updatedAt, row.customerPackage.updatedAt],
      requestedBy: { name: row.requestedBy?.displayName ?? null, role: row.requestedBy ? canonicalRole(row.requestedBy.role) : null },
      branch,
      member: anggota,
      booking: row.booking,
      target: null,
      paket: row.customerPackage,
      tambahSesi: tambah,
      reason: row.reason,
      jejak: [row.version, row.sessionCount, row.decisionCode, row.decisionNote, slot?.version, slot?.status],
      now,
    });
    return { request, versiBaris: row.version, branchId: branch?.id ?? null };
  }

  private async dariUbahJadwal(row: BarisUbahJadwal, now: Date): Promise<Termuat> {
    const peminta = await this.db.user.findUnique({
      where: { id: row.requestedById },
      select: { displayName: true, role: true },
    });
    const request = await this.rakit({
      id: row.id,
      type: 'reschedule',
      status: row.status,
      createdAt: row.requestedAt,
      diubah: [row.requestedAt, row.booking.updatedAt, row.booking.customerPackage.updatedAt],
      requestedBy: { name: peminta?.displayName ?? null, role: peminta ? canonicalRole(peminta.role) : null },
      branch: row.sourceSlot.branch,
      member: row.booking.user,
      booking: { ...row.booking, classSlot: row.sourceSlot },
      target: row.targetSlot,
      paket: row.booking.customerPackage,
      tambahSesi: 0,
      reason: row.reason,
      jejak: [
        row.sourceSlotId,
        row.targetSlotId,
        row.sourceSlot.version,
        row.sourceSlot.status,
        row.targetSlot.version,
        row.targetSlot.status,
        row.booking.classSlotId,
      ],
      now,
    });
    return { request, versiBaris: 0, branchId: row.sourceSlot.branchId };
  }

  private async rakit(b: {
    id: string;
    type: JenisPengajuan;
    status: string;
    createdAt: Date;
    diubah: Array<Date | null | undefined>;
    requestedBy: { name: string | null; role: string | null };
    branch: { id: string; name: string } | null;
    member: { id: string; displayName: string };
    booking: (Omit<Booking, 'classSlot'> & { classSlot: Slot }) | null;
    target: Slot | null;
    paket: Paket;
    tambahSesi: number;
    reason: string | null;
    jejak: unknown[];
    now: Date;
  }): Promise<PengajuanAgen> {
    const tz = (s: Slot) => s.branch?.timezone || 'Asia/Jakarta';
    let booking: PengajuanAgen['booking'] = null;
    if (b.booking) {
      const slot = b.booking.classSlot;
      // Rombongan member di kelas itu: kursinya sendiri dan kursi teman (paket "bawa teman").
      const kursi = await this.db.pemesananKelas.findMany({
        where: {
          userId: b.booking.userId,
          classSlotId: slot.id,
          OR: [{ status: { in: ['BOOKED', 'ATTENDED'] } }, { id: b.booking.id }],
        },
        orderBy: [{ bookedAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      const teman = await bookingTeman(this.db as never, kursi.map((k) => k.id));
      booking = {
        id: b.booking.id,
        status: b.booking.status,
        isGuestSeat: teman.has(b.booking.id),
        classType: slot.classType?.modality ?? null,
        className: slot.classType?.name ?? null,
        startAt: isoZona(slot.startAt, tz(slot)),
        endAt: isoZona(slot.endAt, tz(slot)),
        participants: kursi.map((k) =>
          teman.has(k.id)
            ? { name: teman.get(k.id) || `Teman ${b.member.displayName}`, isGuest: true }
            : { name: b.member.displayName, isGuest: false },
        ),
        seats: kursi.length,
      };
    }
    const p = b.paket;
    const paket: PengajuanAgen['package'] = {
      id: p.id,
      name: p.package.name,
      classType: p.package.classType?.modality ?? null,
      branch: p.package.branch ?? null,
      active: statusPaketEfektif(p.status, p.validUntil, b.now) === 'ACTIVE',
      startsAt: p.validFrom.toISOString(),
      expiresAt: p.validUntil.toISOString(),
      sessionsTotal: p.totalSessions,
      sessionsLeft: p.remainingSessions,
      sessionsLeftAfter: p.remainingSessions + b.tambahSesi,
    };
    const target: PengajuanAgen['target'] = b.target
      ? {
          classType: b.target.classType?.modality ?? null,
          className: b.target.classType?.name ?? null,
          startAt: isoZona(b.target.startAt, tz(b.target)),
          branch: b.target.branch ? { id: b.target.branch.id, name: b.target.branch.name } : null,
        }
      : null;
    const history30d = await this.riwayat(b.member.id, b.id, b.now);
    const updatedAt = new Date(
      Math.max(...b.diubah.filter((d): d is Date => d instanceof Date).map((d) => d.getTime())),
    );
    const tanpaVersi: Omit<PengajuanAgen, 'version'> = {
      id: b.id,
      type: b.type,
      status: STATUS[b.status] ?? b.status.toLowerCase(),
      createdAt: b.createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      requestedBy: b.requestedBy,
      branch: b.branch ? { id: b.branch.id, name: b.branch.name } : null,
      member: { id: b.member.id, name: b.member.displayName },
      booking,
      target,
      package: paket,
      reason: b.reason,
      history30d,
    };
    const version = createHash('sha256')
      .update(JSON.stringify([tanpaVersi, b.jejak]))
      .digest('hex')
      .slice(0, 24);
    return { ...tanpaVersi, version };
  }

  /** Riwayat 30 hari member, di luar pengajuan yang sedang dibaca. */
  private async riwayat(memberId: string, requestId: string, now: Date) {
    const sejak = new Date(now.getTime() - HARI_30_MS);
    const [cancellationsByMember, lateCancellationsByMember, cancellationsRequestedByAdmin] =
      await Promise.all([
        this.db.pemesananKelas.count({
          where: { userId: memberId, status: 'CANCELLED', cancelledById: memberId, cancelledAt: { gte: sejak } },
        }),
        this.db.sessionAdjustRequest.count({
          where: {
            reasonCode: KODE_PEMBATALAN_TERLAMBAT,
            requestedById: memberId,
            createdAt: { gte: sejak },
            id: { not: requestId },
          },
        }),
        this.db.sessionAdjustRequest.count({
          where: {
            reasonCode: KODE_PEMBATALAN_TERLAMBAT,
            booking: { is: { userId: memberId } },
            requestedById: { not: memberId },
            createdAt: { gte: sejak },
            id: { not: requestId },
          },
        }),
      ]);
    return { cancellationsByMember, lateCancellationsByMember, cancellationsRequestedByAdmin };
  }
}
