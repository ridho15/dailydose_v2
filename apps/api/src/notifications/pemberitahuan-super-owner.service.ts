import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationWriterService } from './notification-writer.service';
import { WhatsAppGatewayService } from './whatsapp-gateway.service';
import { penyelesaiBahasa, teksUntuk, type TeksServer } from '../bahasa/bahasa';

export interface PemberitahuanSuperOwner {
  /** Kunci unik kejadian: notifikasi aplikasi dan WhatsApp dikirim sekali per kunci. */
  kunci: string;
  /** Teks bahasa Indonesia (dipakai juga untuk Super Owner tanpa pilihan bahasa). */
  judul: string;
  isi: string;
  /** Templat yang sama untuk penerima berbahasa lain; lihat `pemberitahuanTeks`. */
  terjemahan?: { judul: TeksServer; isi: TeksServer };
  kategori: string;
  href: string;
  branchId?: string | null;
  payload?: Record<string, unknown>;
}

/** Judul + isi bahasa Indonesia beserta templatnya, untuk disebar ke `PemberitahuanSuperOwner`. */
export const pemberitahuanTeks = (judul: TeksServer, isi: TeksServer) => ({
  judul: teksUntuk('id', judul),
  isi: teksUntuk('id', isi),
  terjemahan: { judul, isi },
});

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
    const bahasaDari = penyelesaiBahasa(this.db);
    for (const so of penerima) {
      const bahasa = await bahasaDari(so.id);
      const judul = p.terjemahan && bahasa !== 'id' ? teksUntuk(bahasa, p.terjemahan.judul) : p.judul;
      const isi = p.terjemahan && bahasa !== 'id' ? teksUntuk(bahasa, p.terjemahan.isi) : p.isi;
      await this.notif
        .writeForUser(this.db, {
          userId: so.id,
          ...(p.branchId ? { branchId: p.branchId } : {}),
          eventKey: p.kunci,
          category: p.kategori,
          tone: 'WARNING',
          title: judul,
          message: isi,
          href: p.href,
        })
        .catch((e) => this.logger.warn(`Notifikasi ${p.kunci} gagal: ${(e as Error).message}`));
      if (so.phone)
        await this.wa
          .sendMessage({
            to: so.phone,
            text: `*${judul}*\n${isi}`,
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
