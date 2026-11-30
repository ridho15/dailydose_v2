import { HttpStatus, Injectable } from '@nestjs/common';
import type { SessionPrincipal } from '../identity/identity.service';
import { ApiProblem, ENTITY_ID_REGEX } from '../identity/security';
import { MasterAccessService } from './master-access.service';
import { PrismaService } from '../database/prisma.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import { HITUNG_TERISI, terisi } from '../classes/terisi';
import {
  calculateSlotFee,
  sortFeesNewestFirst,
  type InstructorFeeRow,
} from '../packages/instructor-fee-calculator';
import { lengkapiTarifBertingkat, siapkanHonorBertingkat } from '../packages/tarif-bertingkat';

/** Hanya Super Owner: menghapus versi tarif yang sudah berlaku karena salah input. */
export const CAP_KOREKSI_TARIF = 'instructor-fee:correct';

export interface DampakHapusTarif {
  id: string;
  sudahBerlaku: boolean;
  /** Versi ini sama nilainya dengan versi sebelumnya; menghapusnya tidak mengubah honor apa pun. */
  duplikat: boolean;
  kelasTerdampak: number;
  honorSekarangRp: number;
  honorSetelahHapusRp: number;
}

export type SettingKind = 'INSTRUCTOR_FEE' | 'QUOTA_CAPACITY';
export type SettingInput = {
  kind: SettingKind;
  branchId: string;
  classTypeId: string;
  instructorUserId?: string;
  feeRp?: number;
  /** Honor bertingkat: peserta hadir di atas batasPeserta memakai feeRpAtas (keduanya diisi atau keduanya kosong). */
  batasPeserta?: number | null;
  feeRpAtas?: number | null;
  rateRp?: number;
  minimumQuota?: number;
  cutoffHours?: number;
  defaultCapacity?: number;
  effectiveFrom: string;
  effectiveUntil?: string | null;
  reason: string;
};

const MAX_RATE_RP = 10_000_000;

/** Tanggal hari ini (YYYY-MM-DD) menurut waktu bisnis; tarif efektif dicatat per tanggal. */
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const dateKey = (value: Date) => value.toISOString().slice(0, 10);

function requireAmount(value: unknown, field: string) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_RATE_RP)
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
      { field, issue: 'REQUIRED_POSITIVE_INTEGER' },
    ]);
  return value;
}

/** Aturan bertingkat dari form tarif: null bila tidak dipakai; keduanya wajib diisi bersama. */
function tingkatDariInput(input: SettingInput): { batasPeserta: number; feePerJamAtasRp: number } | null {
  const adaBatas = input.batasPeserta !== undefined && input.batasPeserta !== null;
  const adaAtas = input.feeRpAtas !== undefined && input.feeRpAtas !== null;
  if (!adaBatas && !adaAtas) return null;
  const batas = input.batasPeserta;
  if (!adaBatas || typeof batas !== 'number' || !Number.isInteger(batas) || batas < 1 || batas > 50)
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
      { field: 'batasPeserta', issue: 'OUT_OF_RANGE' },
    ]);
  return { batasPeserta: batas, feePerJamAtasRp: requireAmount(input.feeRpAtas, 'feeRpAtas') };
}

function requireEffectiveDate(value: unknown) {
  const date = typeof value === 'string' && value.trim() ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime()))
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
      { field: 'effectiveFrom', issue: 'INVALID_DATE' },
    ]);
  return date;
}

@Injectable()
export class EffectiveSettingsService {
  constructor(
    private readonly access: MasterAccessService,
    private readonly db: PrismaService,
  ) {}

  async list(principal: SessionPrincipal, _kind: SettingKind, branchId?: string) {
    this.access.authorize(principal);
    if (branchId) this.access.ensureBranchScope(principal, branchId);

    if (_kind === 'QUOTA_CAPACITY') {
      const scopeWhere: any = {};
      if (branchId) {
        scopeWhere.branchId = branchId;
      } else if (!principal.capabilities.includes('branch:all')) {
        scopeWhere.branchId = { in: principal.branchIds };
      }
      const [rows, kapasitas] = await Promise.all([
        this.db.minQuotaSetting.findMany({
          where: scopeWhere,
          include: {
            branch: { select: { id: true, code: true, name: true } },
            classType: { select: { id: true, name: true } },
          },
        }),
        typeof this.db.kapasitasKelasCabang?.findMany === 'function'
          ? bacaOpsional(
              'kapasitas_kelas_cabang',
              () => this.db.kapasitasKelasCabang.findMany({ where: scopeWhere }),
              [],
            )
          : Promise.resolve([]),
      ]);
      const kap = new Map(kapasitas.map((k) => [`${k.branchId}|${k.classTypeId}`, k.capacity]));
      return {
        items: rows.map((r) => ({
          id: r.id,
          branchId: r.branchId,
          classTypeId: r.classTypeId,
          minimumQuota: r.minQuota,
          cutoffHours: r.cutoffHours,
          /** Null bila kapasitas cabang ini belum diatur (memakai bawaan tipe kelas). */
          defaultCapacity: kap.get(`${r.branchId}|${r.classTypeId}`) ?? null,
          branch: r.branch,
          classType: r.classType,
          createdAt: r.createdAt.toISOString(),
        })),
        page: { nextCursor: null, hasMore: false },
      };
    }

    if (_kind === 'INSTRUCTOR_FEE') {
      const scopeWhere: any = {};
      if (branchId) {
        scopeWhere.branchId = branchId;
      } else if (!principal.capabilities.includes('branch:all')) {
        scopeWhere.branchId = { in: principal.branchIds };
      }
      const rows = await lengkapiTarifBertingkat(
        this.db,
        await this.db.instructorFee.findMany({
          where: scopeWhere,
          include: {
            instructor: { select: { id: true, displayName: true, email: true } },
            branch: { select: { id: true, code: true, name: true } },
            classType: { select: { id: true, name: true } },
          },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
        }),
      );
      // Versi yang nilainya sama dengan versi sebelumnya (instruktur, cabang, tipe kelas sama) tidak
      // mengubah honor apa pun; ditandai supaya mudah dirapikan.
      const duplikat = new Set<string>();
      const terakhir = new Map<string, string>();
      for (const r of [...rows].reverse()) {
        const kunci = `${r.instructorId}|${r.branchId}|${r.classTypeId}`;
        const nilai = `${r.feePerJamRp}|${r.batasPeserta ?? ''}|${r.feePerJamAtasRp ?? ''}`;
        if (terakhir.get(kunci) === nilai) duplikat.add(r.id);
        terakhir.set(kunci, nilai);
      }
      return {
        items: rows.map((r) => ({
          id: r.id,
          instructorId: r.instructorId,
          instructorName: r.instructor?.displayName ?? '-',
          branchId: r.branchId,
          branch: r.branch,
          classTypeId: r.classTypeId,
          classType: r.classType,
          feePerJamRp: r.feePerJamRp,
          batasPeserta: r.batasPeserta ?? null,
          feePerJamAtasRp: r.feePerJamAtasRp ?? null,
          effectiveDate: dateKey(r.effectiveDate),
          deletable: dateKey(r.effectiveDate) > todayKey(),
          duplikat: duplikat.has(r.id),
          createdAt: r.createdAt.toISOString(),
        })),
        page: { nextCursor: null, hasMore: false },
      };
    }

    return { items: [], page: { nextCursor: null, hasMore: false } };
  }

  /**
   * Menyimpan kapasitas cabang + tipe kelas dan menerapkannya ke kelas yang belum berjalan.
   * Kapasitas kelas tidak pernah dibuat lebih kecil dari peserta yang sudah terdaftar.
   */
  private async simpanKapasitas(principal: SessionPrincipal, input: SettingInput) {
    if (input.defaultCapacity === undefined || input.defaultCapacity === null) return null;
    const capacity = Number(input.defaultCapacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'defaultCapacity', issue: 'OUT_OF_RANGE' },
      ]);
    if (typeof this.db.kapasitasKelasCabang?.upsert !== 'function') return null;
    await this.db.kapasitasKelasCabang.upsert({
      where: { branchId_classTypeId: { branchId: input.branchId, classTypeId: input.classTypeId } },
      create: {
        branchId: input.branchId,
        classTypeId: input.classTypeId,
        capacity,
        updatedById: principal.userId,
      },
      update: { capacity, updatedById: principal.userId },
    });
    const kelas = await this.db.slotKelas.findMany({
      where: {
        branchId: input.branchId,
        classTypeId: input.classTypeId,
        startAt: { gt: new Date() },
        status: { in: ['DRAFT', 'PUBLISHED', 'CONFIRMED'] },
      },
      select: { id: true, capacity: true, bookedCount: true, ...HITUNG_TERISI },
    });
    let kelasDiperbarui = 0;
    for (const k of kelas) {
      const baru = Math.max(capacity, terisi(k));
      if (baru === k.capacity) continue;
      await this.db.slotKelas.update({ where: { id: k.id }, data: { capacity: baru } });
      kelasDiperbarui += 1;
    }
    return { capacity, kelasDiperbarui };
  }

  async create(principal: SessionPrincipal, input: SettingInput, _correlationId: string) {
    this.access.authorize(principal, true);

    if (input.kind === 'QUOTA_CAPACITY') {
      const minQuota = input.minimumQuota ?? 3;
      const cutoffHours = input.cutoffHours ?? 24;
      const row = await this.db.minQuotaSetting.upsert({
        where: {
          branchId_classTypeId: {
            branchId: input.branchId,
            classTypeId: input.classTypeId,
          },
        },
        create: {
          branchId: input.branchId,
          classTypeId: input.classTypeId,
          minQuota,
          cutoffHours,
        },
        update: {
          minQuota,
          cutoffHours,
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          classType: { select: { id: true, name: true } },
        },
      });
      const kapasitas = await this.simpanKapasitas(principal, input);
      await this.access.audit(
        this.db,
        principal,
        _correlationId,
        'master.min_quota_saved',
        'MinQuotaSetting',
        row.id,
        row.branchId,
        undefined,
        {
          classTypeId: row.classTypeId,
          minQuota: row.minQuota,
          cutoffHours: row.cutoffHours,
          ...(kapasitas ? { capacity: kapasitas.capacity, kelasDiperbarui: kapasitas.kelasDiperbarui } : {}),
        },
      );
      return {
        id: row.id,
        branchId: row.branchId,
        classTypeId: row.classTypeId,
        minimumQuota: row.minQuota,
        cutoffHours: row.cutoffHours,
        defaultCapacity: kapasitas?.capacity ?? null,
        kelasDiperbarui: kapasitas?.kelasDiperbarui ?? 0,
        branch: row.branch,
        classType: row.classType,
        createdAt: row.createdAt.toISOString(),
      };
    }

    if (input.kind === 'INSTRUCTOR_FEE') {
      const feePerJamRp = requireAmount(input.feeRp, 'feeRp');
      const tingkat = tingkatDariInput(input);
      const effectiveDate = requireEffectiveDate(input.effectiveFrom);
      if (tingkat && !(await tabelOpsionalAda(this.db, 'tarif_honor_bertingkat')))
        throw new ApiProblem('FEE_TIER_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
      if (!input.instructorUserId || !ENTITY_ID_REGEX.test(input.instructorUserId))
        throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
          { field: 'instructorUserId', issue: 'REQUIRED' },
        ]);
      const instructorId = input.instructorUserId;
      // Satu tarif per instruktur x cabang x tipe kelas x tanggal berlaku. Dulu tarif yang sama bisa
      // tersimpan berkali-kali (klik ganda / simpan ulang), dan honor bergantung pada urutan acak.
      if (typeof this.db.instructorFee.findFirst === 'function') {
        const kembar = await this.db.instructorFee.findFirst({
          where: { instructorId, branchId: input.branchId, classTypeId: input.classTypeId, effectiveDate },
          select: { id: true, feePerJamRp: true },
        });
        if (kembar)
          throw new ApiProblem(
            kembar.feePerJamRp === feePerJamRp && !tingkat ? 'RATE_DUPLICATE' : 'RATE_SAME_DATE_EXISTS',
            HttpStatus.CONFLICT,
          );
      }
      const row = await this.db.instructorFee.create({
        data: {
          instructorId,
          branchId: input.branchId,
          classTypeId: input.classTypeId,
          feePerJamRp,
          effectiveDate,
        },
        include: {
          instructor: { select: { id: true, displayName: true } },
          branch: { select: { id: true, code: true, name: true } },
          classType: { select: { id: true, name: true } },
        },
      });
      if (tingkat) {
        // Tanpa aturannya, versi tarif ini akan membayar rata: batalkan versinya bila aturan gagal disimpan.
        await this.db.tarifHonorBertingkat.create({ data: { feeId: row.id, ...tingkat } }).catch(async (error: unknown) => {
          await this.db.instructorFee.delete({ where: { id: row.id } }).catch(() => undefined);
          throw error;
        });
      }
      await this.access.audit(
        this.db,
        principal,
        _correlationId,
        'master.instructor_fee_created',
        'InstructorFee',
        row.id,
        row.branchId,
        undefined,
        {
          instructorId: row.instructorId,
          classTypeId: row.classTypeId,
          feePerJamRp: row.feePerJamRp,
          ...(tingkat ? tingkat : {}),
          effectiveDate: dateKey(row.effectiveDate),
        },
      );
      return {
        id: row.id,
        instructorId: row.instructorId,
        instructorName: row.instructor?.displayName ?? '-',
        branchId: row.branchId,
        branch: row.branch,
        classTypeId: row.classTypeId,
        classType: row.classType,
        feePerJamRp: row.feePerJamRp,
        batasPeserta: tingkat?.batasPeserta ?? null,
        feePerJamAtasRp: tingkat?.feePerJamAtasRp ?? null,
        effectiveDate: row.effectiveDate.toISOString().slice(0, 10),
        createdAt: row.createdAt.toISOString(),
      };
    }

    return {
      id: `setting-${Date.now()}`,
      ...input,
      effectiveUntil: input.effectiveUntil ?? null,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Akibat menghapus satu versi tarif: kelas selesai yang honornya berubah, dan honornya sebelum
   * dan sesudah. Dipakai dialog konfirmasi sebelum versi keliru dihapus.
   */
  async dampakHapus(principal: SessionPrincipal, id: string): Promise<DampakHapusTarif> {
    // Nominal honor hanya untuk pemegang keuangan, sama seperti yang boleh menghapus tarif.
    this.access.authorize(principal, true);
    if (!principal.capabilities.includes('finance:manage'))
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
    if (!ENTITY_ID_REGEX.test(id)) throw new ApiProblem('NOT_FOUND', HttpStatus.NOT_FOUND);
    const row = await this.db.instructorFee.findUnique({ where: { id } });
    if (!row) throw new ApiProblem('NOT_FOUND', HttpStatus.NOT_FOUND);
    this.access.ensureBranchScope(principal, row.branchId, true);
    return this.hitungDampak(this.db, row);
  }

  private async hitungDampak(
    db: Pick<PrismaService, 'instructorFee' | 'slotKelas'>,
    row: InstructorFeeRow & { id: string },
  ): Promise<DampakHapusTarif> {
    const [tarifMentah, slotsMentah] = await Promise.all([
      db.instructorFee.findMany({
        where: { instructorId: row.instructorId, classTypeId: row.classTypeId },
      }),
      db.slotKelas.findMany({
        where: {
          instructorId: row.instructorId,
          classTypeId: row.classTypeId,
          status: 'COMPLETED',
          startAt: { gte: row.effectiveDate },
        },
        select: {
          id: true,
          startAt: true,
          endAt: true,
          branchId: true,
          classTypeId: true,
          instructorFeeRp: true,
          isManualFee: true,
        },
      }),
    ]);
    const { fees: tarif, slots } = await siapkanHonorBertingkat(db, tarifMentah, slotsMentah);
    const sekarang = sortFeesNewestFirst(tarif);
    const tanpa = sortFeesNewestFirst(tarif.filter((t) => t.id !== row.id));
    let kelasTerdampak = 0;
    let honorSekarangRp = 0;
    let honorSetelahHapusRp = 0;
    for (const slot of slots) {
      const s = { ...slot, instructorId: row.instructorId };
      const a = calculateSlotFee(sekarang, s).feeRp;
      const b = calculateSlotFee(tanpa, s).feeRp;
      if (a === b) continue;
      kelasTerdampak += 1;
      honorSekarangRp += a;
      honorSetelahHapusRp += b;
    }
    const sebelumnya = sortFeesNewestFirst(
      tarif.filter(
        (t) =>
          t.id !== row.id &&
          t.branchId === row.branchId &&
          t.effectiveDate.getTime() <= row.effectiveDate.getTime(),
      ),
    )[0];
    return {
      id: row.id,
      sudahBerlaku: dateKey(row.effectiveDate) <= todayKey(),
      duplikat: sebelumnya?.feePerJamRp === row.feePerJamRp,
      kelasTerdampak,
      honorSekarangRp,
      honorSetelahHapusRp,
    };
  }

  /**
   * Hapus tarif yang BELUM berlaku (tanggal efektif di masa depan). Tarif yang sudah berlaku dipakai
   * perhitungan honor; hanya Super Owner yang boleh menghapusnya sebagai salah input, dengan alasan
   * minimal 10 karakter, dan dampaknya ikut dicatat di audit.
   */
  async remove(
    principal: SessionPrincipal,
    kind: 'INSTRUCTOR_FEE',
    id: string,
    correlationId: string,
    reasonInput?: string,
    salahInput = false,
  ) {
    this.access.authorize(principal, true);
    if (!principal.capabilities.includes('finance:manage'))
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
    if (!ENTITY_ID_REGEX.test(id)) throw new ApiProblem('NOT_FOUND', HttpStatus.NOT_FOUND);
    // Menghapus tarif wajib beralasan (K4).
    const reason = typeof reasonInput === 'string' ? reasonInput.trim() : '';
    if (reason.length < 3 || reason.length > 500)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'reason', issue: reason.length === 0 ? 'REQUIRED' : reason.length < 3 ? 'TOO_SHORT' : 'TOO_LONG' },
      ]);

    return this.db.$transaction(async (tx) => {
      const row = await tx.instructorFee.findUnique({ where: { id } });
      if (!row) throw new ApiProblem('NOT_FOUND', HttpStatus.NOT_FOUND);
      this.access.ensureBranchScope(principal, row.branchId, true);
      const sudahBerlaku = dateKey(row.effectiveDate) <= todayKey();
      // Duplikat persis (instruktur, cabang, tipe kelas, tanggal, nominal sama) boleh dihapus kapan
      // saja: kembarannya tetap ada, jadi honor tidak berubah sedikit pun.
      const kembar =
        sudahBerlaku && typeof tx.instructorFee.findFirst === 'function'
          ? await tx.instructorFee.findFirst({
              where: {
                id: { not: row.id },
                instructorId: row.instructorId,
                branchId: row.branchId,
                classTypeId: row.classTypeId,
                effectiveDate: row.effectiveDate,
                feePerJamRp: row.feePerJamRp,
              },
              select: { id: true },
            })
          : null;
      let dampak: DampakHapusTarif | undefined;
      if (sudahBerlaku && !kembar) {
        if (!salahInput) throw new ApiProblem('RATE_IN_EFFECT', HttpStatus.CONFLICT);
        if (!principal.capabilities.includes(CAP_KOREKSI_TARIF))
          throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
        if (reason.length < 10)
          throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
            { field: 'reason', issue: 'TOO_SHORT' },
          ]);
        dampak = await this.hitungDampak(tx as never, row);
      }

      if (typeof tx.tarifHonorBertingkat?.deleteMany === 'function' && (await tabelOpsionalAda(tx, 'tarif_honor_bertingkat')))
        await tx.tarifHonorBertingkat.deleteMany({ where: { feeId: id } });
      await tx.instructorFee.delete({ where: { id } });

      await this.access.audit(
        tx,
        principal,
        correlationId,
        sudahBerlaku ? 'master.instructor_fee_deleted_effective' : 'master.instructor_fee_deleted',
        'InstructorFee',
        id,
        row.branchId,
        {
          instructorId: row.instructorId,
          classTypeId: row.classTypeId,
          effectiveDate: dateKey(row.effectiveDate),
          feePerJamRp: row.feePerJamRp,
          ...(dampak ? { dampak: { ...dampak } } : {}),
        },
        undefined,
        reason,
      );
      return { id, deleted: true };
    });
  }

  async deactivate(principal: SessionPrincipal, id: string, _correlationId: string) {
    this.access.authorize(principal, true);
    return { id, deactivated: true };
  }
}
