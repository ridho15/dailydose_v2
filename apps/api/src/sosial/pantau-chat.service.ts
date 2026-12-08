import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem } from '../identity/security';

/**
 * Pantau chat member (keputusan pemilik 6 Desember 2026): Super Owner bisa melihat semua pertemanan
 * dan isi chat antar member. Hanya Super Owner: izin `member-chat:monitor` DAN peran SUPER_OWNER,
 * supaya izin ini tidak ikut terbuka bila suatu saat diberikan ke peran lain lewat pengaturan izin.
 * Member diberi tahu lewat Syarat & Ketentuan. Membaca chat di sini tidak menandai pesan dibaca.
 */
export const CAP_PANTAU_CHAT = 'member-chat:monitor';
const PER_HALAMAN = 30;
const PESAN_PER_HALAMAN = 50;
/** Mode "Aktif": percakapan dengan pesan dalam 24 jam terakhir, beserta 5 pesan terbaru per pasangan. */
const JENDELA_AKTIF_MS = 24 * 3_600_000;
const PRATINJAU_AKTIF = 5;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABEL = ['pertemanan', 'pesan_member', 'blokir_member'] as const;

export interface MemberRingkas {
  id: string;
  nama: string;
}

export type StatusPertemanan = 'BERTEMAN' | 'MENUNGGU' | 'DITOLAK' | 'DIBATALKAN' | 'TIDAK_BERTEMAN';

export interface PercakapanRingkas {
  a: MemberRingkas;
  b: MemberRingkas;
  jumlahPesan: number;
  pesanTerakhir: { dariId: string; isi: string; dikirimPada: string } | null;
  /** Hanya di mode aktif: sampai 5 pesan terbaru, urut lama ke baru. */
  pesanTerbaru?: Array<{ id: string; dariId: string; isi: string; dikirimPada: string }>;
  pertemanan: StatusPertemanan;
  /** Nama member yang memblokir, bila ada. */
  diblokirOleh: string[];
}

export interface PertemananRingkas {
  id: string;
  pengajak: MemberRingkas;
  diajak: MemberRingkas;
  status: StatusPertemanan;
  diajakPada: string;
  dijawabPada: string | null;
}

const galatValidasi = (field: string) =>
  new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field, issue: 'INVALID' }]);

function bacaId(nilai: string | undefined, field: string): string | undefined {
  if (nilai === undefined || nilai === '') return undefined;
  if (!ID.test(nilai)) throw galatValidasi(field);
  return nilai.toLowerCase();
}

/** Kursor halaman: waktu ISO + id, dikodekan base64url supaya tidak diubah-ubah di URL. */
function kodeKursor(waktu: Date, id: string) {
  return Buffer.from(JSON.stringify([waktu.toISOString(), id])).toString('base64url');
}

function bacaKursor(nilai: string | undefined): { waktu: Date; id: string } | undefined {
  if (!nilai) return undefined;
  try {
    const [waktu, id] = JSON.parse(Buffer.from(nilai, 'base64url').toString('utf8')) as [string, string];
    const tanggal = new Date(waktu);
    if (typeof id === 'string' && id.length <= 80 && !Number.isNaN(tanggal.getTime())) return { waktu: tanggal, id };
  } catch {
    /* jatuh ke galat validasi di bawah */
  }
  throw galatValidasi('cursor');
}

function statusPertemanan(r: { status: string; dibatalkanPada: Date | null } | undefined): StatusPertemanan {
  if (!r) return 'TIDAK_BERTEMAN';
  if (r.status === 'ACCEPTED') return 'BERTEMAN';
  if (r.dibatalkanPada) return 'DIBATALKAN';
  return r.status === 'DECLINED' ? 'DITOLAK' : 'MENUNGGU';
}

const kunciPasangan = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

@Injectable()
export class PantauChatService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
  ) {}

  private wajibSuperOwner(principal: SessionPrincipal) {
    this.policy.requireCapability(principal.capabilities, CAP_PANTAU_CHAT);
    if (!principal.roles.some((r) => r.role === 'SUPER_OWNER')) throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  private async siap(): Promise<boolean> {
    const d = this.db as unknown as Record<string, { findMany?: unknown } | undefined>;
    if (!['pertemanan', 'pesanMember', 'blokirMember'].every((m) => typeof d[m]?.findMany === 'function')) return false;
    for (const t of TABEL) if (!(await tabelOpsionalAda(this.db, t))) return false;
    return true;
  }

  private async nama(ids: string[]): Promise<Map<string, string>> {
    const unik = [...new Set(ids)];
    if (!unik.length) return new Map();
    const users: Array<{ id: string; displayName: string }> = await this.db.user.findMany({
      where: { id: { in: unik } },
      select: { id: true, displayName: true },
    });
    return new Map(users.map((u) => [u.id, u.displayName]));
  }

  private ringkas(peta: Map<string, string>, id: string): MemberRingkas {
    return { id, nama: peta.get(id) ?? 'Akun dihapus' };
  }

  /** Semua pasangan member yang pernah saling berkirim pesan, terbaru dulu. */
  async daftarPercakapan(
    principal: SessionPrincipal,
    input: { memberId?: string; cursor?: string; aktif?: string },
    now = new Date(),
  ) {
    this.wajibSuperOwner(principal);
    const memberId = bacaId(input.memberId, 'memberId');
    const kursor = bacaKursor(input.cursor);
    const aktif = input.aktif === '1' || input.aktif === 'true';
    if (!(await this.siap())) return { siap: false, items: [] as PercakapanRingkas[], nextCursor: null };

    const syarat = [
      ...(memberId ? [Prisma.sql`(pengirimId = ${memberId} OR penerimaId = ${memberId})`] : []),
      ...(aktif ? [Prisma.sql`createdAt >= ${new Date(now.getTime() - JENDELA_AKTIF_MS)}`] : []),
    ];
    const saring = syarat.length ? Prisma.sql`WHERE ${Prisma.join(syarat, ' AND ')}` : Prisma.empty;
    const lanjut = kursor
      ? Prisma.sql`HAVING terakhir < ${kursor.waktu} OR (terakhir = ${kursor.waktu} AND CONCAT(a, '|', b) < ${kursor.id})`
      : Prisma.empty;
    const baris = await this.db.$queryRaw<Array<{ a: string; b: string; terakhir: Date; jumlah: bigint | number }>>`
      SELECT LEAST(pengirimId, penerimaId) AS a, GREATEST(pengirimId, penerimaId) AS b,
             MAX(createdAt) AS terakhir, COUNT(*) AS jumlah
      FROM pesan_member ${saring}
      GROUP BY a, b ${lanjut}
      ORDER BY terakhir DESC, a DESC, b DESC
      LIMIT ${PER_HALAMAN + 1}`;
    const halaman = baris.slice(0, PER_HALAMAN);
    const akhir = halaman[halaman.length - 1];
    const nextCursor = baris.length > PER_HALAMAN && akhir ? kodeKursor(akhir.terakhir, `${akhir.a}|${akhir.b}`) : null;
    if (!halaman.length) return { siap: true, items: [], nextCursor };

    const pasangan = halaman.map((r) => ({ a: r.a, b: r.b }));
    const keduaArah = pasangan.flatMap(({ a, b }) => [
      { pengirimId: a, penerimaId: b },
      { pengirimId: b, penerimaId: a },
    ]);
    const [terakhir, teman, blokir] = await Promise.all([
      Promise.all(
        pasangan.map(({ a, b }) =>
          this.db.pesanMember.findMany({
            where: { OR: [{ pengirimId: a, penerimaId: b }, { pengirimId: b, penerimaId: a }] },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: aktif ? PRATINJAU_AKTIF : 1,
            select: { id: true, pengirimId: true, isi: true, createdAt: true },
          }) as Promise<Array<{ id: string; pengirimId: string; isi: string; createdAt: Date }>>,
        ),
      ),
      this.db.pertemanan.findMany({
        where: { OR: pasangan.flatMap(({ a, b }) => [{ pengajakId: a, diajakId: b }, { pengajakId: b, diajakId: a }]) },
        select: { pengajakId: true, diajakId: true, status: true, dibatalkanPada: true },
      }) as Promise<Array<{ pengajakId: string; diajakId: string; status: string; dibatalkanPada: Date | null }>>,
      this.db.blokirMember.findMany({
        where: { OR: keduaArah.map((k) => ({ pemblokirId: k.pengirimId, diblokirId: k.penerimaId })) },
        select: { pemblokirId: true, diblokirId: true },
      }) as Promise<Array<{ pemblokirId: string; diblokirId: string }>>,
    ]);
    const peta = await this.nama(pasangan.flatMap(({ a, b }) => [a, b]));
    const temanPer = new Map(teman.map((t) => [kunciPasangan(t.pengajakId, t.diajakId), t]));
    return {
      siap: true,
      items: halaman.map((r, i): PercakapanRingkas => {
        const daftar = terakhir[i] ?? [];
        const p = daftar[0] ?? null;
        const kunci = kunciPasangan(r.a, r.b);
        return {
          a: this.ringkas(peta, r.a),
          b: this.ringkas(peta, r.b),
          jumlahPesan: Number(r.jumlah),
          pesanTerakhir: p ? { dariId: p.pengirimId, isi: p.isi, dikirimPada: p.createdAt.toISOString() } : null,
          ...(aktif
            ? {
                pesanTerbaru: [...daftar]
                  .reverse()
                  .map((x) => ({ id: x.id, dariId: x.pengirimId, isi: x.isi, dikirimPada: x.createdAt.toISOString() })),
              }
            : {}),
          pertemanan: statusPertemanan(temanPer.get(kunci)),
          diblokirOleh: blokir
            .filter((x) => kunciPasangan(x.pemblokirId, x.diblokirId) === kunci)
            .map((x) => this.ringkas(peta, x.pemblokirId).nama),
        };
      }),
      nextCursor,
    };
  }

  /** Semua ajakan berteman dan pertemanan (diterima, menunggu, ditolak, dibatalkan), terbaru dulu. */
  async daftarPertemanan(principal: SessionPrincipal, input: { memberId?: string; cursor?: string }) {
    this.wajibSuperOwner(principal);
    const memberId = bacaId(input.memberId, 'memberId');
    const kursor = bacaKursor(input.cursor);
    if (!(await this.siap())) return { siap: false, items: [] as PertemananRingkas[], nextCursor: null };
    const rows: Array<{ id: string; pengajakId: string; diajakId: string; status: string; diajakPada: Date; dijawabPada: Date | null; dibatalkanPada: Date | null }> =
      await this.db.pertemanan.findMany({
        where: {
          AND: [
            memberId ? { OR: [{ pengajakId: memberId }, { diajakId: memberId }] } : {},
            kursor ? { OR: [{ diajakPada: { lt: kursor.waktu } }, { diajakPada: kursor.waktu, id: { lt: kursor.id } }] } : {},
          ],
        },
        orderBy: [{ diajakPada: 'desc' }, { id: 'desc' }],
        take: PER_HALAMAN + 1,
        select: { id: true, pengajakId: true, diajakId: true, status: true, diajakPada: true, dijawabPada: true, dibatalkanPada: true },
      });
    const halaman = rows.slice(0, PER_HALAMAN);
    const akhir = halaman[halaman.length - 1];
    const peta = await this.nama(halaman.flatMap((r) => [r.pengajakId, r.diajakId]));
    return {
      siap: true,
      items: halaman.map(
        (r): PertemananRingkas => ({
          id: r.id,
          pengajak: this.ringkas(peta, r.pengajakId),
          diajak: this.ringkas(peta, r.diajakId),
          status: statusPertemanan(r),
          diajakPada: r.diajakPada.toISOString(),
          dijawabPada: r.dijawabPada?.toISOString() ?? null,
        }),
      ),
      nextCursor: rows.length > PER_HALAMAN && akhir ? kodeKursor(akhir.diajakPada, akhir.id) : null,
    };
  }

  /**
   * Isi chat dua member, 50 pesan per halaman (halaman pertama = terbaru, kursor = pesan lebih lama).
   * Pesan dikembalikan urut lama ke baru. Tidak mengubah status dibaca.
   */
  async isiPercakapan(principal: SessionPrincipal, aId: string, bId: string, input: { cursor?: string }) {
    this.wajibSuperOwner(principal);
    const a = bacaId(aId, 'a');
    const b = bacaId(bId, 'b');
    if (!a || !b || a === b) throw galatValidasi('b');
    const kursor = bacaKursor(input.cursor);
    if (!(await this.siap())) throw new ApiProblem('SOCIAL_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    const rows: Array<{ id: string; pengirimId: string; isi: string; dibacaPada: Date | null; createdAt: Date }> =
      await this.db.pesanMember.findMany({
        where: {
          AND: [
            { OR: [{ pengirimId: a, penerimaId: b }, { pengirimId: b, penerimaId: a }] },
            kursor ? { OR: [{ createdAt: { lt: kursor.waktu } }, { createdAt: kursor.waktu, id: { lt: kursor.id } }] } : {},
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PESAN_PER_HALAMAN + 1,
        select: { id: true, pengirimId: true, isi: true, dibacaPada: true, createdAt: true },
      });
    const halaman = rows.slice(0, PESAN_PER_HALAMAN);
    const tertua = halaman[halaman.length - 1];
    const peta = await this.nama([a, b]);
    return {
      a: this.ringkas(peta, a),
      b: this.ringkas(peta, b),
      pesan: halaman.reverse().map((p) => ({
        id: p.id,
        dariId: p.pengirimId,
        isi: p.isi,
        dikirimPada: p.createdAt.toISOString(),
        dibacaPada: p.dibacaPada?.toISOString() ?? null,
      })),
      nextCursor: rows.length > PESAN_PER_HALAMAN && tertua ? kodeKursor(tertua.createdAt, tertua.id) : null,
    };
  }
}
