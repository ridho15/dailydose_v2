import { HITUNG_TERISI, terisi } from './terisi';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import { CAP_PUTUS_PEMBATALAN } from '../bookings/pembatalan-terlambat';
import { requireReason } from '../foundation/reason';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { WhatsAppGatewayService } from '../notifications/whatsapp-gateway.service';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { ClassSlotStatus, type CustomerPackageStatus, Prisma, SessionMutationType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { RuntimeConfigService } from '../configuration/runtime-config.service';
import { IdempotencyService } from '../foundation/idempotency.service';
import { AuditService } from '../foundation/audit.service';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { canonicalRole } from '../identity/role-aliases';
import { ApiProblem, ENTITY_ID_REGEX, newId } from '../identity/security';
import { cabangPublik, instrukturPublik } from '../foundation/tampilan-publik';
import { penyelesaiBahasa, tanggalServer, terjemahkanServer, teks, type TeksAtauString } from '../bahasa/bahasa';

const UUID = ENTITY_ID_REGEX;
const OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const PAGE_SIZE = 20;

export const CANCELLATION_REASONS = [
  'STUDIO_UNAVAILABLE',
  'INSTRUCTOR_UNAVAILABLE',
  'SAFETY_ISSUE',
  'OTHER_REVIEW_REQUIRED',
] as const;
export type ClassSlotCancellationReason = (typeof CANCELLATION_REASONS)[number];
type Tx = Prisma.TransactionClient;

/** Peserta minimal yang membuat pembatalan kelas oleh Admin perlu persetujuan Manager/Owner/Super Owner. */
export const MIN_PESERTA_PERLU_PERSETUJUAN = 2;
/** Notifikasi pengajuan membuka kotak masuk "Perlu tindakan" di beranda staf. */
export const HREF_KOTAK_BATAL_KELAS = '/workspace?tindakan=batal-kelas';

const periodeBulan = (date: Date, timeZone = 'Asia/Jakarta') => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${year}-${month}`;
};

type PayloadPembatalan = {
  slotId: string;
  branchId: string;
  className: string;
  branchName: string;
  timezone: string;
  startAt?: Date;
  instructorPhone?: string | null;
  instructorName?: string | null;
  instructorUserId?: string | null;
  note?: string;
  attendees: Array<{ phone?: string | null; name: string; bookingId: string; userId?: string | null }>;
};

/** Status yang masih boleh menjalani tiap tindakan staf; selalu dipasangkan dengan klaim versi. */
const STATUS_ALLOWED: Record<
  'assign' | 'update' | 'publish' | 'cancel' | 'complete',
  readonly ClassSlotStatus[]
> = {
  assign: [ClassSlotStatus.DRAFT, ClassSlotStatus.PUBLISHED, ClassSlotStatus.CONFIRMED],
  update: [ClassSlotStatus.DRAFT, ClassSlotStatus.PUBLISHED, ClassSlotStatus.CONFIRMED],
  publish: [ClassSlotStatus.DRAFT],
  cancel: [ClassSlotStatus.DRAFT, ClassSlotStatus.PUBLISHED, ClassSlotStatus.CONFIRMED],
  // Kelas Terbit juga bisa diselesaikan: konfirmasi kuota (auto-cancel) tidak selalu aktif, dan
  // tanpa penyelesaian sesi member tidak pernah terpotong.
  complete: [ClassSlotStatus.PUBLISHED, ClassSlotStatus.CONFIRMED],
};

/** Kapasitas cabang + tipe kelas dari Data Master, atau null bila belum diatur. */
async function kapasitasCabang(tx: any, branchId: string, classTypeId: string) {
  if (typeof tx.kapasitasKelasCabang?.findUnique !== 'function') return null;
  const row = await bacaOpsional<{ capacity: number } | null>(
    'kapasitas_kelas_cabang',
    () =>
      tx.kapasitasKelasCabang.findUnique({
        where: { branchId_classTypeId: { branchId, classTypeId } },
        select: { capacity: true },
      }),
    null,
  );
  return row?.capacity ?? null;
}

const VIEW_INCLUDE = {
  branch: true,
  studio: true,
  room: true,
  classType: true,
  instructor: { include: { profile: true } },
  ...HITUNG_TERISI,
} satisfies Prisma.SlotKelasInclude;

function instant(value: string) {
  if (!OFFSET.test(value)) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
  const result = new Date(value);
  if (Number.isNaN(result.getTime()))
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
  return result;
}

function decodeCursor(value?: string): { at: Date; id: string } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString()) as {
      at: string;
      id: string;
    };
    if (!UUID.test(parsed.id)) throw new Error();
    return { at: instant(parsed.at), id: parsed.id };
  } catch {
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
  }
}

const encodeCursor = (at: Date, id: string) =>
  Buffer.from(JSON.stringify({ at: at.toISOString(), id })).toString('base64url');

export function classCompletionControlHash(
  bookings: Array<{
    id: string;
    status: string;
    attendance?: { id: string } | null;
  }>,
) {
  const projection = bookings
    .map((booking) => ({
      id: booking.id,
      status: booking.status,
      attended: Boolean(booking.attendance),
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
  return createHash('sha256').update(JSON.stringify(projection)).digest('hex');
}


/** Jeda bagi staf untuk mencatat presensi susulan sebelum kelas tanpa presensi diselesaikan otomatis. */
export const JEDA_TANPA_PRESENSI_JAM = 24;
@Injectable()
export class ClassSlotService {
  private readonly logger = new Logger(ClassSlotService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    private readonly idempotency: IdempotencyService,
    private readonly config: RuntimeConfigService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly whatsapp?: WhatsAppGatewayService,
    @Optional() private readonly notificationWriter?: NotificationWriterService,
  ) {}

  /** Jejak audit permanen untuk perubahan kelas; ikut transaksi sehingga batal bersama perubahannya. */
  private auditSlot(
    tx: Tx,
    principal: SessionPrincipal,
    correlationId: string,
    action: string,
    slot: { id: string; branchId: string },
    before: Prisma.InputJsonValue | undefined,
    after: Prisma.InputJsonValue | undefined,
    reason?: string | null,
  ) {
    return this.audit?.catat(tx, {
      actorId: principal.userId || undefined,
      branchId: slot.branchId,
      correlationId,
      action,
      objectType: 'ClassSlot',
      objectId: slot.id,
      reason,
      beforeMasked: before,
      afterMasked: after,
    });
  }

  private scope(principal: SessionPrincipal, branchId: string, capability: string) {
    if (
      !this.policy.hasCapability(principal, 'branch:all', branchId) &&
      !this.policy.hasCapability(principal, capability, branchId)
    )
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  private isSuperOwner(principal: SessionPrincipal) {
    return principal.roles.some((r) => canonicalRole(r.role) === 'SUPER_OWNER');
  }

  private manage(principal: SessionPrincipal) {
    this.policy.requireCapability(principal.capabilities, 'class-slot:manage');
  }

  /**
   * Selesaikan kelas: staf dengan `class-slot:manage` (dan branch scope), ATAU instruktur pemilik
   * slot ini dengan `attendance:self` (Aturan #1 — instruktur menandai kelasnya sendiri selesai).
   */
  private authorizeCompletion(principal: SessionPrincipal, slot: { instructorId: string | null; branchId: string }) {
    const isOwningInstructor =
      principal.capabilities.includes('attendance:self') &&
      slot.instructorId !== null &&
      slot.instructorId === principal.userId;
    if (isOwningInstructor) return;
    this.manage(principal);
    this.scope(principal, slot.branchId, 'class-slot:manage');
  }

  private view(slot: any) {
    return {
      id: slot.id,
      branchId: slot.branchId,
      classTypeId: slot.classTypeId,
      studioId: slot.studioId,
      roomId: slot.roomId ?? null,
      instructorUserId: slot.instructorId ?? null,
      instructorId: slot.instructorId ?? null,
      startAt: slot.startAt,
      endAt: slot.endAt,
      timezone: slot.branch?.timezone ?? 'Asia/Jakarta',
      capacity: slot.capacity,
      bookedCount: terisi(slot),
      minimumQuota: slot.classType?.minimumQuota ?? 1,
      bookingCutoffHours: slot.bookingCutoffHours ?? null,
      status: slot.status,
      cancellationReasonCode: slot.cancellationReason ?? null,
      cancellationReason: slot.cancellationReason ?? null,
      notes: slot.notes ?? null,
      version: slot.version ?? 1,
      branch: cabangPublik(slot.branch),
      studio: slot.studio,
      room: slot.room,
      classType: slot.classType,
      instructor: instrukturPublik(slot.instructor),
      instructorAttendance: slot.instructorAttendance ?? null,
    };
  }

  /** Versi wajib untuk tindakan staf; tanpa itu form usang bisa menimpa perubahan orang lain. */
  private requireVersion(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'expectedVersion', issue: 'REQUIRED' },
      ]);
    return value;
  }

  /**
   * Versi opsional untuk tindakan yang tidak mengubah status kelas (tetapkan instruktur, ubah draf): bila dikirim
   * tetap diperiksa, bila tidak, penjaga status saja yang berlaku.
   */
  private optionalVersion(value: unknown): number | undefined {
    return value === undefined || value === null ? undefined : this.requireVersion(value);
  }

  /** Pemeriksaan awal dengan pesan jelas; klaim atomik di `claim` tetap penentu akhir bila ada balapan. */
  private assertClaimable(
    slot: { status: ClassSlotStatus; version: number },
    expectedVersion: number | undefined,
    allowed: readonly ClassSlotStatus[],
  ) {
    if (!allowed.includes(slot.status))
      throw new ApiProblem('INVALID_STATE_TRANSITION', HttpStatus.CONFLICT);
    if (expectedVersion !== undefined && slot.version !== expectedVersion)
      throw new ApiProblem('STALE_VERSION', HttpStatus.CONFLICT);
  }

  /** Menulis perubahan hanya jika versi dan status masih seperti yang dilihat staf, lalu menaikkan versi. */
  private async claim(
    tx: Tx,
    id: string,
    expectedVersion: number | undefined,
    allowed: readonly ClassSlotStatus[],
    data: Prisma.SlotKelasUncheckedUpdateManyInput,
  ) {
    const claimed = await tx.slotKelas.updateMany({
      where: {
        id,
        ...(expectedVersion !== undefined ? { version: expectedVersion } : {}),
        status: { in: [...allowed] },
      },
      data: { ...data, version: { increment: 1 } },
    });
    if (claimed.count === 1) return;
    const current = await tx.slotKelas.findUnique({ where: { id }, select: { status: true } });
    if (!current) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    throw new ApiProblem(
      allowed.includes(current.status) ? 'STALE_VERSION' : 'INVALID_STATE_TRANSITION',
      HttpStatus.CONFLICT,
    );
  }

  private async viewOf(tx: Tx, id: string) {
    return this.view(
      await tx.slotKelas.findUniqueOrThrow({ where: { id }, include: VIEW_INCLUDE }),
    );
  }

  async list(
    principal: SessionPrincipal,
    input: {
      branchId?: string;
      status?: string;
      from?: string;
      until?: string;
      cursor?: string;
      limit?: number;
      includeHistorical?: boolean;
      /** Hanya kelas yang diajar pemanggil (Jadwal Saya instruktur), supaya batas 500 tidak terpakai kelas orang lain. */
      mine?: boolean;
    },
  ) {
    this.policy.requireCapability(principal.capabilities, 'class-slot:read');
    if (input.branchId) {
      this.scope(principal, input.branchId, 'class-slot:read');
    }

    const from = input.from ? instant(input.from) : undefined;
    const until = input.until ? instant(input.until) : undefined;
    if (from && until && from >= until)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);

    const cursor = decodeCursor(input.cursor);
    const limit = Math.min(Math.max(1, Number(input.limit ?? PAGE_SIZE)), 500);

    // Staf penjadwalan melihat semua status. Instruktur/coach (`class:assigned:read`) melihat jadwal
    // yang dipublikasikan plus kelasnya sendiri di status apa pun (mis. CONFIRMED untuk
    // diselesaikan) — tidak pernah draft/batal milik instruktur lain. Customer hanya PUBLISHED.
    // Untuk keduanya, pembatasan di-AND dengan filter `status` klien agar filter tidak melebarkannya.
    // Peran lain (mis. Owner) tetap: PUBLISHED secara bawaan, status lain hanya lewat filter eksplisit.
    const caps = principal.capabilities;
    let visibility: Prisma.SlotKelasWhereInput | undefined;
    let defaultStatus: Prisma.SlotKelasWhereInput = {};
    if (!caps.includes('class-slot:manage')) {
      if (caps.includes('class:assigned:read')) {
        visibility = { OR: [{ status: ClassSlotStatus.PUBLISHED }, { instructorId: principal.userId }] };
      } else if (caps.includes('customer:self')) {
        visibility = { status: ClassSlotStatus.PUBLISHED };
      } else {
        defaultStatus = { status: ClassSlotStatus.PUBLISHED };
      }
    }
    const where: Prisma.SlotKelasWhereInput = {
      ...(input.branchId ? { branchId: input.branchId } : {}),
      ...(input.mine ? { instructorId: principal.userId } : {}),
      ...(input.status ? { status: input.status as ClassSlotStatus } : defaultStatus),
      ...(from ? { endAt: { gt: from } } : {}),
      ...(until ? { startAt: { lt: until } } : {}),
      ...(cursor
        ? {
            OR: [
              { startAt: { lt: cursor.at } },
              { startAt: cursor.at, id: { lt: cursor.id } },
            ],
          }
        : {}),
      ...(visibility ? { AND: [visibility] } : {}),
    };

    const isCalendarWindow = Boolean(from && until && !cursor);
    const orderBy: Prisma.SlotKelasOrderByWithRelationInput[] = isCalendarWindow
      ? [{ startAt: 'asc' }, { id: 'asc' }]
      : [{ startAt: 'desc' }, { id: 'desc' }];

    const slots = await this.db.slotKelas.findMany({
      where,
      include: {
        branch: true,
        studio: true,
        room: true,
        classType: true,
        instructor: { include: { profile: true } },
        instructorAttendance: { select: { checkedInAt: true, method: true } },
        ...HITUNG_TERISI,
      },
      orderBy,
      take: limit + 1,
    });

    const hasMore = slots.length > limit;
    const items = slots.slice(0, limit);
    const last = items.at(-1);

    return {
      items: items.map((slot) => this.view(slot)),
      page: {
        hasMore,
        nextCursor: hasMore && last ? encodeCursor(last.startAt, last.id) : null,
      },
    };
  }

  /**
   * Riwayat kelas yang sudah lewat untuk staf: hitungan peserta per status, presensi instruktur,
   * dan honor, supaya kelas yang belum selesai atau belum terverifikasi mudah ditemukan.
   */
  async riwayat(
    principal: SessionPrincipal,
    input: {
      branchId?: string;
      from?: string;
      until?: string;
      status?: string;
      tanpaPresensi?: boolean;
      limit?: number;
    },
    now = new Date(),
  ) {
    this.manage(principal);
    if (input.branchId) this.scope(principal, input.branchId, 'class-slot:manage');
    const global = principal.capabilities.includes('branch:all');
    if (!input.branchId && !global && principal.branchIds.length === 0)
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
    const until = input.until ? instant(input.until) : now;
    const from = input.from ? instant(input.from) : new Date(until.getTime() - 30 * 86_400_000);
    if (from >= until) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    if (input.status && !(input.status in ClassSlotStatus))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    const limit = Math.min(Math.max(1, Number(input.limit ?? 200)), 500);

    const slots = await this.db.slotKelas.findMany({
      where: {
        ...(input.branchId
          ? { branchId: input.branchId }
          : global
            ? {}
            : { branchId: { in: principal.branchIds } }),
        startAt: { gte: from },
        endAt: { lt: until < now ? until : now },
        ...(input.status ? { status: input.status as ClassSlotStatus } : {}),
        ...(input.tanpaPresensi
          ? { instructorId: { not: null }, instructorAttendance: { is: null } }
          : {}),
      },
      include: {
        branch: { select: { name: true, timezone: true } },
        classType: { select: { name: true } },
        instructor: { select: { displayName: true } },
        instructorAttendance: { select: { checkedInAt: true, method: true } },
      },
      orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });

    const grup = slots.length
      ? await this.db.pemesananKelas.groupBy({
          by: ['classSlotId', 'status'],
          where: { classSlotId: { in: slots.map((slot) => slot.id) } },
          _count: { _all: true },
        })
      : [];
    const hitung = (id: string, status: string) =>
      grup.find((g) => g.classSlotId === id && g.status === status)?._count._all ?? 0;

    return {
      items: slots.map((slot) => ({
        id: slot.id,
        branchId: slot.branchId,
        branchName: slot.branch.name,
        timezone: slot.branch.timezone,
        classTypeName: slot.classType.name,
        instructorId: slot.instructorId,
        instructorName: slot.instructor?.displayName ?? null,
        startAt: slot.startAt.toISOString(),
        endAt: slot.endAt.toISOString(),
        status: slot.status,
        version: slot.version ?? 1,
        capacity: slot.capacity,
        attendedCount: hitung(slot.id, 'ATTENDED'),
        noShowCount: hitung(slot.id, 'NO_SHOW'),
        bookedCount: hitung(slot.id, 'BOOKED'),
        cancelledCount: hitung(slot.id, 'CANCELLED'),
        instructorAttendance: slot.instructorAttendance
          ? {
              checkedInAt: slot.instructorAttendance.checkedInAt.toISOString(),
              method: slot.instructorAttendance.method,
            }
          : null,
      })),
      truncated: slots.length === limit,
    };
  }

  async create(
    principal: SessionPrincipal,
    input: {
      branchId: string;
      classTypeId: string;
      studioId: string;
      roomId?: string;
      instructorUserId?: string;
      startAt: string;
      endAt: string;
      capacity?: number;
      bookingCutoffHours?: number | null;
    },
    key: string,
    _correlationId: string,
  ) {
    this.manage(principal);
    this.validateKey(key);
    if (
      !UUID.test(input.branchId) ||
      !UUID.test(input.classTypeId) ||
      !UUID.test(input.studioId) ||
      (input.roomId && !UUID.test(input.roomId)) ||
      (input.instructorUserId && !UUID.test(input.instructorUserId))
    )
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);

    const startAt = instant(input.startAt);
    const endAt = instant(input.endAt);
    if (startAt >= endAt) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);

    return this.execute(
      principal,
      `class-slot:create:${principal.userId}`,
      key,
      input,
      HttpStatus.CREATED,
      async (tx) => {
        this.scope(principal, input.branchId, 'class-slot:manage');
        const [branch, classType, studio, room] = await Promise.all([
          tx.cabang.findUnique({ where: { id: input.branchId } }),
          tx.jenisKelas.findUnique({ where: { id: input.classTypeId } }),
          tx.studio.findUnique({ where: { id: input.studioId } }),
          input.roomId ? tx.ruangan.findUnique({ where: { id: input.roomId } }) : null,
        ]);

        if (!branch?.active || !classType?.active || !studio?.active)
          throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
        // Studio dan ruangan harus milik cabang kelas; tanpa ini kelas bisa tersimpan di cabang lain
        // dan muncul di timetable yang salah.
        if (studio.branchId !== branch.id || (room && room.studioId !== studio.id))
          throw new ApiProblem('STUDIO_BRANCH_MISMATCH', HttpStatus.UNPROCESSABLE_ENTITY);

        const collisionConditions: Prisma.SlotKelasWhereInput[] = [];
        if (room?.id) {
          collisionConditions.push({ studioId: studio.id, roomId: room.id });
        } else {
          collisionConditions.push({ studioId: studio.id });
        }
        if (input.instructorUserId) {
          collisionConditions.push({ instructorId: input.instructorUserId });
        }

        const collision = await tx.slotKelas.findFirst({
          where: {
            status: { not: ClassSlotStatus.CANCELLED },
            startAt: { lt: endAt },
            endAt: { gt: startAt },
            OR: collisionConditions,
          },
          include: {
            classType: { select: { name: true } },
            branch: { select: { name: true, timezone: true } },
          },
        });
        if (collision) throw bentrokJadwal(collision, input.instructorUserId ?? null);

        const inputCapacity = (input as any).capacity;
        let effectiveCapacity: number;
        if (inputCapacity !== undefined && inputCapacity !== null) {
          const parsed = Number(inputCapacity);
          if (room && room.capacityBed > 0 && parsed > room.capacityBed) {
            throw new ApiProblem(
              'CAPACITY_EXCEEDS_ROOM_LIMIT',
              HttpStatus.BAD_REQUEST,
              false,
              [{ field: 'capacity', issue: `EXCEEDS_ROOM_CAPACITY_BED_${room.capacityBed}` }],
            );
          }
          effectiveCapacity = parsed;
        } else {
          // Kapasitas yang diatur di Data Master untuk cabang + tipe kelas ini menang.
          const diatur = await kapasitasCabang(tx, branch.id, classType.id);
          const defaultCap = classType.defaultCapacity ?? 8;
          effectiveCapacity =
            diatur ??
            (room && room.capacityBed > 0 ? Math.min(defaultCap, room.capacityBed) : defaultCap);
        }

        const slot = await tx.slotKelas.create({
          data: {
            id: newId(),
            branchId: branch.id,
            classTypeId: classType.id,
            studioId: studio.id,
            roomId: room?.id ?? null,
            instructorId: input.instructorUserId ?? null,
            startAt,
            endAt,
            capacity: effectiveCapacity,
            bookingCutoffHours: input.bookingCutoffHours !== undefined && input.bookingCutoffHours !== null ? Number(input.bookingCutoffHours) : null,
            bookedCount: 0,
            status: ClassSlotStatus.DRAFT,
          },
          include: {
            branch: true,
            studio: true,
            room: true,
            classType: true,
            instructor: { include: { profile: true } },
            ...HITUNG_TERISI,
          },
        });

        await this.auditSlot(
          tx, principal, _correlationId, 'class_slot.created', slot, undefined,
          {
            status: ClassSlotStatus.DRAFT,
            classTypeId: classType.id,
            studioId: studio.id,
            roomId: room?.id ?? null,
            instructorUserId: input.instructorUserId ?? null,
            startAt: startAt.toISOString(),
            capacity: effectiveCapacity,
          },
        );

        if (this.notificationWriter && slot.instructorId) {
          const className = slot.classType?.name ?? 'Pilates';
          const branchName = slot.branch?.name ?? 'Studio';
          const timeStr = tanggalServer(slot.startAt, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: slot.branch?.timezone || 'Asia/Jakarta',
          });

          void this.notificationWriter
            .writeForUser(tx, {
              userId: slot.instructorId,
              branchId: slot.branchId,
              eventKey: `instructor.assigned:${slot.id}:${slot.instructorId}`,
              category: 'SCHEDULE',
              tone: 'INFO',
              title: teks('Penugasan Mengajar Baru'),
              message: teks('Anda dijadwalkan mengajar kelas "{kelas}" di {cabang} pada {waktu}.', {
                kelas: className,
                cabang: branchName,
                waktu: timeStr,
              }),
              href: '/workspace/classes',
            })
            .catch(() => {});
        }

        return this.view(slot);
      },
    );
  }

  async assign(
    principal: SessionPrincipal,
    id: string,
    input: { instructorUserId: string; expectedVersion?: number },
    key: string,
    _correlationId: string,
  ) {
    this.manage(principal);
    this.validateKey(key);
    if (!UUID.test(id) || !UUID.test(input.instructorUserId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    const expectedVersion = this.optionalVersion(input.expectedVersion);

    return this.execute(
      principal,
      `class-slot:assign:${id}`,
      key,
      input,
      HttpStatus.OK,
      async (tx) => {
        const slot = await tx.slotKelas.findUnique({ where: { id } });
        if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
        this.scope(principal, slot.branchId, 'class-slot:manage');
        const isSuperOwner = principal.roles.some((r) => r.role === 'SUPER_OWNER');
        const allowedStatuses = isSuperOwner
          ? [...STATUS_ALLOWED.assign, ClassSlotStatus.COMPLETED]
          : STATUS_ALLOWED.assign;
        this.assertClaimable(slot, expectedVersion, allowedStatuses);

        const instructorCollision = await tx.slotKelas.findFirst({
          where: {
            id: { not: slot.id },
            instructorId: input.instructorUserId,
            status: { not: ClassSlotStatus.CANCELLED },
            startAt: { lt: slot.endAt },
            endAt: { gt: slot.startAt },
          },
          include: {
            classType: { select: { name: true } },
            branch: { select: { name: true, timezone: true } },
          },
        });
        if (instructorCollision) throw bentrokJadwal(instructorCollision, input.instructorUserId);

        await this.claim(tx, id, expectedVersion, allowedStatuses, {
          instructorId: input.instructorUserId,
        });
        await this.auditSlot(
          tx, principal, _correlationId, 'class_slot.instructor_assigned', slot,
          { instructorId: slot.instructorId, status: slot.status },
          { instructorId: input.instructorUserId },
        );

        if (this.notificationWriter && input.instructorUserId && input.instructorUserId !== slot.instructorId) {
          const slotDetails = await tx.slotKelas.findUnique({
            where: { id },
            include: { branch: true, classType: true },
          });
          if (slotDetails) {
            const className = slotDetails.classType?.name ?? 'Pilates';
            const branchName = slotDetails.branch?.name ?? 'Studio';
            const timeStr = tanggalServer(slotDetails.startAt, {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: slotDetails.branch?.timezone || 'Asia/Jakarta',
            });

            void this.notificationWriter
              .writeForUser(tx, {
                userId: input.instructorUserId,
                branchId: slotDetails.branchId,
                eventKey: `instructor.assigned:${id}:${input.instructorUserId}`,
                category: 'SCHEDULE',
                tone: 'INFO',
                title: teks('Penugasan Mengajar Baru'),
                message: teks('Anda dijadwalkan mengajar kelas "{kelas}" di {cabang} pada {waktu}.', {
                  kelas: className,
                  cabang: branchName,
                  waktu: timeStr,
                }),
                href: '/workspace/classes',
              })
              .catch(() => {});
          }
        }

        return this.viewOf(tx, id);
      },
    );
  }

  async update(
    principal: SessionPrincipal,
    id: string,
    input: {
      classTypeId: string;
      studioId?: string;
      roomId?: string | null;
      instructorUserId?: string | null;
      startAt: string;
      endAt: string;
      capacity?: number;
      bookingCutoffHours?: number | null;
      expectedVersion?: number;
      reason?: string;
    },
    key: string,
    _correlationId: string,
  ) {
    this.manage(principal);
    this.validateKey(key);
    if (!UUID.test(id) || !UUID.test(input.classTypeId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    if (input.studioId != null && input.studioId !== '' && !UUID.test(input.studioId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    if (input.roomId != null && input.roomId !== '' && !UUID.test(input.roomId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    if (input.instructorUserId != null && input.instructorUserId !== '' && !UUID.test(input.instructorUserId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    const expectedVersion = this.optionalVersion(input.expectedVersion);

    const startAt = instant(input.startAt);
    const endAt = instant(input.endAt);
    if (startAt >= endAt) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);

    return this.execute(
      principal,
      `class-slot:update:${id}`,
      key,
      input,
      HttpStatus.OK,
      async (tx) => {
        const slot = await tx.slotKelas.findUnique({
          where: { id },
          include: { bookings: { where: { status: 'BOOKED' }, select: { id: true } } },
        });
        if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
        this.scope(principal, slot.branchId, 'class-slot:manage');
        const isSuperOwner = principal.roles.some((r) => r.role === 'SUPER_OWNER');
        const allowedStatuses = isSuperOwner
          ? [...STATUS_ALLOWED.update, ClassSlotStatus.COMPLETED]
          : STATUS_ALLOWED.update;
        this.assertClaimable(slot, expectedVersion, allowedStatuses);

        const targetStudioId =
          input.studioId !== undefined && input.studioId !== '' ? input.studioId : slot.studioId;
        const targetRoomId = input.roomId !== undefined ? (input.roomId || null) : slot.roomId;

        const hasBookings = slot.bookedCount > 0 || (slot.bookings && slot.bookings.length > 0);
        const scheduleOrTypeChanged =
          input.classTypeId !== slot.classTypeId ||
          startAt.getTime() !== slot.startAt.getTime() ||
          endAt.getTime() !== slot.endAt.getTime() ||
          (targetStudioId && targetStudioId !== slot.studioId) ||
          (targetRoomId !== undefined && targetRoomId !== slot.roomId);

        const isCapacityAdjustment =
          input.capacity !== undefined &&
          input.capacity !== null &&
          (input.capacity as any) !== '' &&
          Number(input.capacity) !== slot.capacity &&
          !scheduleOrTypeChanged;

        if (
          !isSuperOwner &&
          (slot.status === ClassSlotStatus.PUBLISHED || slot.status === ClassSlotStatus.CONFIRMED) &&
          hasBookings &&
          !isCapacityAdjustment
        ) {
          throw new ApiProblem('CLASS_SLOT_HAS_BOOKINGS', HttpStatus.CONFLICT, false, [
            {
              field: 'classSlotId',
              issue: 'Tipe kelas atau jadwal tidak dapat diubah karena sudah ada peserta yang memesan.',
            },
          ]);
        }
        if (targetStudioId && targetStudioId !== slot.studioId && tx.studio?.findUnique) {
          const studioBaru = await tx.studio.findUnique({ where: { id: targetStudioId } });
          if (!studioBaru) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
          if (studioBaru.branchId !== slot.branchId)
            throw new ApiProblem('STUDIO_BRANCH_MISMATCH', HttpStatus.UNPROCESSABLE_ENTITY);
        }

        let room = null;
        if (targetRoomId && (tx as any).ruangan) {
          room = await (tx as any).ruangan.findUnique({ where: { id: targetRoomId } });
          if (!room || room.studioId !== targetStudioId) {
            throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
          }
        }

        const classType = (tx as any).jenisKelas
          ? await (tx as any).jenisKelas.findUnique({ where: { id: input.classTypeId } })
          : null;
        if ((tx as any).jenisKelas && !classType) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);

        let effectiveCapacity: number;
        if (input.capacity !== undefined && input.capacity !== null && (input.capacity as any) !== "") {
          const customCap = Number(input.capacity);
          if (!Number.isInteger(customCap) || customCap < 1) {
            throw new ApiProblem("VALIDATION_ERROR", HttpStatus.BAD_REQUEST, false, [
              { field: "capacity", issue: "CAPACITY_MUST_BE_POSITIVE_INTEGER" },
            ]);
          }
          const currentBooked = terisi(slot);
          if (customCap < currentBooked) {
            throw new ApiProblem("CAPACITY_BELOW_BOOKED_COUNT", HttpStatus.CONFLICT, false, [
              { field: "capacity", issue: `Kapasitas baru (${customCap}) tidak boleh di bawah jumlah peserta yang sudah booking (${currentBooked}).` },
            ]);
          }
          if (room && room.capacityBed > 0 && customCap > room.capacityBed) {
            throw new ApiProblem("CAPACITY_EXCEEDS_ROOM_LIMIT", HttpStatus.BAD_REQUEST, false, [
              { field: "capacity", issue: `EXCEEDS_ROOM_CAPACITY_BED_${room.capacityBed}` },
            ]);
          }
          effectiveCapacity = customCap;
        } else {
          const defaultCap = classType?.defaultCapacity ?? 8;
          const diatur = await kapasitasCabang(tx, slot.branchId, input.classTypeId);
          effectiveCapacity =
            diatur ??
            (room && room.capacityBed > 0 ? Math.min(defaultCap, room.capacityBed) : defaultCap);
        }

        const targetCutoffHours =
          input.bookingCutoffHours !== undefined
            ? (input.bookingCutoffHours !== null && (input.bookingCutoffHours as any) !== ""
                ? Number(input.bookingCutoffHours)
                : null)
            : slot.bookingCutoffHours;

        // Instruktur yang tidak dikirim tetap dipertahankan; hanya `null` eksplisit yang mengosongkannya.
        const targetInstructorId =
          input.instructorUserId !== undefined
            ? (input.instructorUserId || null)
            : slot.instructorId;
        const updateCollisionConditions: Prisma.SlotKelasWhereInput[] = [];
        if (targetRoomId) {
          updateCollisionConditions.push({ studioId: targetStudioId, roomId: targetRoomId });
        } else {
          updateCollisionConditions.push({ studioId: targetStudioId });
        }
        if (targetInstructorId) {
          updateCollisionConditions.push({ instructorId: targetInstructorId });
        }

        const updateCollision = await tx.slotKelas.findFirst({
          where: {
            id: { not: slot.id },
            status: { not: ClassSlotStatus.CANCELLED },
            startAt: { lt: endAt },
            endAt: { gt: startAt },
            OR: updateCollisionConditions,
          },
          include: {
            classType: { select: { name: true } },
            branch: { select: { name: true, timezone: true } },
          },
        });
        if (updateCollision) throw bentrokJadwal(updateCollision, targetInstructorId ?? null);

        await this.claim(tx, id, expectedVersion, allowedStatuses, {
          classTypeId: input.classTypeId,
          instructorId: targetInstructorId,
          studioId: targetStudioId,
          roomId: targetRoomId,
          capacity: effectiveCapacity,
          bookingCutoffHours: targetCutoffHours,
          startAt,
          endAt,
          notes: input.reason ?? slot.notes,
        });
        const isOverrideBySuperOwner =
          isSuperOwner && (hasBookings || slot.status === ClassSlotStatus.COMPLETED);
        await this.auditSlot(
          tx,
          principal,
          _correlationId,
          isOverrideBySuperOwner
            ? 'class_slot.override_updated_by_super_owner'
            : 'class_slot.updated',
          slot,
          {
            classTypeId: slot.classTypeId,
            instructorId: slot.instructorId,
            studioId: slot.studioId,
            roomId: slot.roomId,
            startAt: slot.startAt.toISOString(),
            endAt: slot.endAt.toISOString(),
            status: slot.status,
            bookedCount: slot.bookedCount,
          },
          {
            classTypeId: input.classTypeId,
            instructorId: targetInstructorId,
            studioId: targetStudioId,
            roomId: targetRoomId,
            startAt: startAt.toISOString(),
            endAt: endAt.toISOString(),
            ...(isOverrideBySuperOwner ? { overrideBySuperOwner: true } : {}),
          },
          input.reason,
        );

        if (this.notificationWriter && targetInstructorId && targetInstructorId !== slot.instructorId) {
          const updatedSlot = await tx.slotKelas.findUnique({
            where: { id },
            include: { branch: true, classType: true },
          });
          if (updatedSlot) {
            const className = updatedSlot.classType?.name ?? 'Pilates';
            const branchName = updatedSlot.branch?.name ?? 'Studio';
            const timeStr = tanggalServer(updatedSlot.startAt, {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: updatedSlot.branch?.timezone || 'Asia/Jakarta',
            });

            void this.notificationWriter
              .writeForUser(tx, {
                userId: targetInstructorId,
                branchId: updatedSlot.branchId,
                eventKey: `instructor.assigned:${id}:${targetInstructorId}`,
                category: 'SCHEDULE',
                tone: 'INFO',
                title: teks('Penugasan Mengajar Baru'),
                message: teks('Anda dijadwalkan mengajar kelas "{kelas}" di {cabang} pada {waktu}.', {
                  kelas: className,
                  cabang: branchName,
                  waktu: timeStr,
                }),
                href: '/workspace/classes',
              })
              .catch(() => {});
          }
        }

        return this.viewOf(tx, id);
      },
    );
  }

  async publish(
    principal: SessionPrincipal,
    id: string,
    input: { expectedVersion?: number },
    key: string,
    _correlationId: string,
  ) {
    this.manage(principal);
    this.validateKey(key);
    const expectedVersion = this.requireVersion(input?.expectedVersion);

    return this.execute(
      principal,
      `class-slot:publish:${id}`,
      key,
      input,
      HttpStatus.OK,
      async (tx) => {
        const slot = await tx.slotKelas.findUnique({ where: { id } });
        if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
        this.scope(principal, slot.branchId, 'class-slot:manage');
        this.assertClaimable(slot, expectedVersion, STATUS_ALLOWED.publish);
        // Kelas tanpa instruktur tidak boleh dibuka untuk booking.
        if (!slot.instructorId)
          throw new ApiProblem('INSTRUCTOR_REQUIRED', HttpStatus.UNPROCESSABLE_ENTITY, false, [
            { field: 'instructorUserId', issue: 'INSTRUCTOR_REQUIRED' },
          ]);

        await this.claim(tx, id, expectedVersion, STATUS_ALLOWED.publish, {
          status: ClassSlotStatus.PUBLISHED,
        });
        await this.auditSlot(
          tx, principal, _correlationId, 'class_slot.published', slot,
          { status: slot.status },
          { status: ClassSlotStatus.PUBLISHED },
        );
        return this.viewOf(tx, id);
      },
    );
  }

  /** Manager/Owner cabang atau Super Owner: boleh membatalkan kelas berpeserta langsung dan memutus pengajuan. */
  private penyetujuBatal(principal: SessionPrincipal, branchId: string) {
    return (
      this.isSuperOwner(principal) ||
      this.policy.hasCapability(principal, CAP_PUTUS_PEMBATALAN, branchId)
    );
  }

  async cancel(
    principal: SessionPrincipal,
    id: string,
    input: {
      reasonCode: ClassSlotCancellationReason;
      expectedVersion?: number;
      note?: string;
      notifyParticipants?: boolean;
      overridePaidPayroll?: boolean;
    },
    key: string,
    _correlationId: string,
    now = new Date(),
  ) {
    this.manage(principal);
    this.validateKey(key);
    const expectedVersion = this.requireVersion(input?.expectedVersion);
    // Membatalkan kelas wajib punya alasan: kode yang dikenal, dan "lainnya" wajib disertai catatan.
    if (!CANCELLATION_REASONS.includes(input?.reasonCode))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'reasonCode', issue: input?.reasonCode ? 'INVALID' : 'REQUIRED' },
      ]);
    const note =
      input.reasonCode === 'OTHER_REVIEW_REQUIRED'
        ? requireReason(input.note, 'note')
        : input.note?.trim() || undefined;

    let notificationPayload: PayloadPembatalan | null = null;
    let pengajuanBaru: string | null = null;
    let kirimWa = false;
    let status: number = HttpStatus.OK;

    const result = await this.execute(
      principal,
      `class-slot:cancel:${id}`,
      key,
      input,
      () => status,
      async (tx) => {
        const superOwner = this.isSuperOwner(principal);
        const slot = await this.muatSlotUntukBatal(tx, id, superOwner);
        this.scope(principal, slot.branchId, 'class-slot:manage');
        const allowedStatuses = superOwner
          ? [...STATUS_ALLOWED.cancel, ClassSlotStatus.COMPLETED]
          : STATUS_ALLOWED.cancel;
        // Kelas batal tidak boleh dibatalkan lagi. Kelas COMPLETED hanya boleh dibatalkan Super Admin.
        this.assertClaimable(slot, expectedVersion, allowedStatuses);
        const wasCompleted = slot.status === ClassSlotStatus.COMPLETED;
        const resolvedNote = wasCompleted ? requireReason(input.note, 'note') : note;

        let payrollAlreadyPaid = false;
        let payrollPeriod: string | undefined;
        if (wasCompleted && slot.instructorId) {
          const adaHonor =
            typeof (tx as any).pembayaranHonor?.findUnique === 'function' &&
            (await tabelOpsionalAda(tx, 'pembayaran_honor'));
          if (adaHonor) {
            payrollPeriod = periodeBulan(slot.startAt, slot.branch?.timezone || 'Asia/Jakarta');
            const dibayar = await bacaOpsional<{ id: string } | null>(
              'pembayaran_honor',
              () =>
                (tx as any).pembayaranHonor.findUnique({
                  where: {
                    instructorId_periode: {
                      instructorId: slot.instructorId,
                      periode: payrollPeriod,
                    },
                  },
                  select: { id: true },
                }),
              null,
            );
            if (dibayar) {
              payrollAlreadyPaid = true;
              if (input.overridePaidPayroll !== true) {
                throw new ApiProblem('CLASS_CANCEL_PAYROLL_ALREADY_PAID', HttpStatus.CONFLICT, false, [
                  { field: 'overridePaidPayroll', issue: payrollPeriod },
                ]);
              }
            }
          }
        }

        const sudahLewat = slot.endAt.getTime() <= now.getTime();
        kirimWa = sudahLewat
          ? input.notifyParticipants === true
          : input.notifyParticipants !== false;

        // Kelas dengan 2 peserta atau lebih hanya dibatalkan Manager/Owner/Super Owner. Admin mengajukan;
        // kelas berpeserta 0 atau 1 tetap langsung batal (disetujui otomatis).
        const peserta = slot.bookings.length;
        if (
          !wasCompleted &&
          peserta >= MIN_PESERTA_PERLU_PERSETUJUAN &&
          !this.penyetujuBatal(principal, slot.branchId) &&
          (await tabelOpsionalAda(tx, 'pengajuan_batal_kelas'))
        ) {
          const menunggu = await tx.pengajuanBatalKelas.findFirst({
            where: { slotId: slot.id, status: 'MENUNGGU' },
            select: { id: true },
          });
          if (menunggu) throw new ApiProblem('CLASS_CANCEL_ALREADY_REQUESTED', HttpStatus.CONFLICT);
          const pengajuan = await tx.pengajuanBatalKelas.create({
            data: {
              id: newId(),
              slotId: slot.id,
              branchId: slot.branchId,
              requestedById: principal.userId,
              reasonCode: input.reasonCode,
              note: resolvedNote ?? null,
              bookedCount: peserta,
              capacity: slot.capacity,
            },
          });
          await this.auditSlot(
            tx, principal, _correlationId, 'class_slot.cancel_requested', slot,
            { status: slot.status, bookedCount: peserta },
            { pengajuanId: pengajuan.id, bookedCount: peserta, capacity: slot.capacity },
            resolvedNote ? `${input.reasonCode}: ${resolvedNote}` : input.reasonCode,
          );
          pengajuanBaru = pengajuan.id;
          status = HttpStatus.ACCEPTED;
          return {
            ...(await this.viewOf(tx, id)),
            pengajuanBatal: { id: pengajuan.id, status: 'MENUNGGU', bookedCount: peserta, capacity: slot.capacity },
          };
        }

        const pembatalan = await this.jalankanPembatalan(
          tx,
          principal,
          _correlationId,
          slot,
          expectedVersion,
          input.reasonCode,
          resolvedNote,
          wasCompleted
            ? 'OVERRIDE_SUPER_OWNER'
            : peserta <= 1 && !this.penyetujuBatal(principal, slot.branchId)
              ? 'OTOMATIS'
              : 'LANGSUNG',
          undefined,
          {
            allowedStatuses,
            wasCompleted,
            notifyParticipants: kirimWa,
            payrollAlreadyPaid,
            overridePaidPayroll: payrollAlreadyPaid && input.overridePaidPayroll === true,
            payrollPeriod,
            now,
          },
        );
        notificationPayload = pembatalan.payload;
        return {
          ...(await this.viewOf(tx, id)),
          sessionsRestored: pembatalan.sessionsRestored,
          ...(payrollAlreadyPaid ? { payrollAlreadyPaid: true, payrollPeriod } : {}),
        };
      },
    );

    if (pengajuanBaru && !result.replay) await this.kabariPenyetujuBatal(pengajuanBaru);
    if (this.whatsapp && notificationPayload && kirimWa) {
      await this.dispatchCancellationBroadcast(
        notificationPayload,
        input.reasonCode,
        (notificationPayload as PayloadPembatalan).note,
      ).catch((err) => {
        this.logger.warn(`Gagal kirim notifikasi pembatalan manual WA: ${err?.message || err}`);
      });
    }

    return result;
  }

  /**
   * Putuskan pengajuan pembatalan kelas. Disetujui: kelas dibatalkan dengan alasan dari pengajuan, peserta
   * dikabari seperti pembatalan biasa. Ditolak: kelas tetap berjalan. Pengaju dikabari keputusannya.
   */
  async putuskanPengajuanBatal(
    principal: SessionPrincipal,
    pengajuanId: string,
    keputusan: string,
    input: { note?: string },
    correlationId: string,
  ) {
    if (!UUID.test(pengajuanId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (keputusan !== 'approve' && keputusan !== 'reject')
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'decision', issue: 'INVALID' },
      ]);
    if (!(await tabelOpsionalAda(this.db, 'pengajuan_batal_kelas')))
      throw new ApiProblem('FEATURE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    const catatan = typeof input?.note === 'string' ? input.note.trim().slice(0, 500) || null : null;
    const setuju = keputusan === 'approve';

    let payload: PayloadPembatalan | null = null;
    const hasil = await this.db.$transaction(async (tx) => {
      const pengajuan = await tx.pengajuanBatalKelas.findUnique({ where: { id: pengajuanId } });
      if (!pengajuan) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
      if (!this.penyetujuBatal(principal, pengajuan.branchId))
        throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
      // Klaim atomik: dua penyetuju yang menekan bersamaan tidak memproses dua kali.
      const klaim = await tx.pengajuanBatalKelas.updateMany({
        where: { id: pengajuanId, status: 'MENUNGGU' },
        data: {
          status: setuju ? 'DISETUJUI' : 'DITOLAK',
          decidedById: principal.userId,
          decidedAt: new Date(),
          decisionNote: catatan,
        },
      });
      if (klaim.count === 0) throw new ApiProblem('REQUEST_ALREADY_DECIDED', HttpStatus.CONFLICT);

      const slot = await this.muatSlotUntukBatal(tx, pengajuan.slotId);
      if (setuju) {
        // Kelas sudah selesai atau batal sejak diajukan: pengajuan tidak bisa dijalankan lagi.
        if (!STATUS_ALLOWED.cancel.includes(slot.status))
          throw new ApiProblem('CLASS_SLOT_NOT_CANCELLABLE', HttpStatus.CONFLICT);
        const pembatalan = await this.jalankanPembatalan(
          tx, principal, correlationId, slot, slot.version,
          pengajuan.reasonCode as ClassSlotCancellationReason, pengajuan.note ?? undefined, 'DISETUJUI',
          pengajuan.id,
        );
        payload = pembatalan.payload;
      } else {
        await this.auditSlot(
          tx, principal, correlationId, 'class_slot.cancel_request_rejected', slot,
          { pengajuanId: pengajuan.id, status: 'MENUNGGU' },
          { pengajuanId: pengajuan.id, status: 'DITOLAK' },
          catatan,
        );
      }
      await this.kabariPengajuBatal(tx, pengajuan, slot, setuju, catatan);
      return { id: pengajuan.id, status: setuju ? 'DISETUJUI' : 'DITOLAK', slot: await this.viewOf(tx, slot.id) };
    });

    if (this.whatsapp && payload) {
      const p = payload as PayloadPembatalan;
      const alasan = (hasil.slot.cancellationReasonCode ?? 'OTHER_REVIEW_REQUIRED') as ClassSlotCancellationReason;
      await this.dispatchCancellationBroadcast(p, alasan, p.note).catch((err) => {
        this.logger.warn(`Gagal kirim notifikasi pembatalan WA: ${err?.message || err}`);
      });
    }
    return hasil;
  }

  private async muatSlotUntukBatal(tx: Tx, id: string, includeCompleted = false) {
    const bookingStatuses = includeCompleted
      ? (['BOOKED', 'ATTENDED', 'NO_SHOW'] as const)
      : (['BOOKED', 'ATTENDED'] as const);
    const slot = await tx.slotKelas.findUnique({
      where: { id },
      include: {
        bookings: { where: { status: { in: [...bookingStatuses] } }, include: { user: true } },
        classType: true,
        branch: true,
        instructor: true,
      },
    });
    if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    return slot;
  }

  /** Inti pembatalan kelas: status batal, booking dilepas, jejak saldo/pemulihan sesi, audit. */
  private async jalankanPembatalan(
    tx: Tx,
    principal: SessionPrincipal,
    correlationId: string,
    slot: Awaited<ReturnType<ClassSlotService['muatSlotUntukBatal']>>,
    expectedVersion: number,
    reasonCode: ClassSlotCancellationReason,
    note: string | undefined,
    jalur: 'LANGSUNG' | 'OTOMATIS' | 'DISETUJUI' | 'OVERRIDE_SUPER_OWNER',
    pengajuanId?: string,
    opsi: {
      allowedStatuses?: readonly ClassSlotStatus[];
      wasCompleted?: boolean;
      notifyParticipants?: boolean;
      payrollAlreadyPaid?: boolean;
      overridePaidPayroll?: boolean;
      payrollPeriod?: string;
      now?: Date;
    } = {},
  ): Promise<{ payload: PayloadPembatalan; sessionsRestored: number }> {
    const now = opsi.now ?? new Date();
    const wasCompleted = Boolean(opsi.wasCompleted);
    const allowedStatuses = opsi.allowedStatuses ?? STATUS_ALLOWED.cancel;
    const payload: PayloadPembatalan = {
      slotId: slot.id,
      branchId: slot.branchId,
      className: slot.classType?.name || 'Pilates',
      branchName: slot.branch?.name || 'Daily Dose',
      timezone: slot.branch?.timezone || 'Asia/Jakarta',
      startAt: slot.startAt,
      instructorPhone: slot.instructor?.phone,
      instructorName: slot.instructor?.displayName,
      instructorUserId: slot.instructorId,
      note,
      attendees: slot.bookings.map((b) => ({
        bookingId: b.id,
        userId: b.userId ?? b.user?.id ?? null,
        phone: b.user?.phone,
        name: b.user?.displayName || 'Member',
      })),
    };

    await this.claim(tx, slot.id, expectedVersion, allowedStatuses, {
      status: ClassSlotStatus.CANCELLED,
      cancellationReason: reasonCode,
      bookedCount: 0,
    });

    let sessionsRestored = 0;
    for (const booking of slot.bookings) {
      await tx.pemesananKelas.update({
        where: { id: booking.id },
        data: {
          status: 'CANCELLED',
          cancellationReason: reasonCode,
          cancelledAt: now,
          cancelledById: principal.userId || null,
        },
      });

      if (!booking.customerPackageId) continue;

      // Untuk kelas COMPLETED yang dibatalkan Super Admin: hanya pulihkan +1 sesi bila sesi benar-benar
      // sudah terpotong (ada ATTEND di session_ledger), bukan booking migrasi V1, dan belum pernah direfund.
      if (wasCompleted && !booking.bookingNumber?.startsWith('BKG-V1-')) {
        const existingAttend = await tx.sessionLedger.findFirst({
          where: { referenceId: booking.id, type: SessionMutationType.ATTEND },
        });
        const existingRefund = await tx.sessionLedger.findFirst({
          where: {
            referenceId: booking.id,
            type: SessionMutationType.REFUND_AUTOCANCEL,
            amount: { gt: 0 },
          },
        });
        if (existingAttend && !existingRefund) {
          const [terkini] =
            typeof tx.$queryRaw === 'function'
              ? await tx.$queryRaw<
                  {
                    id: string;
                    remainingSessions: number;
                    usedSessions: number;
                    status: CustomerPackageStatus;
                    validUntil: Date | null;
                  }[]
                >`SELECT id, remainingSessions, usedSessions, status, validUntil FROM paket_pelanggan WHERE id = ${booking.customerPackageId} FOR UPDATE`
              : [];
          const customerPkg = terkini
            ? {
                ...terkini,
                remainingSessions: Number(terkini.remainingSessions),
                usedSessions: Number(terkini.usedSessions),
              }
            : await tx.paketPelanggan.findUnique({ where: { id: booking.customerPackageId } });
          if (customerPkg) {
            const remainingAfter = customerPkg.remainingSessions + 1;
            const usedAfter = Math.max(0, customerPkg.usedSessions - 1);
            const bisaAktifKembali =
              customerPkg.status === 'DEPLETED' &&
              (!customerPkg.validUntil || new Date(customerPkg.validUntil).getTime() >= now.getTime());
            await tx.paketPelanggan.update({
              where: { id: customerPkg.id },
              data: {
                remainingSessions: { increment: 1 },
                usedSessions: { set: usedAfter },
                ...(bisaAktifKembali ? { status: 'ACTIVE' } : {}),
              },
            });
            await tx.sessionLedger.create({
              data: {
                customerPackageId: booking.customerPackageId,
                type: SessionMutationType.REFUND_AUTOCANCEL,
                amount: 1,
                balanceAfter: remainingAfter,
                referenceId: booking.id,
                notes: `Pengembalian sesi karena kelas selesai dibatalkan Super Admin (${reasonCode})${note ? `: ${note}` : ''}`.slice(0, 1000),
                createdById: principal.userId || null,
              },
            });
            sessionsRestored += 1;
          }
          continue;
        }
      }

      // Booking yang hanya menahan sesi (belum pernah dipotong): kuota virtual dilepas saat CANCELLED.
      const customerPkg = await tx.paketPelanggan.findUnique({
        where: { id: booking.customerPackageId },
      });
      if (customerPkg) {
        await tx.sessionLedger.create({
          data: {
            customerPackageId: booking.customerPackageId,
            type: SessionMutationType.REFUND_AUTOCANCEL,
            amount: 0,
            balanceAfter: customerPkg.remainingSessions,
            referenceId: booking.id,
            notes: `Manual cancel kelas slot: ${reasonCode}`,
          },
        });
      }
    }

    await this.auditSlot(
      tx,
      principal,
      correlationId,
      wasCompleted ? 'class_slot.override_cancelled_by_super_owner' : 'class_slot.cancelled',
      slot,
      { status: slot.status, bookedCount: slot.bookings.length },
      {
        status: ClassSlotStatus.CANCELLED,
        releasedBookings: slot.bookings.length,
        sessionsRestored,
        persetujuan: jalur,
        ...(opsi.notifyParticipants !== undefined ? { notifyParticipants: opsi.notifyParticipants } : {}),
        ...(opsi.payrollAlreadyPaid
          ? {
              payrollAlreadyPaid: true,
              overridePaidPayroll: Boolean(opsi.overridePaidPayroll),
              ...(opsi.payrollPeriod ? { payrollPeriod: opsi.payrollPeriod } : {}),
            }
          : {}),
        ...(pengajuanId ? { pengajuanId } : {}),
      },
      note ? `${reasonCode}: ${note}` : reasonCode,
    );

    return { payload, sessionsRestored };
  }

  /** Notifikasi "Perlu keputusan" ke Manager cabang, Owner pemilik cabang, dan Super Owner. Pelengkap: gagal tidak membatalkan pengajuan. */
  private async kabariPenyetujuBatal(pengajuanId: string) {
    if (!this.notificationWriter) return;
    try {
      const pengajuan = await this.db.pengajuanBatalKelas.findUnique({ where: { id: pengajuanId } });
      if (!pengajuan) return;
      const slot = await this.db.slotKelas.findUnique({
        where: { id: pengajuan.slotId },
        select: { startAt: true, classType: { select: { name: true } }, branch: { select: { name: true, timezone: true } } },
      });
      const penerima = await this.db.user.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            { role: 'MANAGER', preferredBranchId: pengajuan.branchId },
            { role: 'OWNER', ownedBranches: { some: { branchId: pengajuan.branchId } } },
            { role: { in: ['SUPER_OWNER', 'SUPERADMIN'] } },
          ],
        },
        select: { id: true },
      });
      const waktu = slot
        ? tanggalServer(slot.startAt, { dateStyle: 'medium', timeStyle: 'short', timeZone: slot.branch?.timezone || 'Asia/Jakarta' })
        : '';
      for (const user of penerima) {
        if (user.id === pengajuan.requestedById) continue;
        await this.notificationWriter
          .writeForUser(this.db as unknown as Tx, {
            userId: user.id,
            branchId: pengajuan.branchId,
            eventKey: `class_cancel.requested:${pengajuan.id}`,
            category: 'APPROVAL',
            tone: 'WARNING',
            title: teks('Pembatalan kelas menunggu persetujuan'),
            message: teks('Kelas {kelas} di {cabang} pada {waktu} ({peserta} peserta) diajukan untuk dibatalkan.', {
              kelas: slot?.classType?.name ?? 'Pilates',
              cabang: slot?.branch?.name ?? 'Daily Dose',
              waktu,
              peserta: pengajuan.bookedCount,
            }),
            href: HREF_KOTAK_BATAL_KELAS,
          })
          .catch(() => {});
      }
    } catch (err) {
      this.logger.warn(`Gagal mengirim notifikasi pengajuan batal kelas: ${(err as Error)?.message || err}`);
    }
  }

  private async kabariPengajuBatal(
    tx: Tx,
    pengajuan: { id: string; requestedById: string; branchId: string },
    slot: { startAt: Date; classType?: { name: string } | null; branch?: { timezone: string } | null },
    setuju: boolean,
    catatan: string | null,
  ) {
    if (!this.notificationWriter) return;
    const waktu = tanggalServer(slot.startAt, { dateStyle: 'medium', timeStyle: 'short', timeZone: slot.branch?.timezone || 'Asia/Jakarta' });
    await this.notificationWriter
      .writeForUser(tx, {
        userId: pengajuan.requestedById,
        branchId: pengajuan.branchId,
        eventKey: `class_cancel.decided:${pengajuan.id}`,
        category: 'APPROVAL',
        tone: setuju ? 'INFO' : 'WARNING',
        title: setuju ? teks('Pembatalan kelas disetujui') : teks('Pembatalan kelas ditolak'),
        message: setuju
          ? teks('Kelas {kelas} pada {waktu} sudah dibatalkan dan peserta dikabari.', { kelas: slot.classType?.name ?? 'Pilates', waktu })
          : teks('Kelas {kelas} pada {waktu} tetap berjalan. Catatan: {catatan}', {
              kelas: slot.classType?.name ?? 'Pilates',
              waktu,
              catatan: catatan ?? '-',
            }),
        href: '/workspace/classes',
      })
      .catch(() => {});
  }

  private async dispatchCancellationBroadcast(
    payload: {
      slotId: string;
      branchId: string;
      className: string;
      branchName: string;
      timezone: string;
      startAt?: Date;
      instructorPhone?: string | null;
      instructorName?: string | null;
      instructorUserId?: string | null;
      attendees: Array<{ phone?: string | null; name: string; bookingId: string; userId?: string | null }>;
    },
    reasonCode: ClassSlotCancellationReason,
    note?: string,
  ) {
    if (!this.whatsapp) return;

    const classDateStr = payload.startAt
      ? tanggalServer(payload.startAt, { dateStyle: 'full', timeStyle: 'short', timeZone: payload.timezone })
      : '';

    const reasonLabelMap: Record<ClassSlotCancellationReason, string> = {
      STUDIO_UNAVAILABLE: 'Studio tidak dapat digunakan / pemeliharaan',
      INSTRUCTOR_UNAVAILABLE: 'Instruktur berhalangan hadir',
      SAFETY_ISSUE: 'Kendala teknis / keselamatan',
      OTHER_REVIEW_REQUIRED: 'Alasan operasional studio',
    };

    const label = reasonLabelMap[reasonCode];
    const reasonText: TeksAtauString = label
      ? note
        ? teks('{alasan} ({catatan})', { alasan: teks(label), catatan: note })
        : teks(label)
      : note
        ? `${reasonCode}: ${note}`
        : reasonCode;
    const bahasaDari = penyelesaiBahasa(this.db);

    for (const attendee of payload.attendees) {
      if (attendee.phone) {
        const message = terjemahkanServer(
          await bahasaDari(attendee.userId),
          'Halo {nama},\n\nKami menginformasikan bahwa kelas Pilates *{kelas}* di cabang *{cabang}* pada *{waktu}* dibatalkan oleh pihak studio ({alasan}).\n\n' +
            'Kuota sesi Anda tetap aman dan dapat langsung Anda gunakan kembali untuk memilih jadwal kelas lainnya.\n\nMohon maaf atas ketidaknyamanan ini.\n_Daily Dose Pilates_',
          { nama: attendee.name, kelas: payload.className, cabang: payload.branchName, waktu: classDateStr, alasan: reasonText },
        );

        await this.whatsapp.sendMessage({
          to: attendee.phone,
          branchId: payload.branchId,
          text: message,
          recipientType: 'CUSTOMER',
          reminderType: 'CLASS_CANCELLED_MANUAL',
          payload: { slotId: payload.slotId, bookingId: attendee.bookingId, reason: reasonCode },
        }).catch((err) => {
          this.logger.warn(`Gagal kirim WA ke ${attendee.phone}: ${err?.message || err}`);
        });
      }
    }

    if (payload.instructorPhone) {
      const coachName = payload.instructorName || 'Coach';
      const instructorMsg = terjemahkanServer(
        await bahasaDari(payload.instructorUserId),
        'Halo Coach {nama},\n\nKelas *{kelas}* di cabang *{cabang}* pada *{waktu}* telah dibatalkan oleh pihak studio ({alasan}).\n\n' +
          'Jadwal mengajar Anda telah dibebaskan. Terima kasih.\n_Daily Dose Pilates_',
        { nama: coachName, kelas: payload.className, cabang: payload.branchName, waktu: classDateStr, alasan: reasonText },
      );

      await this.whatsapp.sendMessage({
        to: payload.instructorPhone,
        branchId: payload.branchId,
        text: instructorMsg,
        recipientType: 'INSTRUCTOR',
        reminderType: 'CLASS_CANCELLED_MANUAL_INSTRUCTOR',
        payload: { slotId: payload.slotId, reason: reasonCode },
      }).catch((err) => {
        this.logger.warn(`Gagal kirim WA ke instruktur: ${err?.message || err}`);
      });
    }
  }

  async complete(
    principal: SessionPrincipal,
    id: string,
    input: { expectedVersion?: number; controlHash?: string; reason?: string },
    key: string,
    _correlationId: string,
    now = new Date(),
  ) {
    this.validateKey(key);
    if (!UUID.test(id))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY);
    // Versi opsional untuk penyelesaian (klien lama), tetapi bila dikirim harus benar-benar cocok.
    const expectedVersion =
      input.expectedVersion === undefined ? undefined : this.requireVersion(input.expectedVersion);

    return this.execute(
      principal,
      `class-slot:complete:${id}`,
      key,
      input,
      HttpStatus.OK,
      async (tx) => {
        const slot = await tx.slotKelas.findUnique({
          where: { id },
          include: {
            branch: true,
            classType: true,
            instructorAttendance: { select: { checkedInAt: true, method: true } },
            bookings: {
              include: { attendance: true, customerPackage: true },
            },
          },
        });
        if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
        this.authorizeCompletion(principal, slot);

        const tally = (bookings: Array<{ status: string }>) =>
          bookings.reduce(
            (acc, booking) => {
              if (booking.status === 'ATTENDED') acc.attendanceCount += 1;
              else if (booking.status === 'NO_SHOW') acc.noShowCount += 1;
              return acc;
            },
            { attendanceCount: 0, noShowCount: 0 },
          );

        // Jika slot sudah pernah COMPLETED, return view (idempotent guard)
        if (slot.status === ClassSlotStatus.COMPLETED) {
          return { ...this.view(slot), ...tally(slot.bookings) };
        }

        // Hanya kelas CONFIRMED yang dapat diselesaikan; DRAFT/PUBLISHED/CANCELLED tidak punya presensi sah.
        if (!STATUS_ALLOWED.complete.includes(slot.status))
          throw new ApiProblem('INVALID_STATE_TRANSITION', HttpStatus.CONFLICT);
        if (expectedVersion !== undefined && slot.version !== expectedVersion)
          throw new ApiProblem('STALE_VERSION', HttpStatus.CONFLICT);
        // Menyelesaikan kelas memotong sesi semua peserta yang tidak hadir, jadi hanya boleh setelah
        // kelas benar-benar berakhir.
        if (slot.endAt.getTime() > now.getTime())
          throw new ApiProblem('CLASS_NOT_ENDED', HttpStatus.CONFLICT);

        // Atomic lock guard: update status ke COMPLETED terlebih dahulu untuk mengunci baris secara eksklusif di MySQL
        const lockResult = await tx.slotKelas.updateMany({
          where: {
            id,
            status: { in: [...STATUS_ALLOWED.complete] },
            ...(expectedVersion !== undefined ? { version: expectedVersion } : {}),
          },
          data: { status: ClassSlotStatus.COMPLETED, version: { increment: 1 } },
        });

        if (lockResult.count === 0) {
          // Sudah diselesaikan secara bersamaan oleh request paralel lain
          const currentSlot = await tx.slotKelas.findUniqueOrThrow({
            where: { id },
            include: {
              branch: true,
              studio: true,
              room: true,
              classType: true,
              instructor: { include: { profile: true } },
              ...HITUNG_TERISI,
              instructorAttendance: { select: { checkedInAt: true, method: true } },
              bookings: true,
            },
          });
          if (currentSlot.status !== ClassSlotStatus.COMPLETED)
            throw new ApiProblem(
              currentSlot.status === ClassSlotStatus.CONFIRMED
                ? 'STALE_VERSION'
                : 'INVALID_STATE_TRANSITION',
              HttpStatus.CONFLICT,
            );
          return { ...this.view(currentSlot), ...tally(currentSlot.bookings) };
        }

        // Evaluasi kehadiran & potong sesi bagi customer yang ATTENDED (Rule #1)
        let attendanceCount = 0;
        let noShowCount = 0;
        for (const booking of slot.bookings) {
          // Booking batal tidak menempati kursi lagi: tidak boleh berubah jadi NO_SHOW atau
          // memotong sesi (termasuk pembatalan terlambat yang sudah disetujui dan sesinya dikembalikan).
          if (booking.status === 'CANCELLED') continue;
          // Booking hasil migrasi V1 sudah diperhitungkan V1 (sisa sesi ikut dipindahkan); memotong
          // lagi di sini berarti potong dua kali.
          if (booking.bookingNumber?.startsWith('BKG-V1-')) continue;
          const wasAttended = booking.status === 'ATTENDED' || Boolean(booking.attendance);
          const newStatus = wasAttended ? 'ATTENDED' : 'NO_SHOW';
          if (wasAttended) attendanceCount += 1;
          else noShowCount += 1;

          if (booking.status !== newStatus) {
            await tx.pemesananKelas.update({
              where: { id: booking.id },
              data: { status: newStatus },
            });
          }

          // Rule #1 & Kebijakan No-Show: Sesi terpotong saat kelas COMPLETED baik hadir maupun mangkir
          const existingLedger = await tx.sessionLedger.findFirst({
            where: {
              referenceId: booking.id,
              type: SessionMutationType.ATTEND,
            },
          });

          if (!existingLedger && booking.customerPackageId) {
            // Pembacaan terkunci selalu melihat versi terbaru (snapshot transaksi ini sudah dibuat lebih awal),
            // jadi dua kelas yang diselesaikan bersamaan dari paket yang sama tidak sama-sama membaca sisa basi
            // dan mencatat saldo ledger serta status paket yang salah.
            const [terkini] =
              typeof tx.$queryRaw === 'function'
                ? await tx.$queryRaw<{ id: string; remainingSessions: number; status: CustomerPackageStatus }[]>`
                    SELECT id, remainingSessions, status FROM paket_pelanggan WHERE id = ${booking.customerPackageId} FOR UPDATE`
                : [];
            const customerPackage = terkini
              ? { ...terkini, remainingSessions: Number(terkini.remainingSessions) }
              : await tx.paketPelanggan.findUnique({ where: { id: booking.customerPackageId } });

            if (customerPackage) {
              const remainingAfter = Math.max(0, customerPackage.remainingSessions - 1);
              const noteText = wasAttended
                ? `Class session completed: ${slot.classType?.name ?? 'Class'} at ${slot.branch?.name ?? 'Studio'}`
                : `Sesi hangus (NO SHOW): Mangkir tanpa pembatalan resmi kelas ${slot.classType?.name ?? 'Class'} di ${slot.branch?.name ?? 'Studio'}`;

              // Catat mutasi SessionLedger
              await tx.sessionLedger.create({
                data: {
                  customerPackageId: customerPackage.id,
                  type: SessionMutationType.ATTEND,
                  amount: -1,
                  balanceAfter: remainingAfter,
                  referenceId: booking.id,
                  notes: noteText,
                  createdById: principal.userId || null,
                },
              });

              // Update saldo kuota di PaketPelanggan
              await tx.paketPelanggan.update({
                where: { id: customerPackage.id },
                data: {
                  usedSessions: { increment: 1 },
                  // Saldo tidak boleh negatif; ledger di atas juga mencatat saldo yang sudah dibatasi nol.
                  remainingSessions: customerPackage.remainingSessions > 0 ? { decrement: 1 } : { set: 0 },
                  status: remainingAfter <= 0 ? 'DEPLETED' : customerPackage.status,
                },
              });
            }
          }

          // Revoke active checkin tokens
          await tx.checkInToken.updateMany({
            where: { bookingId: booking.id, isUsed: false },
            data: { isUsed: true },
          });
        }

        await this.auditSlot(
          tx, principal, _correlationId, 'class_slot.completed', slot,
          { status: slot.status },
          { status: ClassSlotStatus.COMPLETED, attendanceCount, noShowCount },
          input.reason,
        );

        const updated = await tx.slotKelas.findUniqueOrThrow({
          where: { id },
          include: {
            branch: true,
            studio: true,
            room: true,
            classType: true,
            instructor: { include: { profile: true } },
            ...HITUNG_TERISI,
            instructorAttendance: { select: { checkedInAt: true, method: true } },
          },
        });

        return { ...this.view(updated), attendanceCount, noShowCount };
      },
    );
  }

  async completionControl(principal: SessionPrincipal, id: string) {
    if (!UUID.test(id)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const slot = await this.db.slotKelas.findUnique({ where: { id } });
    if (!slot) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    this.authorizeCompletion(principal, slot);

    const bookings = await this.db.pemesananKelas.findMany({
      where: { classSlotId: id },
      orderBy: { id: 'asc' },
      include: { attendance: { select: { id: true } } },
    });

    return {
      classSlotId: id,
      expectedVersion: slot.version,
      controlHash: classCompletionControlHash(bookings),
      attendanceCount: bookings.filter((b) => Boolean(b.attendance)).length,
      noShowCount: bookings.filter((b) => b.status === 'BOOKED' && !b.attendance).length,
      activeReservationCount: bookings.filter((b) => b.status === 'BOOKED' || b.status === 'ATTENDED').length,
    };
  }

  /**
   * Menyelesaikan otomatis kelas yang sudah berakhir (dipanggil penjadwal). Sesi member dipotong
   * saat kelas selesai, jadi tanpa ini sesi tidak pernah berkurang bila staf tidak menekan
   * "Selesaikan kelas". Diberi jeda setelah jam selesai untuk scan yang terlambat (scan setelah
   * kelas selesai tetap tercatat lewat backfill tanpa potong ganda). Hanya 7 hari terakhir.
   */
  async selesaikanOtomatis(
    now = new Date(),
    jedaMenit = 30,
    opsi: { sejak?: Date; branchId?: string } = {},
  ) {
    const batasAkhir = new Date(now.getTime() - jedaMenit * 60_000);
    const kandidat = await this.db.slotKelas.findMany({
      where: {
        status: { in: [...STATUS_ALLOWED.complete] },
        endAt: { lte: batasAkhir, gte: opsi.sejak ?? new Date(now.getTime() - 90 * 86_400_000) },
        ...(opsi.branchId ? { branchId: opsi.branchId } : {}),
      },
      select: {
        id: true,
        endAt: true,
        bookings: { select: { status: true, bookingNumber: true, attendance: { select: { id: true } } } },
      },
      orderBy: { endAt: 'desc' },
      // Cukup besar supaya kelas yang dilewati (belum ada presensi) tidak menutupi kelas lain.
      take: 3000,
    });
    // Aturan pengaman: kelas yang punya peserta tetapi tidak ada satu pun yang tercatat hadir tidak
    // langsung diselesaikan: mungkin presensinya belum dicatat, dan menyelesaikannya menghanguskan
    // sesi semua pesertanya. Staf punya waktu JEDA_TANPA_PRESENSI_JAM untuk scan susulan; setelah itu
    // kelas diselesaikan dan pesertanya tercatat tidak hadir (keputusan pemilik 24 November 2026,
    // sebelumnya kelas semua no-show menunggu diselesaikan manual sampai berhari-hari).
    const batasTanpaPresensi = now.getTime() - JEDA_TANPA_PRESENSI_JAM * 3_600_000;
    const kelas = kandidat.filter((k) => {
      if (k.endAt && k.endAt.getTime() <= batasTanpaPresensi) return true;
      const aktif = k.bookings.filter(
        (b) => ['BOOKED', 'ATTENDED'].includes(b.status) && !b.bookingNumber?.startsWith('BKG-V1-'),
      );
      return aktif.length === 0 || aktif.some((b) => b.status === 'ATTENDED' || b.attendance);
    });
    const dilewati = kandidat.length - kelas.length;
    if (dilewati > 0)
      this.logger.warn(
        `${dilewati} kelas belum diselesaikan karena belum ada presensi peserta; diselesaikan otomatis ${JEDA_TANPA_PRESENSI_JAM} jam setelah kelas berakhir.`,
      );
    const sistem = {
      sessionId: 'penjadwal',
      userId: '',
      roles: [],
      capabilities: ['class-slot:read', 'class-slot:manage', 'branch:all'],
      branchIds: [],
    } as unknown as SessionPrincipal;
    let selesai = 0;
    let gagal = 0;
    const kegagalan: Array<{ id: string; sebab: string }> = [];
    for (const { id } of kelas) {
      try {
        await this.complete(sistem, id, { reason: 'Selesai otomatis setelah jam kelas' }, `auto-selesai-${id}`, 'penjadwal', now);
        selesai += 1;
      } catch (error) {
        gagal += 1;
        // Tanpa catatan ini kelas yang gagal terus gagal diam-diam dan sesi pesertanya tertahan selamanya.
        const sebab = (error as { code?: string })?.code ?? (error instanceof Error ? error.constructor.name : 'GALAT_TIDAK_DIKENAL');
        this.logger.error(`Gagal menyelesaikan kelas ${id} otomatis (${sebab}).`);
        if (kegagalan.length < 10) kegagalan.push({ id, sebab });
      }
    }
    return { diperiksa: kelas.length, selesai, gagal, dilewati, kegagalan };
  }

  /**
   * Jalankan penyelesaian otomatis sekarang, untuk satu cabang atau semua, mulai tanggal tertentu
   * (Super Owner). Untuk cabang yang kelasnya tertinggal saat penjadwal mati atau belum terpasang.
   * Aturannya sama persis dengan penjadwal: kelas tanpa satu pun presensi peserta dilewati, booking
   * V1 dan booking batal tidak dipotong, booking yang sudah terpotong tidak dipotong lagi.
   */
  async selesaikanLampau(principal: SessionPrincipal, input: { sejak?: string; branchId?: string }) {
    this.policy.requireCapability(principal.capabilities, 'master:manage');
    if (!principal.capabilities.includes('branch:all'))
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
    if (input.branchId && !UUID.test(input.branchId))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY);
    const tanggal = typeof input.sejak === 'string' ? input.sejak.slice(0, 10) : '';
    const sejak = new Date(`${tanggal}T00:00:00+07:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(sejak.getTime()) || sejak.getTime() < Date.now() - 90 * 86_400_000)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY);
    const hasil = await this.selesaikanOtomatis(new Date(), 30, { sejak, branchId: input.branchId });
    await this.audit?.catat(null, {
      actorId: principal.userId,
      branchId: input.branchId ?? null,
      action: 'class_slot.backfill_completed',
      objectType: 'ClassSlot',
      objectId: input.branchId ?? 'ALL',
      afterMasked: { sejak: tanggal, ...hasil },
    });
    return hasil;
  }

  private validateKey(key: string) {
    if (!key || key.length < 16 || key.length > 128)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
  }

  private execute(
    _principal: SessionPrincipal,
    scope: string,
    key: string,
    payload: unknown,
    status: number | (() => number),
    action: (tx: Tx) => Promise<object>,
  ) {
    return this.idempotency
      .execute(
        {
          scope,
          key,
          payload,
          ttlMs: 86400000,
          leaseMs: 30000,
        },
        async (tx) => {
          const body = await action(tx);
          return {
            status: typeof status === 'function' ? status() : status,
            body: body as unknown as Prisma.InputJsonValue,
          };
        },
      )
      .then((res) => ({ status: res.status, body: res.body as any, replay: res.replay }));
  }
}

/**
 * Kelas lain yang bentrok. Bila instruktur yang sama sudah mengajar (bisa di cabang lain, yang tidak
 * tampil di timetable cabang ini), kodenya INSTRUCTOR_SCHEDULE_COLLISION; selain itu ruangannya yang
 * terpakai. Detailnya menyebut kelas yang menghalangi supaya staf tahu harus mengubah apa.
 */
export function bentrokJadwal(
  lain: {
    instructorId: string | null;
    startAt: Date;
    endAt: Date;
    classType?: { name: string } | null;
    branch?: { name: string; timezone: string } | null;
  },
  instructorId: string | null,
): ApiProblem {
  const olehInstruktur = Boolean(instructorId) && lain.instructorId === instructorId;
  const tz = lain.branch?.timezone ?? 'Asia/Jakarta';
  const jam = (d: Date) =>
    new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: tz,
    }).format(d);
  const hari = new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: tz,
  }).format(lain.startAt);
  const keterangan = [
    lain.classType?.name ?? 'Kelas',
    `${hari} ${jam(lain.startAt)} sampai ${jam(lain.endAt)}`,
    lain.branch?.name,
  ]
    .filter(Boolean)
    .join(', ');
  return new ApiProblem(
    olehInstruktur ? 'INSTRUCTOR_SCHEDULE_COLLISION' : 'SLOT_SCHEDULE_COLLISION',
    HttpStatus.CONFLICT,
    false,
    [{ field: olehInstruktur ? 'instructorUserId' : 'roomId', issue: keterangan }],
  );
}
