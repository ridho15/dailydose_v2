import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationWriterService } from './notification-writer.service';
import { WhatsAppGatewayService } from './whatsapp-gateway.service';

export interface PemberitahuanSuperOwner {
  /** Kunci unik kejadian: notifikasi aplikasi dan WhatsApp dikirim sekali per kunci. */
  kunci: string;
  judul: string;
  isi: string;
  kategori: string;
  href: string;
  branchId?: string | null;
  payload?: Record<string, unknown>;
}

/**
 * Pemberitahuan ke semua Super Owner aktif lewat notifikasi aplikasi dan WhatsApp. Kegagalan kirim
 * hanya dicatat di log server, tidak pernah menggagalkan pemanggil.
 */
@Injectable()
export class PemberitahuanSuperOwnerService {
  private readonly logger = new Logger('PemberitahuanSuperOwner');

  constructor(
    private readonly db: PrismaService,
    private readonly notif: NotificationWriterService,
    private readonly wa: WhatsAppGatewayService,
  ) {}

  async kirim(p: PemberitahuanSuperOwner): Promise<number> {
    const penerima: Array<{ id: string; phone: string | null }> = await this.db.user.findMany({
      where: { role: 'SUPER_OWNER', status: 'ACTIVE', stoppedAt: null },
      select: { id: true, phone: true },
    });
    for (const so of penerima) {
      await this.notif
        .writeForUser(this.db, {
          userId: so.id,
          ...(p.branchId ? { branchId: p.branchId } : {}),
          eventKey: p.kunci,
          category: p.kategori,
          tone: 'WARNING',
          title: p.judul,
          message: p.isi,
          href: p.href,
        })
        .catch((e) => this.logger.warn(`Notifikasi ${p.kunci} gagal: ${(e as Error).message}`));
      if (so.phone)
        await this.wa
          .sendMessage({
            to: so.phone,
            text: `*${p.judul}*\n${p.isi}`,
            recipientType: 'OWNER',
            reminderType: p.kunci.slice(0, 64),
            branchId: p.branchId ?? null,
            dedupWindowMs: 7 * 86_400_000,
            payload: p.payload,
          })
          .catch((e) => this.logger.warn(`WhatsApp ${p.kunci} gagal: ${(e as Error).message}`));
    }
    return penerima.length;
  }
}
