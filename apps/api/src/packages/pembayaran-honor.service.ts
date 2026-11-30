import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { PRIVATE_FILE_STORAGE, type PrivateFileStorage } from '../identity/private-file-storage';
import { ApiProblem } from '../identity/security';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { WhatsAppGatewayService } from '../notifications/whatsapp-gateway.service';
import {
  bahasaPengguna,
  localeServer,
  tanggalServer,
  terjemahkanServer,
  teks,
  teksUntuk,
  type Bahasa,
} from '../bahasa/bahasa';
import { periksaNota, type BerkasNota } from './nota-pengeluaran';
import { CAP_TRANSFER_HONOR, TransferHonorService } from './transfer-honor.service';

/**
 * Pembayaran honor instruktur per bulan (keputusan pemilik 30 November 2026). Setelah transfer, Finance /
 * Super Owner mengunggah bukti transfer dan menandai instruktur yang dibayar; nominalnya diambil dari
 * hitungan sistem bulan itu (sama dengan berkas KlikBCA) dan disimpan apa adanya. Setiap instruktur yang
 * dibayar menerima notifikasi aplikasi dan WhatsApp. Bukti transfer hanya bisa dibuka pemegang
 * `finance:export`: bukti transfer massal memuat nominal instruktur lain.
 */

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const namaPeriode = (periode: string) => `${BULAN[Number(periode.slice(5, 7)) - 1]} ${periode.slice(0, 4)}`;

export interface StatusHonorBulan {
  periode: string;
  /** False bila tabel pembayaran_honor belum dibuat: status dibayar belum bisa dicatat. */
  siap: boolean;
  baris: Array<{
    instructorId: string;
    nama: string;
    /** Honor bulan itu menurut hitungan sistem sekarang. */
    honorRp: number;
    rekening: { bankName: string; akhiran: string } | null;
    status: 'DIBAYAR' | 'BELUM';
    pembayaran: { id: string; jumlahRp: number; dibayarPada: string; batchId: string } | null;
    /** Honor sekarang dikurangi yang sudah dibayar (mis. ada koreksi jam setelah transfer). */
    selisihRp: number;
    /** Rincian honor per cabang menurut hitungan sekarang; disimpan saat transfer dicatat. */
    perCabang: { branchId: string; jumlahRp: number }[];
  }>;
  totalHonorRp: number;
  totalDibayarRp: number;
  /**
   * Transfer yang dicatat sebelum rincian per cabang ada (tabel pembayaran_honor_cabang): tidak ikut
   * mengurangi kas payroll dan dana aktual cabang.
   */
  tanpaRincian: number;
}

function periodeSah(periode: unknown, now: Date): string {
  const p = typeof periode === 'string' ? periode.trim() : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p))
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'period', issue: 'INVALID' }]);
  const bulanIni = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now).slice(0, 7);
  if (p > bulanIni)
    throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'period', issue: 'FUTURE' }]);
  return p;
}

const tanggalWib = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);

/**
 * Tanggal transfer (YYYY-MM-DD, WIB): bawaan hari ini, tidak boleh di masa depan atau sebelum tanggal 1
 * bulan honor. Disimpan sebagai pukul 12.00 WIB (05.00 UTC) supaya tanggal UTC-nya sama dengan tanggal
 * WIB: batas bulan laporan keuangan memakai tengah malam UTC (finance-range.ts).
 */
export function tanggalTransferSah(nilai: unknown, periode: string, now: Date): Date {
  const hariIni = tanggalWib(now);
  const t = nilai === undefined || nilai === null || nilai === '' ? hariIni : typeof nilai === 'string' ? nilai.trim() : '';
  const salah = (issue: string) =>
    new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'tanggalTransfer', issue }]);
  const d = new Date(`${t}T05:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t)
    throw salah('INVALID');
  if (t > hariIni) throw salah('FUTURE');
  if (t < `${periode}-01`) throw salah('BEFORE_PERIOD');
  return d;
}

function rentangBulan(periode: string) {
  const [y, m] = periode.split('-').map(Number) as [number, number];
  const akhir = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: `${periode}-01`, until: akhir };
}

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

@Injectable()
export class PembayaranHonorService {
  private readonly logger = new Logger('PembayaranHonor');

  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    private readonly transfer: TransferHonorService,
    @Optional() private readonly audit?: AuditService,
    @Optional() @Inject(PRIVATE_FILE_STORAGE) private readonly storage?: PrivateFileStorage,
    @Optional() private readonly notif?: NotificationWriterService,
    @Optional() private readonly wa?: WhatsAppGatewayService,
  ) {}

  private async tabelSiap() {
    return typeof this.db.pembayaranHonor?.findMany === 'function' && (await tabelOpsionalAda(this.db, 'pembayaran_honor'));
  }

  /** Pencatatan baru butuh tabel rincian per cabang juga: tanpa itu kas dan dana aktual tidak berkurang. */
  private async rincianSiap() {
    return (
      typeof this.db.pembayaranHonorCabang?.findMany === 'function' &&
      (await tabelOpsionalAda(this.db, 'pembayaran_honor_cabang'))
    );
  }

  async status(principal: SessionPrincipal, input: { period?: string }, now = new Date()): Promise<StatusHonorBulan> {
    this.policy.requireCapability(principal.capabilities, CAP_TRANSFER_HONOR);
    const periode = periodeSah(input.period, now);
    const ringkasan = await this.transfer.ringkasan(principal, rentangBulan(periode), now);
    const adaTabel = await this.tabelSiap();
    const siap = adaTabel && (await this.rincianSiap());
    const dibayar = adaTabel
      ? await bacaOpsional(
          'pembayaran_honor',
          () => this.db.pembayaranHonor.findMany({ where: { periode } }),
          [] as Array<{ id: string; instructorId: string; jumlahRp: number; dibayarPada: Date; batchId: string }>,
        )
      : [];
    const per = new Map(dibayar.map((d) => [d.instructorId, d]));
    const baris = ringkasan.baris
      .filter((b) => b.totalRp > 0 || per.has(b.instructorId))
      .map((b) => {
        const d = per.get(b.instructorId);
        return {
          instructorId: b.instructorId,
          nama: b.nama,
          honorRp: b.totalRp,
          rekening: b.rekening ? { bankName: b.rekening.bankName, akhiran: b.rekening.accountNumber.slice(-4) } : null,
          status: d ? ('DIBAYAR' as const) : ('BELUM' as const),
          pembayaran: d
            ? { id: d.id, jumlahRp: d.jumlahRp, dibayarPada: d.dibayarPada.toISOString(), batchId: d.batchId }
            : null,
          selisihRp: d ? b.totalRp - d.jumlahRp : 0,
          perCabang: b.perCabang ?? [],
        };
      });
    let tanpaRincian = 0;
    if (siap && dibayar.length) {
      const ada = await bacaOpsional(
        'pembayaran_honor_cabang',
        () =>
          this.db.pembayaranHonorCabang.findMany({
            where: { pembayaranHonorId: { in: dibayar.map((d) => d.id) } },
            select: { pembayaranHonorId: true },
          }),
        [] as Array<{ pembayaranHonorId: string }>,
      );
      const punya = new Set(ada.map((r) => r.pembayaranHonorId));
      tanpaRincian = dibayar.filter((d) => !punya.has(d.id)).length;
    }
    return {
      periode,
      siap,
      baris,
      totalHonorRp: baris.reduce((s, b) => s + b.honorRp, 0),
      totalDibayarRp: baris.reduce((s, b) => s + (b.pembayaran?.jumlahRp ?? 0), 0),
      tanpaRincian,
    };
  }

  /**
   * Catat transfer satu bulan untuk instruktur terpilih dengan satu bukti. Instruktur yang sudah dibayar
   * atau honornya Rp0 ditolak (tidak dicatat dua kali). Nominal dari hitungan sistem, bukan dari form.
   */
  async catat(
    principal: SessionPrincipal,
    input: { period?: string; instructorIds?: string | string[]; tanggalTransfer?: string },
    berkas: BerkasNota,
    now = new Date(),
  ) {
    this.policy.requireCapability(principal.capabilities, CAP_TRANSFER_HONOR);
    const periode = periodeSah(input.period, now);
    const ids = [...new Set((Array.isArray(input.instructorIds) ? input.instructorIds : String(input.instructorIds ?? '').split(','))
      .map((s) => s.trim())
      .filter(Boolean))];
    if (ids.length === 0)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'instructorIds', issue: 'REQUIRED' }]);
    const dibayarPada = tanggalTransferSah(input.tanggalTransfer, periode, now);
    const bukti = periksaNota(berkas);
    if (!(await this.tabelSiap()) || !(await this.rincianSiap())) throw new ApiProblem('PAYOUT_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    if (!this.storage) throw new ApiProblem('STORAGE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE, true);

    const status = await this.status(principal, { period: periode }, now);
    const per = new Map(status.baris.map((b) => [b.instructorId, b]));
    const masalah: Array<{ field: string; issue: string }> = [];
    for (const id of ids) {
      const b = per.get(id);
      if (!b || b.honorRp <= 0) masalah.push({ field: id, issue: 'NO_HONOR' });
      else if (b.status === 'DIBAYAR') masalah.push({ field: id, issue: 'ALREADY_PAID' });
      // Honor tanpa cabang (hanya koreksi tanpa cabang) tidak bisa dibebankan ke kas cabang mana pun.
      else if (b.perCabang.reduce((s, c) => s + c.jumlahRp, 0) !== b.honorRp) masalah.push({ field: id, issue: 'NO_BRANCH' });
    }
    if (masalah.length) throw new ApiProblem('PAYOUT_REJECTED', HttpStatus.CONFLICT, false, masalah);

    const batchId = randomUUID();
    const buktiKey = `payroll-proofs/${batchId}.${bukti.jenis.ext}`;
    await this.storage.put({ key: buktiKey, content: bukti.buffer });
    const baris = ids.map((id) => ({
      id: randomUUID(),
      batchId,
      periode,
      instructorId: id,
      jumlahRp: per.get(id)!.honorRp,
      buktiKey,
      buktiMime: bukti.jenis.mime,
      dibayarOleh: principal.userId || null,
      dibayarPada,
    }));
    const rincian = baris.flatMap((b) =>
      per.get(b.instructorId)!.perCabang.map((c) => ({
        id: randomUUID(),
        pembayaranHonorId: b.id,
        periode,
        instructorId: b.instructorId,
        branchId: c.branchId,
        jumlahRp: c.jumlahRp,
        dibayarPada,
      })),
    );
    try {
      // Satu transaksi: baris pembayaran tanpa rinciannya tidak boleh tersimpan sendirian.
      await this.db.$transaction(async (tx) => {
        await tx.pembayaranHonor.createMany({ data: baris });
        await tx.pembayaranHonorCabang.createMany({ data: rincian });
      });
    } catch (error) {
      await this.storage.delete(buktiKey).catch(() => undefined);
      // Dua orang mencatat bersamaan: unique (instruktur, periode) menolak yang kedua.
      if ((error as { code?: string }).code === 'P2002') throw new ApiProblem('PAYOUT_REJECTED', HttpStatus.CONFLICT);
      throw error;
    }
    await this.audit?.catat(null, {
      actorId: principal.userId,
      action: 'payroll.honor_paid',
      objectType: 'PayrollBatch',
      objectId: batchId,
      afterMasked: {
        periode,
        tanggalTransfer: dibayarPada.toISOString().slice(0, 10),
        jumlahInstruktur: baris.length,
        totalRp: baris.reduce((s, b) => s + b.jumlahRp, 0),
      },
    });
    for (const b of baris) await this.beritahu(b, per.get(b.instructorId)!.rekening);
    return { batchId, periode, dibayar: baris.length, totalRp: baris.reduce((s, b) => s + b.jumlahRp, 0) };
  }

  /** Notifikasi aplikasi + WhatsApp ke instruktur; kegagalan hanya dicatat di log. */
  private async beritahu(
    b: { instructorId: string; periode: string; jumlahRp: number; dibayarPada: Date },
    rekening: { bankName: string; akhiran: string } | null,
  ) {
    const orang = await this.db.user
      .findUnique({
        where: { id: b.instructorId },
        select: { displayName: true, phone: true, instructorAssignments: { where: { active: true }, select: { branchId: true }, take: 1 } },
      })
      .catch(() => null);
    const tanggal = tanggalServer(b.dibayarPada, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
    const ke = rekening
      ? teks(' ke rekening {bank} ****{akhiran}', { bank: rekening.bankName, akhiran: rekening.akhiran })
      : '';
    const bulan = (bahasa: Bahasa) =>
      bahasa === 'id'
        ? namaPeriode(b.periode)
        : new Intl.DateTimeFormat(localeServer(bahasa), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
            Date.UTC(Number(b.periode.slice(0, 4)), Number(b.periode.slice(5, 7)) - 1, 15),
          );
    const isi = teks('Honor mengajar bulan {bulan} sebesar {jumlah} sudah ditransfer{ke} pada {tanggal}.', {
      bulan,
      jumlah: rp(b.jumlahRp),
      ke,
      tanggal,
    });
    const bahasa = await bahasaPengguna(this.db, b.instructorId);
    await this.notif
      ?.writeForUser(this.db, {
        userId: b.instructorId,
        eventKey: `honor.dibayar:${b.periode}`,
        category: 'PAYMENT',
        tone: 'SUCCESS',
        title: terjemahkanServer(bahasa, 'Honor sudah ditransfer'),
        message: teksUntuk(bahasa, isi),
        href: `/workspace/payroll?period=${b.periode}`,
      })
      .catch((e) => this.logger.warn(`Notifikasi honor ${b.instructorId} gagal: ${(e as Error).message}`));
    if (orang?.phone)
      await this.wa
        ?.sendMessage({
          to: orang.phone,
          text: terjemahkanServer(
            bahasa,
            'Halo {nama},\n\n{isi}\n\nRincian kelas ada di menu Payroll aplikasi Daily Dose. Terima kasih.',
            { nama: orang.displayName.split(/\s+/)[0], isi },
          ),
          recipientType: 'INSTRUCTOR',
          reminderType: `HONOR_DIBAYAR:${b.periode}`,
          branchId: orang.instructorAssignments[0]?.branchId ?? null,
          dedupWindowMs: 60 * 86_400_000,
          payload: { periode: b.periode, jumlahRp: b.jumlahRp },
        })
        .catch((e) => this.logger.warn(`WhatsApp honor ${b.instructorId} gagal: ${(e as Error).message}`));
  }

  async bukti(principal: SessionPrincipal, id: string): Promise<{ mimeType: string; stream: Readable }> {
    this.policy.requireCapability(principal.capabilities, CAP_TRANSFER_HONOR);
    const tidakAda = () => new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !this.storage || !(await this.tabelSiap())) throw tidakAda();
    const row = await this.db.pembayaranHonor.findUnique({ where: { id }, select: { buktiKey: true, buktiMime: true } });
    if (!row) throw tidakAda();
    return { mimeType: row.buktiMime, stream: await this.storage.read(row.buktiKey) };
  }

  /** Status bayar honor satu bulan milik instruktur sendiri (tanpa bukti). */
  async milikSaya(instructorId: string, periode: string) {
    if (!(await this.tabelSiap())) return null;
    const row = await bacaOpsional(
      'pembayaran_honor',
      () => this.db.pembayaranHonor.findUnique({ where: { instructorId_periode: { instructorId, periode } } }),
      null,
    );
    return row ? { jumlahRp: row.jumlahRp, dibayarPada: row.dibayarPada.toISOString() } : null;
  }
}
