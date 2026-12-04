import { HttpStatus, Injectable } from '@nestjs/common';
import { PackageStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { IdempotencyService } from '../foundation/idempotency.service';
import { AuditService } from '../foundation/audit.service';
import { optionalReason } from '../foundation/reason';
import type { SessionPrincipal } from '../identity/identity.service';
import { ApiProblem, newId } from '../identity/security';
import { PackageAccessService } from './package-access.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import { maksTemanPaket } from './bawa-teman';
import { bacaInstrukturPaket, instrukturPaketDenganNama, simpanInstrukturPaket } from './instruktur-paket';
import { bacaMasaJual, masaJualPaket, sedangDijual, simpanMasaJual, type MasaJual } from './masa-jual';
import { whereDaftarPaket } from './filter-paket';
import {
  bacaTandaPerpanjangan,
  cekSesiPaketPerpanjangan,
  paketPerpanjanganIds,
  simpanTandaPerpanjangan,
} from './perpanjangan-masa-aktif';

const PAGE_SIZE = 20;

/**
 * Status efektif yang tampil di layar dan dipakai filter: paket aktif di luar masa jualnya
 * terjadwal (belum mulai) atau berakhir (sudah lewat).
 */
export function statusEfektif(status: string, masa?: MasaJual, now = new Date()): string {
  if (status !== 'ACTIVE') return status;
  if (sedangDijual(masa, now)) return 'LIVE';
  return masa?.mulai && masa.mulai.getTime() > now.getTime() ? 'SCHEDULED' : 'EXPIRED';
}

function packageView(pkg: any, masa?: MasaJual) {
  const classTypeScopes = pkg.classType
    ? [{ classTypeId: pkg.classType.id, active: true, classType: pkg.classType }]
    : [];

  const branchScopes = pkg.isMultiBranch
    ? []
    : pkg.branch
      ? [{ branchId: pkg.branch.id, active: true, branch: pkg.branch }]
      : [];

  return {
    id: pkg.id,
    businessKey: pkg.code,
    code: pkg.code,
    name: pkg.name,
    description: pkg.description ?? '',
    priceRp: pkg.priceRp,
    sessionCount: pkg.sessionCount,
    durationDays: pkg.validityDays,
    validityDays: pkg.validityDays,
    status: pkg.status,
    branchId: pkg.branchId ?? null,
    branch: pkg.branch ?? null,
    isMultiBranch: Boolean(pkg.isMultiBranch),
    isShareable: Boolean(pkg.isShareable),
    effectiveState: statusEfektif(pkg.status, masa),
    effectiveFrom: masa?.mulai ?? pkg.createdAt,
    effectiveUntil: masa?.berakhir ?? null,
    branchScopes,
    classTypeScopes,
    classType: pkg.classType ?? null,
    classTypeId: pkg.classTypeId ?? null,
    version: 1,
    historical: false,
    createdAt: pkg.createdAt,
    updatedAt: pkg.updatedAt,
    revisions: [
      {
        revisionNumber: 1,
        name: pkg.name,
        priceRp: pkg.priceRp,
        sessionCount: pkg.sessionCount,
        durationDays: pkg.validityDays,
        validityDays: pkg.validityDays,
        effectiveFrom: pkg.createdAt,
      },
    ],
  };
}

/** Batas kursi teman per kelas yang boleh diisi di form paket. */
export const MAKS_TEMAN_PAKET = 5;

/**
 * Jumlah kursi teman per kelas dari form paket: `maksTeman` (0 sampai 5) diutamakan; tanpa itu,
 * `bawaTeman` true/false dari form lama (true = 1 teman bila belum diatur). Selain itu dibiarkan.
 */
function bacaMaksTeman(body: any): { maks: number } | { centang: boolean } | undefined {
  if (body?.maksTeman !== undefined && body?.maksTeman !== null && body?.maksTeman !== '') {
    const maks = Number(body.maksTeman);
    if (!Number.isInteger(maks) || maks < 0 || maks > MAKS_TEMAN_PAKET)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'maksTeman', issue: 'INVALID_RANGE' },
      ]);
    return { maks };
  }
  if (body?.bawaTeman === true || body?.bawaTeman === 'true') return { centang: true };
  if (body?.bawaTeman === false || body?.bawaTeman === 'false') return { centang: false };
  return undefined;
}

/**
 * Menyimpan jumlah kursi teman per kelas di tabel terpisah (`paket_bawa_teman.maksTeman`).
 * 0 berarti paket tidak boleh bawa teman. Mengembalikan jumlah yang tersimpan, atau undefined bila
 * tidak diubah atau tabelnya belum ada.
 */
async function simpanBawaTeman(
  tx: any,
  packageId: string,
  input: { maks: number } | { centang: boolean } | undefined,
  actorId: string,
): Promise<number | undefined> {
  if (input === undefined || typeof tx.paketBawaTeman?.upsert !== 'function') return undefined;
  if (!(await tabelOpsionalAda(tx, 'paket_bawa_teman'))) return undefined;
  return bacaOpsional(
    'paket_bawa_teman',
    async () => {
      if ('centang' in input) {
        if (!input.centang) {
          await tx.paketBawaTeman.deleteMany({ where: { packageId } });
          return 0;
        }
        // Form lama hanya mengirim centang: angka yang sudah diatur tidak diturunkan ke 1.
        const ada = await tx.paketBawaTeman.findUnique?.({ where: { packageId } });
        if (ada?.maksTeman > 0) return ada.maksTeman as number;
        await tx.paketBawaTeman.upsert({
          where: { packageId },
          create: { packageId, maksTeman: 1, updatedById: actorId },
          update: { maksTeman: 1, updatedById: actorId },
        });
        return 1;
      }
      if (input.maks === 0) {
        await tx.paketBawaTeman.deleteMany({ where: { packageId } });
        return 0;
      }
      await tx.paketBawaTeman.upsert({
        where: { packageId },
        create: { packageId, maksTeman: input.maks, updatedById: actorId },
        update: { maksTeman: input.maks, updatedById: actorId },
      });
      return input.maks;
    },
    undefined,
  );
}

const HARGA_PAKET_MAKS_RP = 2_000_000_000;

/**
 * Angka paket harus bilangan bulat wajar; NaN, nol, negatif, atau pecahan ditolak. Yang undefined dilewati.
 * Jumlah sesi diperiksa terpisah (`cekSesiPaketPerpanjangan`): paket perpanjangan masa aktif wajib 0 sesi.
 */
function cekAngkaPaket(n: { priceRp?: number; validityDays?: number }) {
  const salah: { field: string; issue: string }[] = [];
  const bulat = (v: number | undefined) => v !== undefined && Number.isInteger(v);
  if (n.priceRp !== undefined && !(bulat(n.priceRp) && n.priceRp >= 0 && n.priceRp <= HARGA_PAKET_MAKS_RP))
    salah.push({ field: 'priceRp', issue: 'INVALID' });
  if (n.validityDays !== undefined && !(bulat(n.validityDays) && n.validityDays >= 1))
    salah.push({ field: 'validityDays', issue: 'INVALID' });
  if (salah.length) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST, false, salah);
}

@Injectable()
export class PackageCatalogService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: PackageAccessService,
    private readonly idempotency: IdempotencyService,
    private readonly auditService: AuditService,
  ) { }

  async list(
    principal: SessionPrincipal,
    query: {
      status?: string;
      effectiveState?: string;
      branchId?: string;
      classTypeId?: string;
      shareable?: string;
      q?: string;
      from?: string;
      until?: string;
      includeHistorical?: boolean;
      cursor?: string;
      limit?: string;
    } = {},
  ) {
    this.access.catalog(principal);
    const limit = query.limit ? Math.min(Number(query.limit), 100) : PAGE_SIZE;

    // Filter di luar status dipakai bersama untuk daftar dan ringkasan, sehingga angka ringkasan
    // mencerminkan seluruh katalog yang cocok, bukan hanya satu halaman.
    const { baseWhere, where, perStatus } = await whereDaftarPaket(this.db, query);

    const hitung = (status: string) =>
      this.db.paket.count({ where: { AND: [baseWhere, perStatus[status]!] } });
    const [items, activeCount, inactiveCount, scheduledCount, expiredCount] = await Promise.all([
      this.db.paket.findMany({
        where,
        include: {
          classType: { select: { id: true, code: true, name: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
        take: limit + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      }),
      hitung('ACTIVE'),
      hitung('INACTIVE'),
      hitung('SCHEDULED'),
      hitung('EXPIRED'),
    ]);

    const hasNext = items.length > limit;
    const pageItems = hasNext ? items.slice(0, limit) : items;

    const now = new Date();
    const live = await this.db.packagePromotion.findMany({
      where: {
        packageId: { in: pageItems.map((item) => item.id) },
        status: 'ACTIVE',
        activeFrom: { lte: now },
        activeUntil: { gt: now },
      },
      select: { packageId: true },
    });
    const livePackageIds = new Set(live.map((item) => item.packageId));

    const teman = await maksTemanPaket(this.db, pageItems.map((item) => item.id));
    const masaJual = await masaJualPaket(this.db, pageItems.map((item) => item.id));
    const perpanjangan = await paketPerpanjanganIds(this.db, pageItems.map((item) => item.id));
    const instruktur = await instrukturPaketDenganNama(this.db, pageItems.map((item) => item.id));

    return {
      items: pageItems.map((item) => ({
        ...packageView(item, masaJual.get(item.id)),
        livePromotion: livePackageIds.has(item.id),
        bawaTeman: (teman.get(item.id) ?? 0) > 0,
        maksTeman: teman.get(item.id) ?? 0,
        perpanjanganMasaAktif: perpanjangan.has(item.id),
        allowedInstructors: instruktur.get(item.id) ?? [],
      })),
      summary: {
        ACTIVE: activeCount,
        SCHEDULED: scheduledCount,
        EXPIRED: expiredCount,
        INACTIVE: inactiveCount,
      },
      nextCursor: hasNext ? pageItems[pageItems.length - 1]?.id ?? null : null,
      page: {
        hasMore: hasNext,
        nextCursor: hasNext ? pageItems[pageItems.length - 1]?.id ?? null : null,
      },
    };
  }

  async create(
    principal: SessionPrincipal,
    input: any,
    key: string,
    correlationId: string,
  ) {
    this.access.catalog(principal, true);
    const code = (input.code ?? input.businessKey ?? '').trim().toUpperCase();
    const name = (input.name ?? '').trim();
    const priceRp = Number(input.priceRp);
    const sessionCount = Number(input.sessionCount);
    const validityDays = Number(input.validityDays ?? input.durationDays ?? 30);

    if (!code || !name) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    cekAngkaPaket({ priceRp, validityDays });
    const perpanjanganDiminta = bacaTandaPerpanjangan(input) === true;
    cekSesiPaketPerpanjangan(perpanjanganDiminta, sessionCount);
    const instrukturDiminta = bacaInstrukturPaket(input);

    const isMultiBranch = Boolean(
      input.isMultiBranch === true ||
      input.isMultiBranch === 'true' ||
      input.branchScope === 'MULTI' ||
      (Array.isArray(input.branchIds) && input.branchIds.length > 1),
    );
    const branchId = isMultiBranch
      ? null
      : (input.branchId ?? (Array.isArray(input.branchIds) ? input.branchIds[0] : null) ?? null);

    return this.idempotency.execute(
      {
        scope: `package-create:${code}`,
        key,
        payload: input,
        ttlMs: 86_400_000,
        leaseMs: 30_000,
      },
      async (tx) => {
        const existing = await tx.paket.findUnique({ where: { code } });
        if (existing) throw new ApiProblem('RESOURCE_EXISTS', HttpStatus.CONFLICT);

        const created = await tx.paket.create({
          data: {
            id: newId(),
            code,
            name,
            description: input.description?.trim() ?? null,
            classTypeId: input.classTypeId ?? input.classTypeIds?.[0] ?? null,
            branchId,
            isMultiBranch,
            isShareable: Boolean(input.isShareable === true || input.isShareable === 'true'),
            priceRp,
            sessionCount,
            validityDays,
            status: 'ACTIVE',
          },
          include: {
            classType: true,
            branch: true,
          },
        });

        const bawaTemanTersimpan = await simpanBawaTeman(tx, created.id, bacaMaksTeman(input), principal.userId);
        const masa = bacaMasaJual(input);
        const masaTersimpan = await simpanMasaJual(tx, created.id, masa, principal.userId);
        // Tanpa tabel penanda, paket 0 sesi ditolak di sini (seluruh transaksi dibatalkan).
        const perpanjanganTersimpan = await simpanTandaPerpanjangan(
          tx,
          created.id,
          perpanjanganDiminta ? true : undefined,
          principal.userId,
        );

        await simpanInstrukturPaket(tx, created.id, instrukturDiminta, principal.userId);
        const instrukturTersimpan = (await instrukturPaketDenganNama(tx, [created.id])).get(created.id) ?? [];

        this.auditService.record({
          action: 'PACKAGE_CREATED',
          resourceType: 'Package',
          resourceId: created.id,
          actorUserId: principal.userId,
          correlationId,
        });

        return {
          status: HttpStatus.CREATED,
          body: {
            ...packageView(created, {
              mulai: masaTersimpan.mulai ?? null,
              berakhir: masaTersimpan.berakhir ?? null,
            }),
            bawaTeman: (bawaTemanTersimpan ?? 0) > 0,
            maksTeman: bawaTemanTersimpan ?? 0,
            perpanjanganMasaAktif: perpanjanganTersimpan === true,
            allowedInstructors: instrukturTersimpan,
          } as unknown as Prisma.InputJsonValue,
        };
      },
    );
  }

  async update(
    principal: SessionPrincipal,
    id: string,
    body: any,
    key: string,
    correlationId: string,
  ) {
    this.access.catalog(principal, true);
    return this.idempotency.execute(
      {
        scope: `package-update:${id}`,
        key,
        payload: body,
        ttlMs: 86_400_000,
        leaseMs: 30_000,
      },
      async (tx) => {
        const pkg = await tx.paket.findUnique({ where: { id } });
        if (!pkg) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);

        cekAngkaPaket({
          priceRp: body.priceRp !== undefined ? Number(body.priceRp) : undefined,
          validityDays:
            body.validityDays !== undefined
              ? Number(body.validityDays)
              : body.durationDays !== undefined
                ? Number(body.durationDays)
                : undefined,
        });

        // Jenis dan jumlah sesi diperiksa dengan nilai akhirnya (yang dikirim, atau yang tersimpan).
        const tandaDiminta = bacaTandaPerpanjangan(body);
        const perpanjanganAkhir = tandaDiminta ?? (await paketPerpanjanganIds(tx, [id])).has(id);
        if (body.sessionCount !== undefined || tandaDiminta !== undefined)
          cekSesiPaketPerpanjangan(
            perpanjanganAkhir,
            body.sessionCount !== undefined ? Number(body.sessionCount) : pkg.sessionCount,
          );

        const isMultiBranch =
          body.isMultiBranch !== undefined
            ? Boolean(body.isMultiBranch === true || body.isMultiBranch === 'true')
            : undefined;
        const branchId =
          isMultiBranch === true
            ? null
            : body.branchId !== undefined
              ? body.branchId
              : undefined;

        const updated = await tx.paket.update({
          where: { id },
          data: {
            name: body.name !== undefined ? body.name.trim() : undefined,
            description: body.description !== undefined ? body.description?.trim() : undefined,
            priceRp: body.priceRp !== undefined ? Number(body.priceRp) : undefined,
            sessionCount: body.sessionCount !== undefined ? Number(body.sessionCount) : undefined,
            validityDays:
              body.validityDays !== undefined
                ? Number(body.validityDays)
                : body.durationDays !== undefined
                  ? Number(body.durationDays)
                  : undefined,
            classTypeId: body.classTypeId !== undefined ? body.classTypeId : undefined,
            ...(body.isShareable !== undefined
              ? { isShareable: Boolean(body.isShareable === true || body.isShareable === 'true') }
              : {}),
            ...(isMultiBranch !== undefined ? { isMultiBranch } : {}),
            ...(branchId !== undefined ? { branchId } : {}),
          },
          include: { classType: true, branch: true },
        });

        const bawaTemanTersimpan = await simpanBawaTeman(tx, id, bacaMaksTeman(body), principal.userId);
        await simpanMasaJual(tx, id, bacaMasaJual(body), principal.userId);
        await simpanTandaPerpanjangan(tx, id, tandaDiminta, principal.userId);
        await simpanInstrukturPaket(tx, id, bacaInstrukturPaket(body), principal.userId);
        const instrukturSekarang = (await instrukturPaketDenganNama(tx, [id])).get(id) ?? [];
        const masaSekarang = (await masaJualPaket(tx, [id])).get(id);
        const temanSekarang = bawaTemanTersimpan ?? (await maksTemanPaket(tx, [id])).get(id) ?? 0;

        this.auditService.record({
          action: 'PACKAGE_UPDATED',
          resourceType: 'Package',
          resourceId: id,
          actorUserId: principal.userId,
          correlationId,
        });

        return {
          status: HttpStatus.OK,
          body: {
            ...packageView(updated, masaSekarang),
            bawaTeman: temanSekarang > 0,
            maksTeman: temanSekarang,
            perpanjanganMasaAktif: perpanjanganAkhir,
            allowedInstructors: instrukturSekarang,
          } as unknown as Prisma.InputJsonValue,
        };
      },
    );
  }

  async revise(
    principal: SessionPrincipal,
    id: string,
    body: any,
    key: string,
    correlationId: string,
  ) {
    return this.update(principal, id, body, key, correlationId);
  }

  async replaceScopes(
    principal: SessionPrincipal,
    id: string,
    body: any,
    key: string,
    correlationId: string,
  ) {
    this.access.catalog(principal, true);
    return this.idempotency.execute(
      {
        scope: `package-scopes:${id}`,
        key,
        payload: body,
        ttlMs: 86_400_000,
        leaseMs: 30_000,
      },
      async (tx) => {
        const pkg = await tx.paket.findUnique({ where: { id }, include: { classType: true } });
        if (!pkg) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);

        const branchIds = Array.isArray(body.branchIds) ? body.branchIds : [];
        const isMultiBranch =
          body.isMultiBranch !== undefined
            ? Boolean(body.isMultiBranch)
            : branchIds.length > 1;
        const branchId = isMultiBranch ? null : (branchIds[0] ?? null);
        const classTypeId =
          body.classTypeId ??
          (Array.isArray(body.classTypeIds) && body.classTypeIds.length > 0
            ? body.classTypeIds[0]
            : undefined);

        const updated = await tx.paket.update({
          where: { id },
          data: {
            isMultiBranch,
            branchId,
            ...(classTypeId !== undefined ? { classTypeId } : {}),
          },
          include: { classType: true, branch: true },
        });

        this.auditService.record({
          action: 'PACKAGE_SCOPES_REPLACED',
          resourceType: 'Package',
          resourceId: id,
          actorUserId: principal.userId,
          correlationId,
        });

        return {
          status: HttpStatus.OK,
          body: packageView(updated) as unknown as Prisma.InputJsonValue,
        };
      },
    );
  }

  async transition(
    principal: SessionPrincipal,
    id: string,
    action: 'activate' | 'pause' | 'archive' | string,
    body: any,
    key: string,
    correlationId: string,
  ) {
    this.access.catalog(principal, true);
    // Controller mengirim status tujuan ('ACTIVE'/'INACTIVE'); nama aksi lama ('activate'/'archive') tetap dikenali.
    const targetStatus: PackageStatus =
      action === 'ACTIVE' || action === 'activate'
        ? 'ACTIVE'
        : action === 'ARCHIVED' || action === 'archive'
          ? 'ARCHIVED'
          : 'INACTIVE';

    return this.idempotency.execute(
      {
        scope: `package-transition:${id}`,
        key,
        payload: { action, ...body },
        ttlMs: 86_400_000,
        leaseMs: 30_000,
      },
      async (tx) => {
        const pkg = await tx.paket.findUnique({ where: { id } });
        if (!pkg) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);

        // Alasan opsional; bila diisi harus 3–500 karakter.
        const trimmed = optionalReason(body?.reason) ?? '';

        const updated = await tx.paket.update({
          where: { id },
          data: { status: targetStatus },
          include: { classType: true },
        });

        await this.auditService.catat(tx, {
          action: `PACKAGE_${targetStatus}`,
          objectType: 'Package',
          objectId: id,
          actorId: principal.userId,
          branchId: pkg.branchId ?? null,
          correlationId,
          reason: trimmed || null,
          beforeMasked: { status: pkg.status },
          afterMasked: { status: targetStatus },
        });

        return {
          status: HttpStatus.OK,
          body: packageView(updated) as unknown as Prisma.InputJsonValue,
        };
      },
    );
  }

  // --- Indonesian Domain Aliases ---
  async revisiPaket(
    principal: SessionPrincipal,
    id: string,
    body: Parameters<PackageCatalogService['revise']>[2],
    key: string,
    correlationId: string,
  ) {
    return this.revise(principal, id, body, key, correlationId);
  }

}
