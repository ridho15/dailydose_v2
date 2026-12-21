import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem, ENTITY_ID_REGEX } from '../identity/security';
import {
  CLIENT_ID_DOKU,
  DOKU_CHECKOUT_PATH,
  LINGKUNGAN_DOKU,
  baseUrlDoku,
  bukaRahasia,
  invoiceDoku,
  kunciDoku,
  metodeBayarDoku,
  sandiRahasia,
  tandaTanganCocok,
  tandaTanganDoku,
  waktuDoku,
} from './doku';
import { PaymentReviewService } from './verifikasi-pembayaran.service';

const TABEL_CABANG = 'doku_cabang';
const TABEL_TRANSAKSI = 'doku_transaksi';
const TIMEOUT_MS = 15_000;
/** Lama QR/VA berlaku, dan sisa waktu pesanan minimal agar sesi DOKU baru boleh dibuat. */
const MENIT_BAYAR_MAKS = 60;
const MENIT_SISA_MIN = 5;
/** Jeda minimal antar-cek status ke DOKU untuk satu transaksi (cadangan bila notifikasi terlambat). */
const JEDA_CEK_MS = 30_000;

/** Pelaku sistem untuk pelunasan DOKU: lolos cek izin persetujuan, tanpa akun pengguna. */
export const PELAKU_DOKU: SessionPrincipal = {
  sessionId: 'sistem:doku',
  userId: '',
  roles: [{ role: 'SUPER_OWNER', branchId: null }],
  capabilities: ['payment:review', 'payment:decide', 'branch:all'],
  branchIds: [],
};

export type StatusTransaksiDoku = 'MENUNGGU' | 'LUNAS' | 'GAGAL' | 'LUNAS_TERLAMBAT' | 'NOMINAL_BEDA';

export interface SetelanDokuCabang {
  branchId: string;
  /** Tabel sudah dibuat dan env DOKU_KEY terisi. */
  tersedia: boolean;
  alasanTidakTersedia: 'TABLE_MISSING' | 'KEY_MISSING' | null;
  aktif: boolean;
  clientId: string | null;
  lingkungan: string;
  adaSecret: boolean;
  updatedAt: string | null;
}

export interface TransaksiDokuMember {
  status: StatusTransaksiDoku;
  paymentUrl: string | null;
  kedaluwarsaAt: string;
  channel: string | null;
  amountRp: number;
}

export interface StatusDokuPesanan {
  /** Cabang pesanan ini menerima QRIS/VA lewat DOKU. */
  tersedia: boolean;
  transaksi: TransaksiDokuMember | null;
}

type Kredensial = { branchId: string; clientId: string; secret: string; lingkungan: string };

type DokuTransaksiRow = {
  id: string;
  purchaseId: string;
  branchId: string;
  invoiceNumber: string;
  amountRp: number;
  status: string;
  paymentUrl: string;
  kedaluwarsaAt: Date;
  channel: string | null;
  dicekAt: Date | null;
  createdAt: Date;
};

export type HasilNotifikasi = { http: number; hasil: string };

/** Pembayaran QRIS dan Virtual Account lewat DOKU Checkout, satu akun merchant per cabang (per PT). */
@Injectable()
export class DokuService {
  private readonly logger = new Logger(DokuService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    private readonly review: PaymentReviewService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  // ------------------------------------------------------------------ setelan cabang

  private izinSetelan(principal: SessionPrincipal, branchId: string, ubah: boolean) {
    if (!ENTITY_ID_REGEX.test(branchId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const superOwner = principal.roles.some((r) => r.role === 'SUPER_OWNER');
    // Kredensial menentukan ke rekening PT mana uang member masuk: hanya Super Owner yang mengubah.
    const boleh = ubah ? superOwner : superOwner || this.policy.hasCapability(principal, 'branch:own', branchId);
    if (!boleh) throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  private async ketersediaan(): Promise<SetelanDokuCabang['alasanTidakTersedia']> {
    if (!(await tabelOpsionalAda(this.db, TABEL_CABANG)) || !(await tabelOpsionalAda(this.db, TABEL_TRANSAKSI)))
      return 'TABLE_MISSING';
    return kunciDoku() ? null : 'KEY_MISSING';
  }

  async setelan(principal: SessionPrincipal, branchId: string): Promise<SetelanDokuCabang> {
    this.izinSetelan(principal, branchId, false);
    const alasan = await this.ketersediaan();
    const row =
      alasan === 'TABLE_MISSING'
        ? null
        : await bacaOpsional(TABEL_CABANG, () => this.db.dokuCabang.findUnique({ where: { branchId } }), null);
    return {
      branchId,
      tersedia: alasan === null,
      alasanTidakTersedia: alasan,
      aktif: Boolean(row?.aktif) && alasan === null,
      clientId: row?.clientId ?? null,
      lingkungan: row?.lingkungan ?? 'SANDBOX',
      adaSecret: Boolean(row?.secretSandi),
      updatedAt: row?.updatedAt?.toISOString() ?? null,
    };
  }

  async ubahSetelan(
    principal: SessionPrincipal,
    branchId: string,
    input: { clientId?: unknown; secretKey?: unknown; lingkungan?: unknown; aktif?: unknown },
  ): Promise<SetelanDokuCabang> {
    this.izinSetelan(principal, branchId, true);
    const detail: Array<{ field: string; issue: string }> = [];
    const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : '';
    if (!CLIENT_ID_DOKU.test(clientId)) detail.push({ field: 'clientId', issue: 'INVALID' });
    const secret = typeof input.secretKey === 'string' ? input.secretKey.trim() : '';
    if (secret && (secret.length < 8 || secret.length > 256 || /\s/u.test(secret)))
      detail.push({ field: 'secretKey', issue: 'INVALID' });
    const lingkungan = typeof input.lingkungan === 'string' ? input.lingkungan : '';
    if (!(LINGKUNGAN_DOKU as readonly string[]).includes(lingkungan))
      detail.push({ field: 'lingkungan', issue: 'INVALID' });
    if (typeof input.aktif !== 'boolean') detail.push({ field: 'aktif', issue: 'REQUIRED_BOOLEAN' });
    if (detail.length > 0) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, detail);

    const alasan = await this.ketersediaan();
    if (alasan) throw new ApiProblem('DOKU_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE, false, [{ field: 'doku', issue: alasan }]);
    const kunci = kunciDoku()!;
    const cabang = await this.db.cabang.findUnique({ where: { id: branchId }, select: { id: true } });
    if (!cabang) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const lama = await this.db.dokuCabang.findUnique({ where: { branchId } });
    if (!secret && !lama?.secretSandi)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'secretKey', issue: 'REQUIRED' },
      ]);
    const secretSandi = secret ? sandiRahasia(secret, kunci) : lama!.secretSandi;
    await this.db.dokuCabang.upsert({
      where: { branchId },
      create: { branchId, clientId, secretSandi, lingkungan, aktif: input.aktif as boolean, updatedById: principal.userId },
      update: { clientId, secretSandi, lingkungan, aktif: input.aktif as boolean, updatedById: principal.userId },
    });
    void this.audit
      ?.record({
        action: 'payment.doku_settings_updated',
        resourceType: 'Branch',
        resourceId: branchId,
        branchId,
        actorUserId: principal.userId,
        // Secret Key tidak pernah dicatat, hanya fakta bahwa ia diganti.
        details: { clientId, lingkungan, aktif: input.aktif, secretDiganti: Boolean(secret) },
      })
      .catch(() => undefined);
    return this.setelan(principal, branchId);
  }

  private async kredensialCabang(branchId: string): Promise<Kredensial | null> {
    if (await this.ketersediaan()) return null;
    const row = await bacaOpsional(TABEL_CABANG, () => this.db.dokuCabang.findUnique({ where: { branchId } }), null);
    if (!row?.aktif) return null;
    try {
      return { branchId, clientId: row.clientId, secret: bukaRahasia(row.secretSandi, kunciDoku()!), lingkungan: row.lingkungan };
    } catch {
      this.logger.error(`Secret Key DOKU cabang ${branchId} tidak bisa dibuka; DOKU_KEY berubah? Isi ulang di setelan cabang.`);
      return null;
    }
  }

  // ------------------------------------------------------------------ pembayaran member

  private async pesananMilik(principal: SessionPrincipal, purchaseId: string) {
    if (!ENTITY_ID_REGEX.test(purchaseId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const purchase = await this.db.pembelian.findUnique({
      where: { id: purchaseId },
      include: { package: { select: { name: true } }, user: { select: { displayName: true, email: true, phone: true } } },
    });
    // Pesanan orang lain dijawab sama seperti tidak ada.
    if (!purchase || purchase.userId !== principal.userId)
      throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    return purchase;
  }

  private terakhir(purchaseId: string) {
    return bacaOpsional(
      TABEL_TRANSAKSI,
      () => this.db.dokuTransaksi.findFirst({ where: { purchaseId }, orderBy: { createdAt: 'desc' } }),
      null,
    ) as Promise<DokuTransaksiRow | null>;
  }

  private untukMember(row: DokuTransaksiRow | null, now = new Date()): TransaksiDokuMember | null {
    if (!row) return null;
    const kedaluwarsa = row.status === 'MENUNGGU' && row.kedaluwarsaAt <= now;
    return {
      status: (kedaluwarsa ? 'GAGAL' : row.status) as StatusTransaksiDoku,
      paymentUrl: row.status === 'MENUNGGU' && !kedaluwarsa ? row.paymentUrl : null,
      kedaluwarsaAt: row.kedaluwarsaAt.toISOString(),
      channel: row.channel,
      amountRp: row.amountRp,
    };
  }

  async statusPesanan(principal: SessionPrincipal, purchaseId: string): Promise<StatusDokuPesanan> {
    const purchase = await this.pesananMilik(principal, purchaseId);
    const kredensial = await this.kredensialCabang(purchase.branchId);
    let row = await this.terakhir(purchase.id);
    // Cadangan bila notifikasi DOKU terlambat atau hilang: tanya status langsung, paling sering tiap 30 detik.
    if (kredensial && row?.status === 'MENUNGGU' && Date.now() - (row.dicekAt ?? row.createdAt).getTime() > JEDA_CEK_MS) {
      await this.cekStatusKeDoku(kredensial, row).catch((error: unknown) =>
        this.logger.warn(`Cek status DOKU ${row!.invoiceNumber} gagal: ${(error as Error).message}`),
      );
      row = await this.terakhir(purchase.id);
    }
    return { tersedia: Boolean(kredensial) && purchase.status === 'PENDING', transaksi: this.untukMember(row) };
  }

  async buatPembayaran(principal: SessionPrincipal, purchaseId: string): Promise<TransaksiDokuMember> {
    const purchase = await this.pesananMilik(principal, purchaseId);
    if (purchase.status !== 'PENDING')
      throw new ApiProblem('PURCHASE_NOT_PAYABLE', HttpStatus.CONFLICT, false, [{ field: 'status', issue: purchase.status }]);
    const kredensial = await this.kredensialCabang(purchase.branchId);
    if (!kredensial) throw new ApiProblem('DOKU_NOT_ENABLED', HttpStatus.CONFLICT);

    const now = new Date();
    const lama = await this.terakhir(purchase.id);
    // Sesi yang masih berlaku dipakai lagi: klik "Bayar" dua kali tidak membuat dua QR/VA.
    if (lama?.status === 'MENUNGGU' && lama.kedaluwarsaAt.getTime() - now.getTime() > 60_000) return this.untukMember(lama)!;
    if (lama?.status === 'LUNAS') throw new ApiProblem('PURCHASE_NOT_PAYABLE', HttpStatus.CONFLICT);

    const sisaMenit = purchase.paymentExpiresAt
      ? Math.floor((purchase.paymentExpiresAt.getTime() - now.getTime()) / 60_000) - 1
      : MENIT_BAYAR_MAKS;
    if (sisaMenit < MENIT_SISA_MIN) throw new ApiProblem('PAYMENT_WINDOW_TOO_SHORT', HttpStatus.CONFLICT);
    const menit = Math.min(MENIT_BAYAR_MAKS, sisaMenit);

    const urutan = (await this.db.dokuTransaksi.count({ where: { purchaseId: purchase.id } })) + 1;
    const invoice = invoiceDoku(purchase.invoiceNumber, urutan);
    const web = (process.env.PUBLIC_WEB_BASE_URL ?? '').trim().replace(/\/+$/u, '');
    const badan = JSON.stringify({
      order: {
        amount: purchase.totalAmountRp,
        invoice_number: invoice,
        currency: 'IDR',
        ...(web ? { callback_url: `${web}/orders/${purchase.id}`, callback_url_result: `${web}/orders/${purchase.id}` } : {}),
        line_items: [
          {
            id: purchase.packageId,
            name: purchase.package.name.slice(0, 120),
            quantity: 1,
            price: purchase.totalAmountRp,
          },
        ],
      },
      payment: { payment_due_date: menit, payment_method_types: metodeBayarDoku() },
      customer: {
        id: purchase.userId,
        name: (purchase.user.displayName || 'Member Daily Dose').slice(0, 64),
        ...(purchase.user.email ? { email: purchase.user.email } : {}),
        ...(purchase.user.phone ? { phone: purchase.user.phone.replace(/[^0-9]/gu, '').slice(0, 16) } : {}),
      },
    });
    const jawaban = await this.panggil(kredensial, 'POST', DOKU_CHECKOUT_PATH, badan);
    const url = (jawaban as { response?: { payment?: { url?: unknown } } })?.response?.payment?.url;
    if (typeof url !== 'string' || !/^https:\/\//u.test(url)) {
      this.logger.error(`DOKU checkout ${invoice} tanpa payment.url yang sah.`);
      throw new ApiProblem('DOKU_REQUEST_FAILED', HttpStatus.BAD_GATEWAY, true);
    }
    const row = await this.db.dokuTransaksi.create({
      data: {
        id: randomUUID(),
        purchaseId: purchase.id,
        branchId: purchase.branchId,
        invoiceNumber: invoice,
        amountRp: purchase.totalAmountRp,
        status: 'MENUNGGU',
        paymentUrl: url,
        kedaluwarsaAt: new Date(now.getTime() + menit * 60_000),
      },
    });
    void this.audit
      ?.record({
        action: 'payment.doku_checkout_created',
        resourceType: 'Purchase',
        resourceId: purchase.id,
        branchId: purchase.branchId,
        actorUserId: principal.userId,
        details: { invoice, amountRp: purchase.totalAmountRp, lingkungan: kredensial.lingkungan },
      })
      .catch(() => undefined);
    return this.untukMember(row)!;
  }

  private async panggil(kredensial: Kredensial, method: 'GET' | 'POST', target: string, badan?: string): Promise<unknown> {
    const requestId = randomUUID();
    const timestamp = waktuDoku();
    const headers: Record<string, string> = {
      'Client-Id': kredensial.clientId,
      'Request-Id': requestId,
      'Request-Timestamp': timestamp,
      Signature: tandaTanganDoku({ clientId: kredensial.clientId, requestId, timestamp, target, secret: kredensial.secret, badan }),
      accept: 'application/json',
    };
    if (badan !== undefined) headers['content-type'] = 'application/json';
    let response: Response;
    try {
      response = await fetch(`${baseUrlDoku(kredensial.lingkungan)}${target}`, {
        method,
        headers,
        body: badan,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`DOKU ${method} ${target} tidak terjangkau: ${(error as Error).message}`);
      throw new ApiProblem('DOKU_REQUEST_FAILED', HttpStatus.BAD_GATEWAY, true);
    }
    const isi = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      // Isi galat DOKU dicatat tanpa data member; tidak pernah diteruskan mentah ke klien.
      const pesan = JSON.stringify((isi as { error?: unknown; message?: unknown })?.error ?? (isi as { message?: unknown })?.message ?? null).slice(0, 300);
      this.logger.error(`DOKU ${method} ${target} cabang ${kredensial.branchId} HTTP ${response.status}: ${pesan}`);
      throw new ApiProblem('DOKU_REQUEST_FAILED', HttpStatus.BAD_GATEWAY, response.status >= 500);
    }
    return isi;
  }

  private async cekStatusKeDoku(kredensial: Kredensial, row: DokuTransaksiRow) {
    await this.db.dokuTransaksi.update({ where: { id: row.id }, data: { dicekAt: new Date() } });
    const isi = (await this.panggil(kredensial, 'GET', `/orders/v1/status/${encodeURIComponent(row.invoiceNumber)}`)) as DokuPayload;
    if (isi?.transaction?.status !== 'SUCCESS') return;
    // Respons cek status diambil sendiri dari DOKU dengan permintaan bertanda tangan untuk invoice ini. Bila DOKU
    // tidak menyertakan nominal, pakai nominal yang kita kirim saat membuat sesi; bila menyertakan, tetap dicocokkan.
    const nominal = isi.order?.amount ?? row.amountRp;
    await this.lunasi(row, { ...isi, order: { ...isi.order, amount: nominal } }, 'cek-status');
  }

  // ------------------------------------------------------------------ notifikasi DOKU

  /**
   * Notifikasi HTTP dari DOKU (URL diatur di DOKU Back Office tiap akun PT). Cabang dikenali dari
   * Client-Id, tanda tangan diperiksa dengan Secret Key cabang itu atas badan mentah.
   */
  async terimaNotifikasi(headers: Record<string, string | undefined>, target: string, badan: Buffer): Promise<HasilNotifikasi> {
    const clientId = headers['client-id'];
    const requestId = headers['request-id'];
    const timestamp = headers['request-timestamp'];
    const signature = headers['signature'];
    if (!clientId || !requestId || !timestamp || !signature || !CLIENT_ID_DOKU.test(clientId) || requestId.length > 128 || timestamp.length > 64)
      return { http: 401, hasil: 'HEADER_TIDAK_LENGKAP' };
    if ((await this.ketersediaan()) !== null) return { http: 503, hasil: 'TIDAK_TERSEDIA' };

    const cabangDenganClient = await this.db.dokuCabang.findMany({ where: { clientId } });
    let terverifikasi: Kredensial | null = null;
    for (const row of cabangDenganClient) {
      let secret: string;
      try {
        secret = bukaRahasia(row.secretSandi, kunciDoku()!);
      } catch {
        continue;
      }
      const diharapkan = tandaTanganDoku({ clientId, requestId, timestamp, target, secret, badan });
      if (tandaTanganCocok(diharapkan, signature)) {
        terverifikasi = { branchId: row.branchId, clientId, secret, lingkungan: row.lingkungan };
        break;
      }
    }
    if (!terverifikasi) {
      this.logger.warn(`Notifikasi DOKU ditolak: tanda tangan tidak cocok (Client-Id ${clientId}).`);
      return { http: 401, hasil: 'TANDA_TANGAN_SALAH' };
    }

    let isi: DokuPayload;
    try {
      isi = JSON.parse(badan.toString('utf8')) as DokuPayload;
    } catch {
      return { http: 400, hasil: 'BADAN_TIDAK_SAH' };
    }
    const invoice = isi?.order?.invoice_number;
    if (typeof invoice !== 'string' || invoice.length > 64) return { http: 400, hasil: 'TANPA_INVOICE' };
    const row = (await this.db.dokuTransaksi.findUnique({ where: { invoiceNumber: invoice } })) as DokuTransaksiRow | null;
    // Invoice asing atau milik cabang lain (Client-Id beda PT): diakui agar DOKU berhenti mengulang, dicatat.
    const sahCabang = row && cabangDenganClient.some((c) => c.branchId === row.branchId);
    if (!row || !sahCabang) {
      this.logger.warn(`Notifikasi DOKU untuk invoice ${invoice} tidak dikenali untuk Client-Id ${clientId}.`);
      return { http: 200, hasil: 'INVOICE_TIDAK_DIKENAL' };
    }
    const status = isi?.transaction?.status;
    if (status === 'SUCCESS') return { http: 200, hasil: await this.lunasi(row, isi, 'notifikasi') };
    if (status === 'FAILED' && row.status === 'MENUNGGU')
      await this.db.dokuTransaksi.updateMany({ where: { id: row.id, status: 'MENUNGGU' }, data: { status: 'GAGAL' } });
    return { http: 200, hasil: `STATUS_${typeof status === 'string' ? status.slice(0, 20) : 'KOSONG'}` };
  }

  /**
   * Menandai lunas sekali saja (aman untuk notifikasi berulang dan cek status bersamaan), lalu
   * menyetujui pesanan lewat jalur yang sama dengan verifikasi admin sehingga paket aktif.
   */
  private async lunasi(row: DokuTransaksiRow, isi: DokuPayload, sumber: string): Promise<string> {
    const nominal = Number(isi?.order?.amount);
    const channel = String(isi?.channel?.id ?? isi?.service?.id ?? '').slice(0, 64) || null;
    if (!Number.isFinite(nominal) || Math.round(nominal) !== row.amountRp) {
      await this.db.dokuTransaksi.updateMany({ where: { id: row.id, status: 'MENUNGGU' }, data: { status: 'NOMINAL_BEDA', channel } });
      await this.catatAudit('payment.doku_amount_mismatch', row, { nominalDoku: nominal, nominalPesanan: row.amountRp, sumber });
      return 'NOMINAL_BEDA';
    }
    const klaim = await this.db.dokuTransaksi.updateMany({
      where: { id: row.id, status: { in: ['MENUNGGU', 'GAGAL'] } },
      data: { status: 'LUNAS', dibayarAt: new Date(), channel },
    });
    if (klaim.count === 0) return 'SUDAH_DIPROSES';

    const purchase = await this.db.pembelian.findUnique({ where: { id: row.purchaseId }, select: { status: true } });
    if (purchase?.status === 'PENDING' || purchase?.status === 'WAITING_VERIFICATION') {
      try {
        if (channel === 'QRIS') await this.db.pembelian.update({ where: { id: row.purchaseId }, data: { paymentMethod: 'QRIS' } });
        await this.review.decide(
          PELAKU_DOKU,
          row.purchaseId,
          'APPROVED',
          { reasonCode: 'PAYMENT_VERIFIED', note: `Lunas otomatis lewat DOKU (${channel ?? 'DOKU'}).` },
          `doku:${row.invoiceNumber}`,
          `doku:${row.invoiceNumber}`,
        );
      } catch (error) {
        // Gagal menyetujui (mis. database sibuk): kembalikan ke MENUNGGU supaya notifikasi ulangan DOKU memprosesnya lagi.
        await this.db.dokuTransaksi.update({ where: { id: row.id }, data: { status: 'MENUNGGU', dibayarAt: null } });
        this.logger.error(`Pelunasan DOKU ${row.invoiceNumber} gagal diproses: ${(error as Error).message}`);
        throw error;
      }
      await this.catatAudit('payment.doku_paid', row, { channel, sumber });
      return 'LUNAS';
    }
    // Uang masuk tetapi pesanan sudah kedaluwarsa, dibatalkan, ditolak, atau sudah lunas dengan cara lain:
    // jangan aktifkan paket diam-diam, catat untuk refund atau penanganan manual.
    await this.db.dokuTransaksi.update({ where: { id: row.id }, data: { status: 'LUNAS_TERLAMBAT' } });
    await this.catatAudit('payment.doku_paid_needs_review', row, { channel, sumber, statusPesanan: purchase?.status ?? null });
    this.logger.warn(`DOKU ${row.invoiceNumber} lunas tetapi pesanan berstatus ${purchase?.status ?? 'tidak ada'}; perlu ditinjau.`);
    return 'LUNAS_TERLAMBAT';
  }

  private async catatAudit(action: string, row: DokuTransaksiRow, details: Record<string, unknown>) {
    await this.audit
      ?.record({
        action,
        resourceType: 'Purchase',
        resourceId: row.purchaseId,
        branchId: row.branchId,
        details: { invoice: row.invoiceNumber, amountRp: row.amountRp, ...details },
      })
      .catch(() => undefined);
  }
}

type DokuPayload = {
  order?: { invoice_number?: unknown; amount?: unknown };
  transaction?: { status?: unknown };
  channel?: { id?: unknown };
  service?: { id?: unknown };
};
