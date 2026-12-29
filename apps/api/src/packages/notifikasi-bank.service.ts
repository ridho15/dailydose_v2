import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { Prisma, PurchaseStatus } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { teks } from '../bahasa/bahasa';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem, ENTITY_ID_REGEX } from '../identity/security';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import {
  APLIKASI_BANK,
  JENDELA_SEBELUM_MS,
  JENDELA_SESUDAH_MS,
  aplikasiBankDiizinkan,
  bacaNotifikasiBank,
  kandidatPesanan,
  namaAplikasiBank,
} from './notifikasi-bank';

const TABEL_HP = 'hp_bank';
const TABEL_NOTIFIKASI = 'notifikasi_bank';
const HARI_SIMPAN_TEKS = 90;
const MAKS_PER_JAM = 300;
const STATUS_TERBUKA: PurchaseStatus[] = [PurchaseStatus.PENDING, PurchaseStatus.WAITING_VERIFICATION];

export type StatusNotifikasiBank = 'cocok' | 'perlu_dicek' | 'bukan_penjualan';

export type HasilTerima = { http: number; body: Record<string, unknown> };

export interface HpBankBaris {
  id: string;
  branchId: string;
  nama: string;
  dibuatOlehNama: string | null;
  createdAt: string;
  terakhirAktifAt: string | null;
}

export interface PesananRingkas {
  id: string;
  invoiceNumber: string;
  customerName: string;
  packageName: string | null;
  totalAmountRp: number;
  status: PurchaseStatus;
  createdAt: string;
}

export interface NotifikasiBankBaris {
  id: string;
  branchId: string;
  aplikasi: string;
  hpNama: string | null;
  diterimaAt: string;
  nominalRp: number;
  pengirim: string | null;
  teks: string | null;
  status: StatusNotifikasiBank;
  dicocokkanOleh: string | null;
  dicocokkanAt: string | null;
  pesanan: PesananRingkas | null;
  kandidat: PesananRingkas[];
}

const hash = (nilai: string) => createHash('sha256').update(nilai).digest('hex');

/**
 * HP Notifikasi Bank: HP Android khusus tiap cabang meneruskan notifikasi uang masuk dari aplikasi bank,
 * server mencocokkannya dengan pesanan cabang itu. Status di sini hanya penanda: pesanan baru lunas
 * setelah staf berwenang menekan Konfirmasi (alur verifikasi pembayaran yang sudah ada).
 */
@Injectable()
export class NotifikasiBankService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly notifikasi?: NotificationWriterService,
  ) {}

  private async siap(): Promise<boolean> {
    return (await tabelOpsionalAda(this.db, TABEL_HP)) && (await tabelOpsionalAda(this.db, TABEL_NOTIFIKASI));
  }

  private async wajibSiap() {
    if (!(await this.siap())) throw new ApiProblem('FEATURE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
  }

  private superOwner(principal: SessionPrincipal) {
    return principal.roles.some((r) => r.role === 'SUPER_OWNER');
  }

  /** Menghubungkan dan mencabut HP: Super Owner, atau Owner cabang itu. */
  private izinKelolaHp(principal: SessionPrincipal, branchId: string) {
    if (!ENTITY_ID_REGEX.test(branchId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (!this.superOwner(principal) && !this.policy.hasCapability(principal, 'branch:own', branchId))
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  /** Melihat uang masuk: peninjau pembayaran cabang, dan Owner cabang (pemilik rekening). */
  private bolehLihat(principal: SessionPrincipal, branchId: string) {
    return (
      this.policy.hasCapability(principal, 'payment:review', branchId) ||
      this.policy.hasCapability(principal, 'purchase:review', branchId) ||
      this.policy.hasCapability(principal, 'branch:own', branchId)
    );
  }

  /**
   * Memasangkan manual dan menandai "Bukan penjualan": yang berwenang memutus pembayaran, atau
   * Owner cabang. Ini hanya penanda; konfirmasi lunas tetap lewat persetujuan pembayaran (payment:decide atau purchase:decide).
   */
  private izinPutus(principal: SessionPrincipal, branchId: string) {
    if (
      !this.policy.hasCapability(principal, 'payment:decide', branchId) &&
      !this.policy.hasCapability(principal, 'purchase:decide', branchId) &&
      !this.policy.hasCapability(principal, 'branch:own', branchId)
    )
      throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  private async namaPelaku(principal: SessionPrincipal) {
    if (!principal.userId) return 'Sistem';
    const user = await this.db.user.findUnique({ where: { id: principal.userId }, select: { displayName: true } });
    return user?.displayName?.slice(0, 128) || 'Staf';
  }

  // ------------------------------------------------------------------ HP

  /** Token asli hanya dikembalikan sekali, lalu disimpan di aplikasi Android; server menyimpan hash-nya. */
  async hubungkanHp(principal: SessionPrincipal, input: { branchId?: unknown; nama?: unknown }) {
    const branchId = typeof input.branchId === 'string' ? input.branchId : '';
    this.izinKelolaHp(principal, branchId);
    await this.wajibSiap();
    const cabang = await this.db.cabang.findUnique({ where: { id: branchId }, select: { id: true } });
    if (!cabang) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const nama = (typeof input.nama === 'string' ? input.nama : '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'HP bank';
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const pelaku = await this.namaPelaku(principal);
    await this.db.hpBank.create({
      data: { id, branchId, nama, tokenHash: hash(token), dibuatOlehId: principal.userId || null, dibuatOlehNama: pelaku },
    });
    void this.audit
      ?.record({
        action: 'bank_notification.device_linked',
        resourceType: 'Branch',
        resourceId: branchId,
        branchId,
        actorUserId: principal.userId,
        details: { hpId: id, nama },
      })
      .catch(() => undefined);
    return { id, branchId, nama, token, packages: Object.keys(APLIKASI_BANK) };
  }

  async daftarHp(principal: SessionPrincipal, branchId: string): Promise<{ tersedia: boolean; items: HpBankBaris[] }> {
    this.izinKelolaHp(principal, branchId);
    if (!(await this.siap())) return { tersedia: false, items: [] };
    const rows = await this.db.hpBank.findMany({
      where: { branchId, dicabutAt: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return {
      tersedia: true,
      items: rows.map((r) => ({
        id: r.id,
        branchId: r.branchId,
        nama: r.nama,
        dibuatOlehNama: r.dibuatOlehNama,
        createdAt: r.createdAt.toISOString(),
        terakhirAktifAt: r.terakhirAktifAt?.toISOString() ?? null,
      })),
    };
  }

  async cabutHp(principal: SessionPrincipal, id: string) {
    if (!ENTITY_ID_REGEX.test(id)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    await this.wajibSiap();
    const hp = await this.db.hpBank.findUnique({ where: { id } });
    if (!hp || hp.dicabutAt) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    this.izinKelolaHp(principal, hp.branchId);
    const hasil = await this.db.hpBank.updateMany({ where: { id, dicabutAt: null }, data: { dicabutAt: new Date() } });
    if (!hasil.count) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    void this.audit
      ?.record({
        action: 'bank_notification.device_revoked',
        resourceType: 'Branch',
        resourceId: hp.branchId,
        branchId: hp.branchId,
        actorUserId: principal.userId,
        details: { hpId: id, nama: hp.nama },
      })
      .catch(() => undefined);
    return { id, revoked: true };
  }

  // ------------------------------------------------------------------ terima dari HP

  /**
   * Dipanggil aplikasi Android HP bank. Yang tidak pernah disimpan: aplikasi selain bank terdaftar,
   * teks berisi OTP/PIN/kata sandi, teks tanpa nominal, dan uang keluar.
   */
  async terima(authorization: string | undefined, body: unknown): Promise<HasilTerima> {
    const token = (authorization ?? '').replace(/^Bearer\s+/i, '').trim();
    const paketBank = Object.keys(APLIKASI_BANK);
    if (token.length < 20 || token.length > 200 || !(await this.siap()))
      return { http: 401, body: { success: false, message: 'HP belum terhubung atau sudah dicabut.' } };
    const hp = await this.db.hpBank.findFirst({ where: { tokenHash: hash(token), dicabutAt: null } });
    if (!hp) return { http: 401, body: { success: false, message: 'HP belum terhubung atau sudah dicabut.' } };
    // Setiap kiriman yang lolos token dicatat jamnya, juga yang tidak disimpan, supaya terlihat HP masih aktif.
    await this.db.hpBank.update({ where: { id: hp.id }, data: { terakhirAktifAt: new Date() } }).catch(() => undefined);

    const data = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    if (data?.ping === true) return { http: 200, body: { success: true, data: { stored: false, packages: paketBank } } };
    const paket = typeof data?.packageName === 'string' ? data.packageName : '';
    const judul = typeof data?.title === 'string' ? data.title : null;
    const isi = typeof data?.text === 'string' ? data.text : null;
    const waktu = typeof data?.postedAt === 'number' && Number.isFinite(data.postedAt) ? data.postedAt : NaN;
    if (!paket || paket.length > 200 || (judul?.length ?? 0) > 500 || (isi?.length ?? 0) > 4000 || !(waktu > 0))
      return { http: 400, body: { success: false, message: 'Data notifikasi tidak lengkap.' } };

    const tolak = (alasan: string): HasilTerima => ({
      http: 200,
      body: { success: true, data: { stored: false, reason: alasan, packages: paketBank } },
    });
    if (!aplikasiBankDiizinkan(paket)) return tolak('bukan aplikasi bank');
    const baca = bacaNotifikasiBank(judul, isi);
    if (baca.rahasia) return tolak('berisi kode rahasia');
    if (baca.nominalRp === null) return tolak('tanpa nominal');
    if (baca.arah !== 'masuk') return tolak(baca.arah === 'keluar' ? 'uang keluar' : 'bukan uang masuk');

    const sejamLalu = new Date(Date.now() - 3_600_000);
    if ((await this.db.notifikasiBank.count({ where: { hpId: hp.id, createdAt: { gt: sejamLalu } } })) >= MAKS_PER_JAM)
      return { http: 429, body: { success: false, message: 'Terlalu banyak notifikasi dari HP ini dalam satu jam.' } };

    // Jam HP yang tidak masuk akal (lebih dari sehari ke depan) diganti jam server.
    const diterimaAt = waktu > Date.now() + 86_400_000 ? new Date() : new Date(waktu);
    const kunciGanda = hash(`${hp.branchId}|${paket}|${waktu}|${judul ?? ''}|${isi ?? ''}`);
    const id = randomUUID();
    try {
      await this.db.notifikasiBank.create({
        data: {
          id,
          hpId: hp.id,
          branchId: hp.branchId,
          paket,
          judul: judul?.slice(0, 300) ?? null,
          teks: isi?.slice(0, 2000) ?? null,
          diterimaAt,
          nominalRp: baca.nominalRp,
          pengirim: baca.pengirim,
          kunciGanda,
        },
      });
    } catch (error) {
      // Notifikasi yang sama terkirim ulang (antrean HP, atau notifikasi lama di layar saat pembaca tersambung).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return tolak('sudah diterima');
      throw error;
    }
    await this.hapusTeksLama();
    const status = await this.cocokkanOtomatis(id);
    return { http: 200, body: { success: true, data: { stored: true, status, packages: paketBank } } };
  }

  private async hapusTeksLama() {
    await this.db.notifikasiBank.updateMany({
      where: {
        createdAt: { lt: new Date(Date.now() - HARI_SIMPAN_TEKS * 86_400_000) },
        OR: [{ teks: { not: null } }, { judul: { not: null } }],
      },
      data: { teks: null, judul: null },
    });
  }

  // ------------------------------------------------------------------ pencocokan

  /** Pesanan transfer cabang ini di sekitar jam uang masuk yang belum dipasangkan ke notifikasi lain. */
  private async pesananSekitar(branchId: string, diterimaAt: Date, kecualiNotifikasi?: string) {
    const dari = new Date(diterimaAt.getTime() - JENDELA_SEBELUM_MS);
    const sampai = new Date(diterimaAt.getTime() + JENDELA_SESUDAH_MS);
    const rows = await this.db.pembelian.findMany({
      where: {
        branchId,
        paymentMethod: { in: ['BANK_TRANSFER', 'QRIS'] },
        totalAmountRp: { gt: 0 },
        createdAt: { gte: dari, lte: sampai },
        // Pesanan yang sudah lunas ikut, supaya uang masuk untuk pesanan yang sudah disetujui tidak jadi "perlu dicek".
        status: { in: [...STATUS_TERBUKA, PurchaseStatus.PAID] },
      },
      select: { id: true, totalAmountRp: true, createdAt: true },
      take: 500,
    });
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [terpakai, viaDoku] = await Promise.all([
      this.db.notifikasiBank.findMany({
        where: { purchaseId: { in: ids }, status: 'cocok', ...(kecualiNotifikasi ? { id: { not: kecualiNotifikasi } } : {}) },
        select: { purchaseId: true },
      }),
      // Dibayar lewat DOKU: uangnya masuk lewat DOKU, bukan transfer ke rekening cabang.
      bacaOpsional(
        'doku_transaksi',
        () => this.db.dokuTransaksi.findMany({ where: { purchaseId: { in: ids } }, select: { purchaseId: true } }),
        [] as Array<{ purchaseId: string }>,
      ),
    ]);
    const buang = new Set([...terpakai.map((t) => t.purchaseId), ...viaDoku.map((d) => d.purchaseId)]);
    return rows.filter((r) => !buang.has(r.id)).map((r) => ({ id: r.id, totalAmountRp: r.totalAmountRp, at: r.createdAt }));
  }

  /** Tepat satu pesanan cocok: dipasangkan. Nol atau lebih dari satu: perlu dicek. */
  private async cocokkanOtomatis(id: string): Promise<StatusNotifikasiBank | null> {
    const row = await this.db.notifikasiBank.findUnique({ where: { id } });
    if (!row || row.status !== 'perlu_dicek' || row.purchaseId) return (row?.status as StatusNotifikasiBank) ?? null;
    const kandidat = kandidatPesanan(row.nominalRp, row.diterimaAt, await this.pesananSekitar(row.branchId, row.diterimaAt, id));
    const pasti = kandidat.length === 1 ? kandidat[0] : null;
    const hasil = await this.db.notifikasiBank.updateMany({
      where: { id, status: 'perlu_dicek', purchaseId: null },
      data: pasti
        ? { status: 'cocok', purchaseId: pasti, kandidat, dicocokkanOleh: 'Otomatis', dicocokkanAt: new Date() }
        : { kandidat },
    });
    if (pasti && hasil.count) this.kabarkanUangMasuk(row.branchId, pasti);
    return pasti && hasil.count ? 'cocok' : 'perlu_dicek';
  }

  /** Kabar ke staf cabang tanpa nominal: pesanan mana yang uangnya sudah masuk. */
  private kabarkanUangMasuk(branchId: string, purchaseId: string) {
    void this.db.pembelian
      .findUnique({ where: { id: purchaseId }, select: { status: true } })
      .then((p) => {
        if (!p || !STATUS_TERBUKA.includes(p.status) || !this.notifikasi) return;
        return this.notifikasi.writeForUsersInBranch(this.db, {
          branchId,
          roles: ['ADMIN', 'MANAGER', 'OWNER'],
          eventKey: `bank.incoming.matched:${purchaseId}`,
          category: 'PAYMENT',
          tone: 'INFO',
          title: teks('Uang masuk terdeteksi'),
          message: teks('Uang masuk untuk pesanan #{pesanan} sudah tercatat di rekening cabang. Silakan konfirmasi.', {
            pesanan: purchaseId.slice(0, 8),
          }),
          href: '/workspace/uang-masuk',
        });
      })
      .catch(() => undefined);
  }

  /** Pesanan sering dibuat sesudah uang masuk: notifikasi 2 hari terakhir yang belum cocok dicoba lagi. */
  private async cocokkanUlang(branchIds: string[] | null) {
    const terbuka = await this.db.notifikasiBank.findMany({
      where: {
        status: 'perlu_dicek',
        purchaseId: null,
        diterimaAt: { gt: new Date(Date.now() - 2 * 86_400_000) },
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
      },
      select: { id: true },
      take: 100,
    });
    for (const row of terbuka) await this.cocokkanOtomatis(row.id);
  }

  // ------------------------------------------------------------------ daftar dan keputusan staf

  private cabangTerlihat(principal: SessionPrincipal, branchId?: string): string[] | null {
    if (branchId) {
      if (!ENTITY_ID_REGEX.test(branchId) || !this.bolehLihat(principal, branchId))
        throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
      return [branchId];
    }
    const semua =
      principal.capabilities.includes('branch:all') &&
      (principal.capabilities.includes('payment:review') || principal.capabilities.includes('purchase:review'));
    if (semua) return null;
    const ids = principal.branchIds.filter((id) => this.bolehLihat(principal, id));
    if (!ids.length) throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
    return ids;
  }

  /**
   * - `sudah_dibayar`: uang masuk sudah dipasangkan, pesanan belum dikonfirmasi.
   * - `perlu_dicek`: tidak ada atau lebih dari satu pesanan cocok.
   * - `semua`: 100 terakhir.
   */
  async daftar(
    principal: SessionPrincipal,
    query: { branchId?: string; status?: string },
  ): Promise<{ tersedia: boolean; items: NotifikasiBankBaris[]; jumlah: { sudahDibayar: number; perluDicek: number } }> {
    const cabang = this.cabangTerlihat(principal, query.branchId);
    const status = query.status ?? 'sudah_dibayar';
    if (!['sudah_dibayar', 'perlu_dicek', 'semua'].includes(status))
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY);
    if (!(await this.siap())) return { tersedia: false, items: [], jumlah: { sudahDibayar: 0, perluDicek: 0 } };
    await this.cocokkanUlang(cabang);

    const dalamCabang = cabang ? { branchId: { in: cabang } } : {};
    const cocokTerbuka = await this.db.notifikasiBank.findMany({
      where: { ...dalamCabang, status: 'cocok', purchaseId: { not: null } },
      select: { id: true, purchaseId: true },
      orderBy: { diterimaAt: 'desc' },
      take: 500,
    });
    const statusPesanan = new Map(
      (
        await this.db.pembelian.findMany({
          where: { id: { in: cocokTerbuka.map((c) => c.purchaseId!) } },
          select: { id: true, status: true },
        })
      ).map((p) => [p.id, p.status]),
    );
    const belumKonfirmasi = cocokTerbuka.filter((c) => STATUS_TERBUKA.includes(statusPesanan.get(c.purchaseId!) as PurchaseStatus));
    const perluDicek = await this.db.notifikasiBank.count({ where: { ...dalamCabang, status: 'perlu_dicek' } });

    const where: Prisma.NotifikasiBankWhereInput =
      status === 'sudah_dibayar'
        ? { id: { in: belumKonfirmasi.map((c) => c.id) } }
        : status === 'perlu_dicek'
          ? { ...dalamCabang, status: 'perlu_dicek' }
          : dalamCabang;
    const rows = await this.db.notifikasiBank.findMany({ where, orderBy: { diterimaAt: 'desc' }, take: 100 });
    return {
      tersedia: true,
      items: await this.susunBaris(rows),
      jumlah: { sudahDibayar: belumKonfirmasi.length, perluDicek },
    };
  }

  private async susunBaris(rows: Prisma.NotifikasiBankGetPayload<object>[]): Promise<NotifikasiBankBaris[]> {
    const kandidatIds = (row: (typeof rows)[number]) =>
      Array.isArray(row.kandidat) ? (row.kandidat as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
    const semuaPesanan = [...new Set(rows.flatMap((r) => [...(r.purchaseId ? [r.purchaseId] : []), ...kandidatIds(r)]))];
    const hpIds = [...new Set(rows.map((r) => r.hpId))];
    const [pesanan, hp] = await Promise.all([
      semuaPesanan.length
        ? this.db.pembelian.findMany({
            where: { id: { in: semuaPesanan } },
            select: {
              id: true,
              invoiceNumber: true,
              totalAmountRp: true,
              status: true,
              createdAt: true,
              user: { select: { displayName: true } },
              package: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      this.db.hpBank.findMany({ where: { id: { in: hpIds } }, select: { id: true, nama: true } }),
    ]);
    const peta = new Map<string, PesananRingkas>(
      pesanan.map((p) => [
        p.id,
        {
          id: p.id,
          invoiceNumber: p.invoiceNumber,
          customerName: p.user?.displayName ?? 'Member',
          packageName: p.package?.name ?? null,
          totalAmountRp: p.totalAmountRp,
          status: p.status,
          createdAt: p.createdAt.toISOString(),
        },
      ]),
    );
    const namaHp = new Map(hp.map((h) => [h.id, h.nama]));
    return rows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      aplikasi: namaAplikasiBank(r.paket),
      hpNama: namaHp.get(r.hpId) ?? null,
      diterimaAt: r.diterimaAt.toISOString(),
      nominalRp: r.nominalRp,
      pengirim: r.pengirim,
      teks: r.teks,
      status: r.status as StatusNotifikasiBank,
      dicocokkanOleh: r.dicocokkanOleh,
      dicocokkanAt: r.dicocokkanAt?.toISOString() ?? null,
      pesanan: r.purchaseId ? (peta.get(r.purchaseId) ?? null) : null,
      kandidat: kandidatIds(r)
        .map((id) => peta.get(id))
        .filter((p): p is PesananRingkas => Boolean(p)),
    }));
  }

  private async ambilUntukPutus(principal: SessionPrincipal, id: string) {
    if (!ENTITY_ID_REGEX.test(id)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    await this.wajibSiap();
    const row = await this.db.notifikasiBank.findUnique({ where: { id } });
    if (!row || !this.bolehLihat(principal, row.branchId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    this.izinPutus(principal, row.branchId);
    return row;
  }

  private catat(principal: SessionPrincipal, action: string, row: { id: string; branchId: string }, details: Record<string, unknown>) {
    void this.audit
      ?.record({
        action,
        resourceType: 'BankNotification',
        resourceId: row.id,
        branchId: row.branchId,
        actorUserId: principal.userId,
        details,
      })
      .catch(() => undefined);
  }

  /** Pasangkan manual dengan pesanan (nomor invoice atau id) cabang yang sama dan nominal yang sama. */
  async pasangkan(principal: SessionPrincipal, id: string, input: { purchase?: unknown }) {
    const row = await this.ambilUntukPutus(principal, id);
    const ref = typeof input.purchase === 'string' ? input.purchase.trim() : '';
    if (!ref || ref.length > 64) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'purchase', issue: 'REQUIRED' }]);
    const pesanan = await this.db.pembelian.findFirst({
      where: { OR: [{ id: ref }, { invoiceNumber: ref }], branchId: row.branchId },
      select: { id: true, totalAmountRp: true, status: true },
    });
    if (!pesanan) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'purchase', issue: 'NOT_FOUND' }]);
    if (pesanan.totalAmountRp !== row.nominalRp)
      throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'purchase', issue: 'AMOUNT_MISMATCH' }]);
    const dipakai = await this.db.notifikasiBank.findFirst({
      where: { purchaseId: pesanan.id, status: 'cocok', id: { not: id } },
      select: { id: true },
    });
    if (dipakai) throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'purchase', issue: 'ALREADY_MATCHED' }]);
    const pelaku = await this.namaPelaku(principal);
    const hasil = await this.db.notifikasiBank.updateMany({
      where: { id, status: { not: 'cocok' } },
      data: { status: 'cocok', purchaseId: pesanan.id, dicocokkanOleh: pelaku, dicocokkanAt: new Date() },
    });
    if (!hasil.count) throw new ApiProblem('CONFLICT', HttpStatus.CONFLICT);
    this.catat(principal, 'bank_notification.matched', row, { purchaseId: pesanan.id });
    if (STATUS_TERBUKA.includes(pesanan.status)) this.kabarkanUangMasuk(row.branchId, pesanan.id);
    return { id, status: 'cocok' as const, purchaseId: pesanan.id };
  }

  async tandaiBukanPenjualan(principal: SessionPrincipal, id: string) {
    const row = await this.ambilUntukPutus(principal, id);
    const pelaku = await this.namaPelaku(principal);
    const hasil = await this.db.notifikasiBank.updateMany({
      where: { id, status: 'perlu_dicek' },
      data: { status: 'bukan_penjualan', purchaseId: null, dicocokkanOleh: pelaku, dicocokkanAt: new Date() },
    });
    if (!hasil.count) throw new ApiProblem('CONFLICT', HttpStatus.CONFLICT);
    this.catat(principal, 'bank_notification.ignored', row, {});
    return { id, status: 'bukan_penjualan' as const };
  }

  /** Lepas pasangan atau tanda "bukan penjualan", kembali ke perlu dicek. Pesanan yang sudah dikonfirmasi tidak berubah. */
  async bukaLagi(principal: SessionPrincipal, id: string) {
    const row = await this.ambilUntukPutus(principal, id);
    const hasil = await this.db.notifikasiBank.updateMany({
      where: { id, status: { not: 'perlu_dicek' } },
      data: { status: 'perlu_dicek', purchaseId: null, dicocokkanOleh: null, dicocokkanAt: null },
    });
    if (!hasil.count) throw new ApiProblem('CONFLICT', HttpStatus.CONFLICT);
    this.catat(principal, 'bank_notification.reopened', row, { purchaseIdSebelumnya: row.purchaseId });
    return { id, status: 'perlu_dicek' as const };
  }

  /** Untuk halaman detail verifikasi: uang masuk yang sudah dipasangkan ke pesanan ini, bila ada. */
  async untukPesanan(principal: SessionPrincipal, purchaseId: string) {
    if (!ENTITY_ID_REGEX.test(purchaseId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const pesanan = await this.db.pembelian.findUnique({ where: { id: purchaseId }, select: { branchId: true } });
    if (!pesanan || !this.bolehLihat(principal, pesanan.branchId)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (!(await this.siap())) return { item: null };
    const row = await this.db.notifikasiBank.findFirst({ where: { purchaseId, status: 'cocok' }, orderBy: { diterimaAt: 'desc' } });
    if (!row) return { item: null };
    const hp = await this.db.hpBank.findUnique({ where: { id: row.hpId }, select: { nama: true } });
    return {
      item: {
        id: row.id,
        aplikasi: namaAplikasiBank(row.paket),
        hpNama: hp?.nama ?? null,
        diterimaAt: row.diterimaAt.toISOString(),
        nominalRp: row.nominalRp,
        dicocokkanOleh: row.dicocokkanOleh,
      },
    };
  }
}
