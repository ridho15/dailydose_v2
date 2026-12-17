import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem, ENTITY_ID_REGEX } from '../identity/security';
import { kunciBatalAktif } from './kunci-batal';

export interface StatusKunciBatal {
  branchId: string;
  aktif: boolean;
  /** False bila tabel `kunci_batal_cabang` belum dibuat di server: sakelar belum bisa dipakai. */
  tersedia: boolean;
}

/** Sakelar "kunci pembatalan < 12 jam" per cabang. Dibaca semua staf cabang, diubah Owner dan Super Owner. */
@Injectable()
export class KunciBatalService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private cabang(principal: SessionPrincipal, branchId: string, ubah: boolean) {
    if (!ENTITY_ID_REGEX.test(branchId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const boleh = ubah
      ? this.policy.hasCapability(principal, 'branch:own', branchId)
      : principal.branchIds.includes(branchId) || principal.capabilities.includes('branch:all');
    // Member tidak punya cabang staf (branchIds kosong); aturannya ia lihat lewat status pengajuan batal.
    if (!boleh) throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  async status(principal: SessionPrincipal, branchId: string): Promise<StatusKunciBatal> {
    this.cabang(principal, branchId, false);
    const tersedia = await tabelOpsionalAda(this.db, 'kunci_batal_cabang');
    return { branchId, aktif: tersedia && (await kunciBatalAktif(this.db, branchId)), tersedia };
  }

  async ubah(principal: SessionPrincipal, branchId: string, input: { aktif?: unknown }): Promise<StatusKunciBatal> {
    this.cabang(principal, branchId, true);
    if (typeof input?.aktif !== 'boolean')
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'aktif', issue: 'REQUIRED_BOOLEAN' },
      ]);
    if (!(await tabelOpsionalAda(this.db, 'kunci_batal_cabang')))
      throw new ApiProblem('LATE_CANCELLATION_LOCK_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    const cabang = await this.db.cabang.findUnique({ where: { id: branchId }, select: { id: true } });
    if (!cabang) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    await this.db.kunciBatalCabang.upsert({
      where: { branchId },
      create: { branchId, aktif: input.aktif, updatedById: principal.userId },
      update: { aktif: input.aktif, updatedById: principal.userId },
    });
    void this.audit
      ?.record({
        action: input.aktif ? 'booking.late_cancellation_locked' : 'booking.late_cancellation_unlocked',
        resourceType: 'Branch',
        resourceId: branchId,
        branchId,
        actorUserId: principal.userId,
      })
      .catch(() => undefined);
    return { branchId, aktif: input.aktif, tersedia: true };
  }
}
