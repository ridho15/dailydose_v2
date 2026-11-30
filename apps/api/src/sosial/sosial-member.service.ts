import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem } from '../identity/security';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { teks, type TeksAtauString } from '../bahasa/bahasa';

/**
 * Teman dan chat antar member (keputusan pemilik 30 November 2026, mengikuti fitur Limitless Fitness).
 *
 * - "Tampilkan saya ke member lain" opt-in (bawaan mati) dan timbal balik.
 * - Ajakan hanya ke member yang sekelas dengan kita (keduanya check-in di kelas yang sama) dalam
 *   7 hari terakhir. Yang terlihat hanya nama, inisial, dan tahun bergabung.
 * - Penolakan tidak diberitahukan; ajakan ulang diabaikan diam-diam 30 hari.
 * - Pesan hanya antar teman; blokir menyembunyikan dua arah; laporan menyimpan 20 pesan terakhir,
 *   otomatis memblokir, dan memberi tahu Manager, Owner cabang, dan Super Owner.
 *
 * Akses ke data orang lain yang tidak berhak dijawab 404 (bukan 403) agar keberadaannya tidak bocor.
 */

export const CAP_LAPORAN_MEMBER = 'member-report:manage';
export const JENDELA_SEKELAS_HARI = 7;
export const MAKS_AJAKAN_HARIAN = 30;
export const JEDA_TOLAK_HARI = 30;
export const MAKS_ISI_PESAN = 1000;
export const PESAN_PER_MENIT = 60;
export const LAPORAN_PER_MENIT = 10;
const MAKS_DAFTAR = 100;
const HARI = 86_400_000;
const TABEL = ['sosial_member', 'pertemanan', 'pesan_member', 'blokir_member', 'laporan_member'] as const;

export interface MemberPublik {
  id: string;
  nama: string;
  inisial: string;
  tahunBergabung: number;
}

export interface MemberSekelas extends MemberPublik {
  hubungan: 'BELUM' | 'MENUNGGU' | 'AJAKAN_MASUK' | 'TEMAN';
  /** Id ajakan masuk (untuk tombol Terima) bila hubungan AJAKAN_MASUK. */
  ajakanId: string | null;
  kelasTerakhir: { nama: string; mulai: string };
}

export interface RingkasanSosial {
  /** False bila tabel fitur teman belum dibuat di server. */
  siap: boolean;
  tampil: boolean;
  /** Kelas yang sudah dihadiri dalam 7 hari terakhir (0 = belum ada yang bisa diajak). */
  kelasTerhadiri: number;
  sekelas: MemberSekelas[];
  ajakanMasuk: Array<{ id: string; dari: MemberPublik; dikirimPada: string }>;
  ajakanTerkirim: Array<{ id: string; ke: MemberPublik; dikirimPada: string }>;
  teman: Array<
    MemberPublik & {
      pesanTerakhir: { isi: string; dariSaya: boolean; dikirimPada: string } | null;
      belumDibaca: number;
    }
  >;
  diblokir: MemberPublik[];
  belumDibaca: number;
}

type Baris = { id: string; pengajakId: string; diajakId: string; status: string; dijawabPada: Date | null; dibatalkanPada: Date | null; diajakPada: Date; branchId: string | null; classSlotId: string | null };

const salah = (code: string, status: HttpStatus, field?: string, issue?: string) =>
  new ApiProblem(code, status, status === HttpStatus.TOO_MANY_REQUESTS, field ? [{ field, issue: issue ?? code }] : []);
const tidakAda = () => new ApiProblem('MEMBER_NOT_FOUND', HttpStatus.NOT_FOUND);
const ID = /^[0-9a-f-]{36}$/i;

export function inisial(nama: string): string {
  const kata = nama.trim().split(/\s+/).filter(Boolean);
  return ((kata[0]?.[0] ?? '?') + (kata.length > 1 ? kata[kata.length - 1]![0] : '')).toUpperCase();
}

const publik = (u: { id: string; displayName: string; createdAt: Date }): MemberPublik => ({
  id: u.id,
  nama: u.displayName,
  inisial: inisial(u.displayName),
  tahunBergabung: u.createdAt.getUTCFullYear(),
});

/** Awal hari ini menurut WIB (UTC+7, tanpa DST). */
function awalHariWib(now: Date): Date {
  const wib = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()) - 7 * 3_600_000);
}

@Injectable()
export class SosialMemberService {
  private readonly logger = new Logger('SosialMember');

  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    @Optional() private readonly notif?: NotificationWriterService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private async siap(): Promise<boolean> {
    const d = this.db as unknown as Record<string, { findMany?: unknown } | undefined>;
    if (!['sosialMember', 'pertemanan', 'pesanMember', 'blokirMember', 'laporanMember'].every((m) => typeof d[m]?.findMany === 'function'))
      return false;
    for (const t of TABEL) if (!(await tabelOpsionalAda(this.db, t))) return false;
    return true;
  }

  private async wajibSiap() {
    if (!(await this.siap())) throw new ApiProblem('SOCIAL_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
  }

  private member(principal: SessionPrincipal) {
    this.policy.requireCapability(principal.capabilities, 'customer:self');
    return principal.userId;
  }

  private async tampil(userId: string): Promise<boolean> {
    const row = await this.db.sosialMember.findUnique({ where: { userId } });
    return Boolean(row?.tampil);
  }

  /** Semua pasangan blokir yang melibatkan saya: id lawan → arah. */
  private async blokir(me: string) {
    const rows: Array<{ pemblokirId: string; diblokirId: string }> = await this.db.blokirMember.findMany({
      where: { OR: [{ pemblokirId: me }, { diblokirId: me }] },
      select: { pemblokirId: true, diblokirId: true },
    });
    const saya = new Set(rows.filter((r) => r.pemblokirId === me).map((r) => r.diblokirId));
    const semua = new Set(rows.map((r) => (r.pemblokirId === me ? r.diblokirId : r.pemblokirId)));
    return { saya, semua };
  }

  /** Member aktif berperan pelanggan (staf tidak pernah ikut fitur ini). */
  private async pelanggan(ids: string[]) {
    if (!ids.length) return new Map<string, { id: string; displayName: string; createdAt: Date }>();
    const rows: Array<{ id: string; displayName: string; createdAt: Date }> = await this.db.user.findMany({
      where: { id: { in: ids }, role: 'CUSTOMER', status: 'ACTIVE', stoppedAt: null },
      select: { id: true, displayName: true, createdAt: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /**
   * Member lain yang check-in di kelas yang sama dengan saya, kelas dimulai dalam 7 hari terakhir.
   * id lawan → kelas bersama terakhir.
   */
  private async teman_sekelas(me: string, now: Date) {
    const mulai = new Date(now.getTime() - JENDELA_SEKELAS_HARI * HARI);
    const saya: Array<{ booking: { classSlotId: string } }> = await this.db.kehadiranPelanggan.findMany({
      where: { booking: { userId: me, classSlot: { startAt: { gte: mulai, lte: now } } } },
      select: { booking: { select: { classSlotId: true } } },
    });
    const slotIds = [...new Set(saya.map((k) => k.booking.classSlotId))];
    const hasil = new Map<string, { classSlotId: string; branchId: string; nama: string; mulai: Date }>();
    if (!slotIds.length) return { kelas: 0, hasil };
    const lain: Array<{ booking: { userId: string; classSlotId: string; classSlot: { branchId: string; startAt: Date; classType: { name: string } | null } } }> =
      await this.db.kehadiranPelanggan.findMany({
        where: { booking: { classSlotId: { in: slotIds }, userId: { not: me } } },
        select: {
          booking: {
            select: {
              userId: true,
              classSlotId: true,
              classSlot: { select: { branchId: true, startAt: true, classType: { select: { name: true } } } },
            },
          },
        },
      });
    for (const k of lain) {
      const b = k.booking;
      const ada = hasil.get(b.userId);
      if (!ada || ada.mulai < b.classSlot.startAt)
        hasil.set(b.userId, { classSlotId: b.classSlotId, branchId: b.classSlot.branchId, nama: b.classSlot.classType?.name ?? 'Kelas', mulai: b.classSlot.startAt });
    }
    return { kelas: slotIds.length, hasil };
  }

  private async hubungan(a: string, b: string): Promise<Baris[]> {
    // Dua arah dikelompokkan dalam satu OR; filter status (bila ada) berlaku ke keduanya.
    return this.db.pertemanan.findMany({
      where: { OR: [{ pengajakId: a, diajakId: b }, { pengajakId: b, diajakId: a }] },
    });
  }

  private async berteman(a: string, b: string): Promise<boolean> {
    return (await this.hubungan(a, b)).some((r) => r.status === 'ACCEPTED');
  }

  async ringkasan(principal: SessionPrincipal, now = new Date()): Promise<RingkasanSosial> {
    const me = this.member(principal);
    const kosong: RingkasanSosial = { siap: false, tampil: false, kelasTerhadiri: 0, sekelas: [], ajakanMasuk: [], ajakanTerkirim: [], teman: [], diblokir: [], belumDibaca: 0 };
    if (!(await this.siap())) return kosong;

    const [tampil, blok, relasi] = await Promise.all([
      this.tampil(me),
      this.blokir(me),
      this.db.pertemanan.findMany({ where: { OR: [{ pengajakId: me }, { diajakId: me }] } }) as Promise<Baris[]>,
    ]);
    const tanpaBlokir = relasi.filter((r) => !blok.semua.has(r.pengajakId === me ? r.diajakId : r.pengajakId));
    const temanIds = tanpaBlokir.filter((r) => r.status === 'ACCEPTED').map((r) => (r.pengajakId === me ? r.diajakId : r.pengajakId));
    const masuk = tanpaBlokir.filter((r) => r.diajakId === me && r.status === 'PENDING');
    // Ajakan yang diam-diam ditolak tetap tampil "Menunggu" bagi pengajak.
    const terkirim = tanpaBlokir.filter((r) => r.pengajakId === me && r.status !== 'ACCEPTED' && !r.dibatalkanPada);

    const sekelas = tampil ? await this.teman_sekelas(me, now) : { kelas: 0, hasil: new Map() };
    let sekelasIds = [...sekelas.hasil.keys()].filter((id) => !blok.semua.has(id));
    if (sekelasIds.length) {
      const terlihat: Array<{ userId: string }> = await this.db.sosialMember.findMany({
        where: { userId: { in: sekelasIds }, tampil: true },
        select: { userId: true },
      });
      const set = new Set(terlihat.map((t) => t.userId));
      sekelasIds = sekelasIds.filter((id) => set.has(id));
    }

    const orang = await this.pelanggan([
      ...new Set([...temanIds, ...masuk.map((r) => r.pengajakId), ...terkirim.map((r) => r.diajakId), ...blok.saya, ...sekelasIds]),
    ]);

    const [belum, terakhir] = await Promise.all([
      temanIds.length
        ? (this.db.pesanMember.findMany({
            where: { penerimaId: me, dibacaPada: null, pengirimId: { in: temanIds } },
            select: { pengirimId: true },
          }) as Promise<Array<{ pengirimId: string }>>)
        : Promise.resolve([] as Array<{ pengirimId: string }>),
      Promise.all(
        temanIds.map((id) =>
          this.db.pesanMember.findFirst({
            where: { OR: [{ pengirimId: me, penerimaId: id }, { pengirimId: id, penerimaId: me }] },
            orderBy: { createdAt: 'desc' },
          }) as Promise<{ pengirimId: string; isi: string; createdAt: Date } | null>,
        ),
      ),
    ]);
    const belumPer = new Map<string, number>();
    for (const b of belum) belumPer.set(b.pengirimId, (belumPer.get(b.pengirimId) ?? 0) + 1);

    const teman = temanIds
      .map((id, i) => {
        const u = orang.get(id);
        if (!u) return null;
        const p = terakhir[i];
        return {
          ...publik(u),
          pesanTerakhir: p ? { isi: p.isi.slice(0, 120), dariSaya: p.pengirimId === me, dikirimPada: p.createdAt.toISOString() } : null,
          belumDibaca: belumPer.get(id) ?? 0,
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => (b.pesanTerakhir?.dikirimPada ?? '').localeCompare(a.pesanTerakhir?.dikirimPada ?? '') || a.nama.localeCompare(b.nama, 'id'));

    const statusDengan = (id: string): Pick<MemberSekelas, 'hubungan' | 'ajakanId'> => {
      if (temanIds.includes(id)) return { hubungan: 'TEMAN', ajakanId: null };
      const m = masuk.find((r) => r.pengajakId === id);
      if (m) return { hubungan: 'AJAKAN_MASUK', ajakanId: m.id };
      if (terkirim.some((r) => r.diajakId === id)) return { hubungan: 'MENUNGGU', ajakanId: null };
      return { hubungan: 'BELUM', ajakanId: null };
    };

    return {
      siap: true,
      tampil,
      kelasTerhadiri: sekelas.kelas,
      sekelas: sekelasIds
        .map((id) => {
          const u = orang.get(id);
          const k = sekelas.hasil.get(id)!;
          return u ? { ...publik(u), ...statusDengan(id), kelasTerakhir: { nama: k.nama, mulai: k.mulai.toISOString() } } : null;
        })
        .filter((x): x is MemberSekelas => x !== null)
        .sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
        .slice(0, MAKS_DAFTAR),
      ajakanMasuk: masuk
        .filter((r) => orang.has(r.pengajakId))
        .map((r) => ({ id: r.id, dari: publik(orang.get(r.pengajakId)!), dikirimPada: r.diajakPada.toISOString() })),
      ajakanTerkirim: terkirim
        .filter((r) => orang.has(r.diajakId))
        .map((r) => ({ id: r.id, ke: publik(orang.get(r.diajakId)!), dikirimPada: r.diajakPada.toISOString() })),
      teman,
      diblokir: [...blok.saya].filter((id) => orang.has(id)).map((id) => publik(orang.get(id)!)),
      belumDibaca: teman.reduce((s, t) => s + t.belumDibaca, 0),
    };
  }

  /** Jumlah untuk badge menu: ajakan masuk + pesan belum dibaca. Ringan, tanpa daftar sekelas. */
  async jumlahBaru(principal: SessionPrincipal): Promise<{ ajakan: number; pesan: number }> {
    const me = this.member(principal);
    if (!(await this.siap())) return { ajakan: 0, pesan: 0 };
    const blok = await this.blokir(me);
    const tolak = [...blok.semua];
    const [ajakan, pesan] = await Promise.all([
      this.db.pertemanan.count({ where: { diajakId: me, status: 'PENDING', pengajakId: { notIn: tolak } } }),
      this.db.pesanMember.count({ where: { penerimaId: me, dibacaPada: null, pengirimId: { notIn: tolak } } }),
    ]);
    return { ajakan, pesan };
  }

  async aturTampil(principal: SessionPrincipal, input: { tampil?: unknown }) {
    const me = this.member(principal);
    await this.wajibSiap();
    if (typeof input.tampil !== 'boolean') throw salah('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, 'tampil', 'BOOLEAN');
    await this.db.sosialMember.upsert({ where: { userId: me }, create: { userId: me, tampil: input.tampil }, update: { tampil: input.tampil } });
    return { tampil: input.tampil };
  }

  async ajak(principal: SessionPrincipal, targetId: string, now = new Date()): Promise<{ id: string; status: 'PENDING' | 'ACCEPTED' }> {
    const me = this.member(principal);
    await this.wajibSiap();
    if (!ID.test(targetId)) throw tidakAda();
    if (targetId === me) throw salah('FRIEND_SELF', HttpStatus.UNPROCESSABLE_ENTITY);
    if (!(await this.tampil(me))) throw salah('SOCIAL_HIDDEN', HttpStatus.UNPROCESSABLE_ENTITY);
    const blok = await this.blokir(me);
    if (blok.semua.has(targetId)) throw tidakAda();
    const lawan = (await this.pelanggan([targetId])).get(targetId);
    if (!lawan || !(await this.tampil(targetId))) throw tidakAda();
    const kelas = (await this.teman_sekelas(me, now)).hasil.get(targetId);
    if (!kelas) throw salah('FRIEND_NOT_CLASSMATE', HttpStatus.UNPROCESSABLE_ENTITY);

    const relasi = await this.hubungan(me, targetId);
    if (relasi.some((r) => r.status === 'ACCEPTED')) throw salah('ALREADY_FRIENDS', HttpStatus.CONFLICT);
    const masuk = relasi.find((r) => r.pengajakId === targetId && r.status === 'PENDING');
    if (masuk) return this.terimaBaris(masuk, now);

    const milikSaya = relasi.find((r) => r.pengajakId === me);
    if (milikSaya?.status === 'PENDING') return { id: milikSaya.id, status: 'PENDING' };
    if (milikSaya?.status === 'DECLINED' && milikSaya.dijawabPada && now.getTime() - milikSaya.dijawabPada.getTime() < JEDA_TOLAK_HARI * HARI) {
      // Diam-diam diabaikan: pengajak tetap melihat "Menunggu", penerima tidak diberi tahu.
      if (milikSaya.dibatalkanPada) await this.db.pertemanan.update({ where: { id: milikSaya.id }, data: { dibatalkanPada: null } });
      return { id: milikSaya.id, status: 'PENDING' };
    }

    const hariIni = await this.db.pertemanan.count({ where: { pengajakId: me, diajakPada: { gte: awalHariWib(now) } } });
    if (hariIni >= MAKS_AJAKAN_HARIAN) throw salah('FRIEND_LIMIT', HttpStatus.UNPROCESSABLE_ENTITY);

    // Ajakan lama dari lawan yang pernah saya tolak tidak menghalangi ajakan saya.
    const lama = relasi.find((r) => r.pengajakId === targetId && r.status === 'DECLINED');
    const data = { status: 'PENDING', branchId: kelas.branchId, classSlotId: kelas.classSlotId, diajakPada: now, dijawabPada: null, dibatalkanPada: null };
    let id: string;
    try {
      if (milikSaya) {
        await this.db.pertemanan.update({ where: { id: milikSaya.id }, data });
        id = milikSaya.id;
      } else {
        id = randomUUID();
        await this.db.pertemanan.create({ data: { id, pengajakId: me, diajakId: targetId, ...data } });
      }
      if (lama) await this.db.pertemanan.delete({ where: { id: lama.id } });
    } catch (error) {
      // Dua klik bersamaan: unique (pengajak, diajak) menolak yang kedua; hasilnya tetap satu ajakan.
      if ((error as { code?: string }).code === 'P2002') {
        const ada = (await this.hubungan(me, targetId)).find((r) => r.pengajakId === me);
        if (ada) return { id: ada.id, status: 'PENDING' };
      }
      throw error;
    }
    const saya = (await this.pelanggan([me])).get(me);
    await this.kabari(
      targetId,
      `teman.ajakan:${id}:${now.getTime()}`,
      teks('Ajakan berteman'),
      teks('{nama} mengajak Anda berteman setelah kelas {kelas}.', { nama: saya?.displayName ?? teks('Member'), kelas: kelas.nama }),
      '/account/teman?tab=ajakan',
      'INFO',
    );
    return { id, status: 'PENDING' };
  }

  private async terimaBaris(r: Baris, now: Date): Promise<{ id: string; status: 'ACCEPTED' }> {
    await this.db.pertemanan.update({ where: { id: r.id }, data: { status: 'ACCEPTED', dijawabPada: now, dibatalkanPada: null } });
    const penerima = (await this.pelanggan([r.diajakId])).get(r.diajakId);
    await this.kabari(
      r.pengajakId,
      `teman.diterima:${r.id}`,
      teks('Ajakan diterima'),
      teks('{nama} menerima ajakan berteman Anda. Sekarang Anda bisa saling kirim pesan.', {
        nama: penerima?.displayName ?? teks('Member'),
      }),
      `/account/teman/${r.diajakId}`,
      'SUCCESS',
    );
    return { id: r.id, status: 'ACCEPTED' };
  }

  private async ajakanMasuk(me: string, id: string): Promise<Baris> {
    if (!ID.test(id)) throw tidakAda();
    const r: Baris | null = await this.db.pertemanan.findFirst({ where: { id, diajakId: me, status: 'PENDING' } });
    if (!r || (await this.blokir(me)).semua.has(r.pengajakId)) throw tidakAda();
    return r;
  }

  async terima(principal: SessionPrincipal, id: string, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    return this.terimaBaris(await this.ajakanMasuk(me, id), now);
  }

  /** "Hapus" ajakan masuk: pengajak tidak diberi tahu. */
  async tolak(principal: SessionPrincipal, id: string, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    const r = await this.ajakanMasuk(me, id);
    await this.db.pertemanan.update({ where: { id: r.id }, data: { status: 'DECLINED', dijawabPada: now } });
    return { ok: true };
  }

  async batal(principal: SessionPrincipal, id: string, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    if (!ID.test(id)) throw tidakAda();
    const r: Baris | null = await this.db.pertemanan.findFirst({ where: { id, pengajakId: me, status: { in: ['PENDING', 'DECLINED'] } } });
    if (!r) throw tidakAda();
    // Yang diam-diam ditolak hanya disembunyikan, supaya jeda 30 hari tidak bisa dilewati dengan membatalkan.
    if (r.status === 'DECLINED') await this.db.pertemanan.update({ where: { id }, data: { dibatalkanPada: now } });
    else await this.db.pertemanan.delete({ where: { id } });
    return { ok: true };
  }

  async hapusTeman(principal: SessionPrincipal, temanId: string) {
    const me = this.member(principal);
    await this.wajibSiap();
    if (!ID.test(temanId)) throw tidakAda();
    const r = (await this.hubungan(me, temanId)).find((x) => x.status === 'ACCEPTED');
    if (!r) throw tidakAda();
    await this.db.pertemanan.delete({ where: { id: r.id } });
    return { ok: true };
  }

  /** Orang yang pernah berhubungan dengan saya (sekelas, ajakan, teman, pesan): boleh diblokir/dilaporkan. */
  private async pernahBerhubungan(me: string, lawanId: string, now: Date): Promise<boolean> {
    if ((await this.hubungan(me, lawanId)).length) return true;
    const pesan = await this.db.pesanMember.count({ where: { OR: [{ pengirimId: me, penerimaId: lawanId }, { pengirimId: lawanId, penerimaId: me }] } });
    if (pesan) return true;
    return (await this.teman_sekelas(me, now)).hasil.has(lawanId);
  }

  async blokirMember(principal: SessionPrincipal, targetId: string, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    if (!ID.test(targetId) || targetId === me) throw tidakAda();
    const sudah = (await this.blokir(me)).saya.has(targetId);
    if (!sudah) {
      if (!(await this.pelanggan([targetId])).has(targetId) || !(await this.pernahBerhubungan(me, targetId, now))) throw tidakAda();
      await this.pasangBlokir(me, targetId);
    }
    return { ok: true };
  }

  private async pasangBlokir(me: string, targetId: string) {
    try {
      await this.db.blokirMember.create({ data: { id: randomUUID(), pemblokirId: me, diblokirId: targetId } });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
    }
    await this.db.pertemanan.deleteMany({
      where: { OR: [{ pengajakId: me, diajakId: targetId }, { pengajakId: targetId, diajakId: me }] },
    });
  }

  async bukaBlokir(principal: SessionPrincipal, targetId: string) {
    const me = this.member(principal);
    await this.wajibSiap();
    if (!ID.test(targetId)) throw tidakAda();
    const hapus = await this.db.blokirMember.deleteMany({ where: { pemblokirId: me, diblokirId: targetId } });
    if (!hapus.count) throw tidakAda();
    return { ok: true };
  }

  private async lawanBicara(me: string, lawanId: string) {
    if (!ID.test(lawanId) || lawanId === me) throw tidakAda();
    if ((await this.blokir(me)).semua.has(lawanId)) throw tidakAda();
    const u = (await this.pelanggan([lawanId])).get(lawanId);
    if (!u) throw tidakAda();
    return u;
  }

  /** 100 pesan terakhir (lama ke baru); pesan dari lawan ditandai dibaca. */
  async percakapan(principal: SessionPrincipal, lawanId: string, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    const lawan = await this.lawanBicara(me, lawanId);
    const teman = await this.berteman(me, lawanId);
    const antara = { OR: [{ pengirimId: me, penerimaId: lawanId }, { pengirimId: lawanId, penerimaId: me }] };
    const pesan: Array<{ id: string; pengirimId: string; isi: string; dibacaPada: Date | null; createdAt: Date }> =
      await this.db.pesanMember.findMany({ where: antara, orderBy: { createdAt: 'desc' }, take: 100 });
    // Riwayat tetap bisa dibaca setelah berhenti berteman; orang asing tanpa riwayat: 404.
    if (!teman && !pesan.length) throw tidakAda();
    await this.db.pesanMember.updateMany({ where: { pengirimId: lawanId, penerimaId: me, dibacaPada: null }, data: { dibacaPada: now } });
    return {
      lawan: publik(lawan),
      bisaKirim: teman,
      pesan: pesan.reverse().map((p) => ({
        id: p.id,
        dariSaya: p.pengirimId === me,
        isi: p.isi,
        dikirimPada: p.createdAt.toISOString(),
        dibacaPada: p.pengirimId === me ? (p.dibacaPada?.toISOString() ?? null) : (p.dibacaPada ?? now).toISOString(),
      })),
    };
  }

  async kirimPesan(principal: SessionPrincipal, lawanId: string, input: { isi?: unknown }, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    const isi = typeof input.isi === 'string' ? input.isi.trim() : '';
    if (!isi) throw salah('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, 'isi', 'REQUIRED');
    if (isi.length > MAKS_ISI_PESAN) throw salah('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, 'isi', 'TOO_LONG');
    await this.lawanBicara(me, lawanId);
    if (!(await this.berteman(me, lawanId))) throw salah('MESSAGE_NOT_FRIENDS', HttpStatus.UNPROCESSABLE_ENTITY);
    const semenit = await this.db.pesanMember.count({ where: { pengirimId: me, createdAt: { gte: new Date(now.getTime() - 60_000) } } });
    if (semenit >= PESAN_PER_MENIT) throw salah('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS);
    const id = randomUUID();
    await this.db.pesanMember.create({ data: { id, pengirimId: me, penerimaId: lawanId, isi, createdAt: now } });
    return { id, dariSaya: true, isi, dikirimPada: now.toISOString(), dibacaPada: null };
  }

  async laporkan(principal: SessionPrincipal, targetId: string, input: { alasan?: unknown }, now = new Date()) {
    const me = this.member(principal);
    await this.wajibSiap();
    const alasan = typeof input.alasan === 'string' ? input.alasan.trim().replace(/\s+/g, ' ') : '';
    if (alasan.length < 5 || alasan.length > 500) throw salah('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, 'alasan', 'LENGTH_5_500');
    if (!ID.test(targetId) || targetId === me) throw tidakAda();
    const orang = await this.pelanggan([me, targetId]);
    if (!orang.has(targetId) || !(await this.pernahBerhubungan(me, targetId, now))) throw tidakAda();
    const semenit = await this.db.laporanMember.count({ where: { pelaporId: me, createdAt: { gte: new Date(now.getTime() - 60_000) } } });
    if (semenit >= LAPORAN_PER_MENIT) throw salah('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS);

    const pesan: Array<{ pengirimId: string; isi: string; createdAt: Date }> = await this.db.pesanMember.findMany({
      where: { OR: [{ pengirimId: me, penerimaId: targetId }, { pengirimId: targetId, penerimaId: me }] },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const relasi = await this.hubungan(me, targetId);
    const branchId =
      relasi.find((r) => r.branchId)?.branchId ?? (await this.teman_sekelas(me, now)).hasil.get(targetId)?.branchId ?? null;
    const id = randomUUID();
    await this.db.laporanMember.create({
      data: {
        id,
        pelaporId: me,
        dilaporId: targetId,
        branchId,
        alasan,
        pesanTerakhir: pesan.reverse().map((p) => ({ dari: p.pengirimId === me ? 'PELAPOR' : 'DILAPOR', isi: p.isi, waktu: p.createdAt.toISOString() })),
        createdAt: now,
      },
    });
    await this.pasangBlokir(me, targetId);
    await this.audit?.catat(null, {
      actorId: me,
      action: 'member.reported',
      objectType: 'LaporanMember',
      objectId: id,
      ...(branchId ? { branchId } : {}),
      targetUserId: targetId,
      afterMasked: { jumlahPesanBukti: pesan.length },
    });
    await this.kabariManajemen(
      id,
      branchId,
      teks('{pelapor} melaporkan {dilapor}: {alasan}', {
        pelapor: orang.get(me)?.displayName ?? teks('Member'),
        dilapor: orang.get(targetId)?.displayName ?? teks('member'),
        alasan: alasan.slice(0, 140),
      }),
    );
    return { id, diblokir: true };
  }

  private async kabari(userId: string, eventKey: string, title: TeksAtauString, message: TeksAtauString, href: string, tone: string) {
    await this.notif
      ?.writeForUser(this.db, { userId, eventKey, category: 'SYSTEM', tone, title, message, href, expiresInDays: 30 })
      .catch((e) => this.logger.warn(`Notifikasi ${eventKey} gagal: ${(e as Error).message}`));
  }

  /** Manager cabang, Owner cabang, dan Super Owner. */
  private async kabariManajemen(laporanId: string, branchId: string | null, isi: TeksAtauString) {
    const owner: Array<{ ownerId: string }> = branchId
      ? await this.db.ownerCabang.findMany({ where: { branchId }, select: { ownerId: true } }).catch(() => [])
      : [];
    const penerima: Array<{ id: string }> = await this.db.user.findMany({
      where: {
        status: 'ACTIVE',
        stoppedAt: null,
        OR: [
          { role: 'SUPER_OWNER' },
          ...(branchId
            ? [
                { role: { in: ['MANAGER', 'OWNER'] as never[] }, preferredBranchId: branchId },
                { role: 'OWNER' as never, id: { in: owner.map((o) => o.ownerId) } },
              ]
            : []),
        ],
      },
      select: { id: true },
    });
    for (const p of penerima)
      await this.notif
        ?.writeForUser(this.db, {
          userId: p.id,
          eventKey: `laporan-member:${laporanId}`,
          category: 'SYSTEM',
          tone: 'WARNING',
          title: teks('Laporan member baru'),
          message: isi,
          href: '/workspace/laporan-member',
          ...(branchId ? { branchId } : {}),
        })
        .catch((e) => this.logger.warn(`Notifikasi laporan ${laporanId} gagal: ${(e as Error).message}`));
  }

  // ---------- Staf ----------

  private cakupan(principal: SessionPrincipal) {
    this.policy.requireCapability(principal.capabilities, CAP_LAPORAN_MEMBER);
    return this.policy.capabilityBranchScope(principal, CAP_LAPORAN_MEMBER);
  }

  async daftarLaporan(principal: SessionPrincipal, input: { status?: string } = {}) {
    const scope = this.cakupan(principal);
    if (!(await this.siap())) return { siap: false, terbuka: 0, laporan: [] };
    const status = input.status === 'HANDLED' ? 'HANDLED' : 'OPEN';
    // Laporan tanpa cabang (belum pernah sekelas tercatat) hanya terlihat oleh peran semua cabang.
    const cabang = scope.all
      ? scope.excluded.length
        ? { OR: [{ branchId: null }, { branchId: { notIn: scope.excluded } }] }
        : {}
      : { branchId: { in: scope.included } };
    const [rows, terbuka]: [
      Array<{ id: string; pelaporId: string; dilaporId: string; branchId: string | null; alasan: string; pesanTerakhir: unknown; status: string; ditanganiOleh: string | null; ditanganiPada: Date | null; catatan: string | null; createdAt: Date }>,
      number,
    ] = await Promise.all([
      this.db.laporanMember.findMany({ where: { status, ...cabang }, orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' }, take: 100 }),
      this.db.laporanMember.count({ where: { status: 'OPEN', ...cabang } }),
    ]);
    const ids = [...new Set(rows.flatMap((r) => [r.pelaporId, r.dilaporId, ...(r.ditanganiOleh ? [r.ditanganiOleh] : [])]))];
    const users: Array<{ id: string; displayName: string }> = ids.length
      ? await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })
      : [];
    const cabangIds = [...new Set(rows.map((r) => r.branchId).filter((b): b is string => Boolean(b)))];
    const cabangNama: Array<{ id: string; name: string }> = cabangIds.length
      ? await this.db.cabang.findMany({ where: { id: { in: cabangIds } }, select: { id: true, name: true } })
      : [];
    const nama = new Map(users.map((u) => [u.id, u.displayName]));
    const namaCabang = new Map(cabangNama.map((c) => [c.id, c.name]));
    return {
      siap: true,
      terbuka,
      laporan: rows.map((r) => ({
        id: r.id,
        pelapor: { id: r.pelaporId, nama: nama.get(r.pelaporId) ?? 'Member' },
        dilapor: { id: r.dilaporId, nama: nama.get(r.dilaporId) ?? 'Member' },
        cabang: r.branchId ? (namaCabang.get(r.branchId) ?? null) : null,
        alasan: r.alasan,
        pesanTerakhir: Array.isArray(r.pesanTerakhir) ? (r.pesanTerakhir as Array<{ dari: string; isi: string; waktu: string }>) : [],
        status: r.status,
        dibuatPada: r.createdAt.toISOString(),
        ditangani: r.ditanganiPada
          ? { oleh: nama.get(r.ditanganiOleh ?? '') ?? 'Staf', pada: r.ditanganiPada.toISOString(), catatan: r.catatan ?? '' }
          : null,
      })),
    };
  }

  async tandaiSelesai(principal: SessionPrincipal, id: string, input: { catatan?: unknown }, now = new Date()) {
    const scope = this.cakupan(principal);
    await this.wajibSiap();
    const catatan = typeof input.catatan === 'string' ? input.catatan.trim() : '';
    if (catatan.length < 5 || catatan.length > 500) throw salah('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, 'catatan', 'LENGTH_5_500');
    if (!ID.test(id)) throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    const r: { id: string; branchId: string | null; status: string } | null = await this.db.laporanMember.findUnique({
      where: { id },
      select: { id: true, branchId: true, status: true },
    });
    const bolehLihat = scope.all
      ? !r?.branchId || !scope.excluded.includes(r.branchId)
      : Boolean(r?.branchId && scope.included.includes(r.branchId));
    if (!r || !bolehLihat)
      throw new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (r.status === 'HANDLED') throw new ApiProblem('REPORT_ALREADY_HANDLED', HttpStatus.CONFLICT);
    const ubah = await this.db.laporanMember.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: 'HANDLED', ditanganiOleh: principal.userId, ditanganiPada: now, catatan },
    });
    if (!ubah.count) throw new ApiProblem('REPORT_ALREADY_HANDLED', HttpStatus.CONFLICT);
    await this.audit?.catat(null, {
      actorId: principal.userId,
      action: 'member.report_handled',
      objectType: 'LaporanMember',
      objectId: id,
      ...(r.branchId ? { branchId: r.branchId } : {}),
      reason: catatan,
    });
    return { ok: true };
  }
}
