import { Injectable, Logger } from '@nestjs/common';
import { TOLERANSI_INSTRUKTUR_MENIT } from '../attendance/check-in-pass';
import { PrismaService } from '../database/prisma.service';
import { NotificationWriterService } from './notification-writer.service';
import { WhatsAppGatewayService } from './whatsapp-gateway.service';

/**
 * Pemberitahuan ke Super Owner bila instruktur lewat dari jam mulai kelas + 10 menit (keputusan pemilik
 * 29 November 2026): (1) kelas sudah lewat batas itu dan instruktur belum tercatat hadir, dan (2) instruktur
 * baru dicatat hadir (manual) sesudah batas itu. Lewat notifikasi aplikasi dan WhatsApp; masing-masing
 * sekali per kelas.
 */

/** Kelas yang belum tercatat diperiksa sampai sekian lama sesudah batas, supaya kelas lama tidak diborong. */
const JENDELA_PERIKSA_MS = 2 * 3_600_000;

type Kelas = {
  id: string;
  startAt: Date;
  branchId: string;
  branch: { name: string; timezone: string } | null;
  classType: { name: string } | null;
  instructor: { displayName: string } | null;
};

export const batasHadirInstruktur = (startAt: Date) => new Date(startAt.getTime() + TOLERANSI_INSTRUKTUR_MENIT * 60_000);

@Injectable()
export class InstrukturTerlambatService {
  private readonly logger = new Logger('InstrukturTerlambat');

  constructor(
    private readonly db: PrismaService,
    private readonly notif: NotificationWriterService,
    private readonly wa: WhatsAppGatewayService,
  ) {}

  private jam(d: Date, zona: string) {
    return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zona })
      .format(d)
      .replace(':', '.');
  }

  private async kirimKeSuperOwner(kelas: Kelas, jenis: 'BELUM_HADIR' | 'TERLAMBAT', judul: string, isi: string) {
    const penerima: Array<{ id: string; phone: string | null }> = await this.db.user.findMany({
      where: { role: 'SUPER_OWNER', status: 'ACTIVE', stoppedAt: null },
      select: { id: true, phone: true },
    });
    for (const so of penerima) {
      await this.notif
        .writeForUser(this.db, {
          userId: so.id,
          branchId: kelas.branchId,
          eventKey: `instruktur.${jenis.toLowerCase()}:${kelas.id}`,
          category: 'SCHEDULE',
          tone: 'WARNING',
          title: judul,
          message: isi,
          href: '/workspace/classes',
        })
        .catch((e) => this.logger.warn(`Notifikasi ${kelas.id} gagal: ${(e as Error).message}`));
      if (so.phone)
        await this.wa
          .sendMessage({
            to: so.phone,
            text: `*${judul}*\n${isi}`,
            recipientType: 'OWNER',
            reminderType: `INSTRUKTUR_${jenis}:${kelas.id}`,
            branchId: kelas.branchId,
            dedupWindowMs: 7 * 86_400_000,
            payload: { classSlotId: kelas.id },
          })
          .catch((e) => this.logger.warn(`WhatsApp ${kelas.id} gagal: ${(e as Error).message}`));
    }
    return penerima.length;
  }

  private ringkas(kelas: Kelas) {
    const zona = kelas.branch?.timezone ?? 'Asia/Jakarta';
    return {
      instruktur: kelas.instructor?.displayName ?? 'Instruktur',
      kelasJam: `${kelas.classType?.name ?? 'Kelas'} pukul ${this.jam(kelas.startAt, zona)}`,
      cabang: kelas.branch?.name ?? '',
      zona,
    };
  }

  /** Dipanggil saat instruktur dicatat hadir; memberi tahu bila sesudah jam mulai + 10 menit. */
  async catatHadir(classSlotId: string, checkedInAt: Date, pencatatId: string | null) {
    const kelas: Kelas | null = await this.db.slotKelas.findUnique({
      where: { id: classSlotId },
      select: {
        id: true,
        startAt: true,
        branchId: true,
        branch: { select: { name: true, timezone: true } },
        classType: { select: { name: true } },
        instructor: { select: { displayName: true } },
      },
    });
    if (!kelas || checkedInAt <= batasHadirInstruktur(kelas.startAt)) return false;
    const pencatat = pencatatId
      ? await this.db.user.findUnique({ where: { id: pencatatId }, select: { displayName: true } })
      : null;
    const dicatatOleh = pencatat?.displayName ?? null;
    const r = this.ringkas(kelas);
    const menit = Math.floor((checkedInAt.getTime() - kelas.startAt.getTime()) / 60_000);
    await this.kirimKeSuperOwner(
      kelas,
      'TERLAMBAT',
      'Instruktur dicatat hadir terlambat',
      `${r.instruktur} dicatat hadir pukul ${this.jam(checkedInAt, r.zona)} (${menit} menit setelah mulai) untuk ${r.kelasJam} di ${r.cabang}${dicatatOleh ? `, dicatat oleh ${dicatatOleh}` : ''}.`,
    );
    return true;
  }

  /** Penjadwal: kelas yang sudah lewat jam mulai + 10 menit tanpa presensi instruktur. */
  async periksaBelumHadir(now = new Date()): Promise<number> {
    const batasAkhir = new Date(now.getTime() - TOLERANSI_INSTRUKTUR_MENIT * 60_000);
    const kelas: Kelas[] = await this.db.slotKelas.findMany({
      where: {
        status: { in: ['PUBLISHED', 'CONFIRMED'] },
        instructorId: { not: null },
        startAt: { gte: new Date(batasAkhir.getTime() - JENDELA_PERIKSA_MS), lte: batasAkhir },
        instructorAttendance: { is: null },
      },
      select: {
        id: true,
        startAt: true,
        branchId: true,
        branch: { select: { name: true, timezone: true } },
        classType: { select: { name: true } },
        instructor: { select: { displayName: true } },
      },
      take: 100,
    });
    for (const k of kelas) {
      const r = this.ringkas(k);
      await this.kirimKeSuperOwner(
        k,
        'BELUM_HADIR',
        'Instruktur belum check-in',
        `${r.instruktur} belum tercatat hadir untuk ${r.kelasJam} di ${r.cabang}, sudah lewat ${TOLERANSI_INSTRUKTUR_MENIT} menit dari jam mulai.`,
      );
    }
    return kelas.length;
  }
}
