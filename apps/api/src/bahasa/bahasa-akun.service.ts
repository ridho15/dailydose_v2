import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { ApiProblem } from '../identity/security';
import { TABEL_PREFERENSI_BAHASA, bahasaValid, type Bahasa } from './bahasa';

type ModelPreferensi = {
  findUnique?: (args: unknown) => Promise<{ bahasa: string } | null>;
  upsert?: (args: unknown) => Promise<unknown>;
};

/** Bahasa tampilan milik akun yang sedang masuk (hanya miliknya sendiri: `principal.userId`). */
@Injectable()
export class BahasaAkunService {
  constructor(private readonly db: PrismaService) {}

  private get model(): ModelPreferensi | undefined {
    return (this.db as unknown as { preferensiBahasa?: ModelPreferensi }).preferensiBahasa;
  }

  /** `null` = akun belum pernah memilih (atau tabel `preferensi_bahasa` belum dibuat). */
  async baca(principal: SessionPrincipal): Promise<{ bahasa: Bahasa | null }> {
    const model = this.model;
    if (typeof model?.findUnique !== 'function') return { bahasa: null };
    const row = await bacaOpsional(
      TABEL_PREFERENSI_BAHASA,
      () => model.findUnique!({ where: { userId: principal.userId }, select: { bahasa: true } }),
      null,
    );
    return { bahasa: bahasaValid(row?.bahasa) ? row.bahasa : null };
  }

  /**
   * Menyimpan pilihan bahasa. Selama tabelnya belum dibuat, jawabannya `tersimpan: false` (bukan galat):
   * pilihan tetap berlaku di browser lewat cookie, hanya belum ikut ke akun.
   */
  async simpan(principal: SessionPrincipal, body: unknown): Promise<{ bahasa: Bahasa; tersimpan: boolean }> {
    const bahasa = (body as { bahasa?: unknown } | null | undefined)?.bahasa;
    if (!bahasaValid(bahasa))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'bahasa', issue: 'Pilih salah satu: id, en, zh' },
      ]);
    const model = this.model;
    if (typeof model?.upsert !== 'function' || !(await tabelOpsionalAda(this.db, TABEL_PREFERENSI_BAHASA)))
      return { bahasa, tersimpan: false };
    const tersimpan = await bacaOpsional(
      TABEL_PREFERENSI_BAHASA,
      async () => {
        await model.upsert!({
          where: { userId: principal.userId },
          create: { userId: principal.userId, bahasa },
          update: { bahasa },
        });
        return true;
      },
      false,
    );
    return { bahasa, tersimpan };
  }
}
