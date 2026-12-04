import { Injectable } from '@nestjs/common';
import { TOLERANSI_INSTRUKTUR_MENIT } from '../attendance/check-in-pass';
import { PrismaService } from '../database/prisma.service';
import { PemberitahuanSuperOwnerService, pemberitahuanTeks } from './pemberitahuan-super-owner.service';
import { teks, type TeksServer } from '../bahasa/bahasa';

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
  constructor(
    private readonly db: PrismaService,
    private readonly superOwner: PemberitahuanSuperOwnerService,
  ) {}

  private jam(d: Date, zona: string) {
    return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zona })
      .format(d)
      .replace(':', '.');
  }

  private kirimKeSuperOwner(kelas: Kelas, jenis: 'BELUM_HADIR' | 'TERLAMBAT', judul: TeksServer, isi: TeksServer) {
    return this.superOwner.kirim({
      kunci: `INSTRUKTUR_${jenis}:${kelas.id}`,
      ...pemberitahuanTeks(judul, isi),
      kategori: 'SCHEDULE',
      href: '/workspace/classes',
      branchId: kelas.branchId,
      payload: { classSlotId: kelas.id },
    });
  }

  private ringkas(kelas: Kelas) {
    const zona = kelas.branch?.timezone ?? 'Asia/Jakarta';
    return {
      instruktur: kelas.instructor?.displayName ?? teks('Instruktur'),
      kelasJam: teks('{kelas} pukul {jam}', {
        kelas: kelas.classType?.name ?? teks('Kelas'),
        jam: this.jam(kelas.startAt, zona),
      }),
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
      teks('Instruktur dicatat hadir terlambat'),
      teks('{instruktur} dicatat hadir pukul {jam} ({menit} menit setelah mulai) untuk {kelasJam} di {cabang}{pencatat}.', {
        instruktur: r.instruktur,
        jam: this.jam(checkedInAt, r.zona),
        menit,
        kelasJam: r.kelasJam,
        cabang: r.cabang,
        pencatat: dicatatOleh ? teks(', dicatat oleh {nama}', { nama: dicatatOleh }) : '',
      }),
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
        teks('Instruktur belum check-in'),
        teks('{instruktur} belum tercatat hadir untuk {kelasJam} di {cabang}, sudah lewat {menit} menit dari jam mulai.', {
          instruktur: r.instruktur,
          kelasJam: r.kelasJam,
          cabang: r.cabang,
          menit: TOLERANSI_INSTRUKTUR_MENIT,
        }),
      );
    }
    return kelas.length;
  }
}
