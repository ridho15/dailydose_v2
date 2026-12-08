import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import { tabelOpsionalAda } from '../foundation/tabel-opsional';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { ApiProblem } from '../identity/security';

/**
 * Aset equipment per cabang (keputusan pemilik 8 Desember 2026), dengan label nomor + QR.
 *
 * - `asset:read`   lihat daftar dan detail (tanpa harga): Admin, Manager, Owner, Finance, Super Owner.
 * - `asset:create` tambah aset (tanpa harga): Admin, Manager, Owner, Super Owner. Admin tidak bisa
 *                  mengubah atau menghapus.
 * - `asset:price`  lihat dan isi harga: Owner, Finance, Super Owner.
 * - `asset:manage` ubah data dan hapus: Owner, Super Owner.
 *
 * Semua dibatasi cabang; hapus lunak supaya nomor aset di label lama tidak dipakai ulang.
 */
export const CAP_ASET = {
  baca: 'asset:read',
  tambah: 'asset:create',
  harga: 'asset:price',
  kelola: 'asset:manage',
} as const;
export const KONDISI_ASET = ['BAIK', 'PERLU_PERBAIKAN', 'RUSAK'] as const;
export type KondisiAset = (typeof KONDISI_ASET)[number];

const TABEL = 'aset_peralatan';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;
const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_HARGA = 100_000_000_000; // Rp100 miliar
const PER_HALAMAN = 30;
const PANJANG_KODE_OTOMATIS = 5;

type Baris = {
  id: string;
  kode: string;
  nama: string;
  merek: string | null;
  model: string | null;
  branchId: string;
  lokasi: string | null;
  kondisi: string;
  tanggalBeli: Date | null;
  hargaRp: bigint | null;
  catatan: string | null;
  dibuatOleh: string;
  hargaDiubahPada: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface Aset {
  id: string;
  kode: string;
  nama: string;
  merek: string | null;
  model: string | null;
  /** Teks di label: nama, merek, model (seperti "Pec Fly (Rear/Delt) DHZ U2007C"). */
  label: string;
  branchId: string;
  cabang: string;
  lokasi: string | null;
  kondisi: KondisiAset;
  tanggalBeli: string | null;
  /** Hanya untuk pemegang `asset:price`; peran lain tidak menerima kolom ini sama sekali. */
  hargaRp?: number | null;
  catatan: string | null;
  dibuatOleh: string;
  dibuatPada: string;
}

const salah = (field: string, issue: string) =>
  new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field, issue }]);
const tidakAda = () => new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);

function teks(nilai: unknown, field: string, maks: number, wajib: boolean, min = 1): string | null {
  if (nilai === undefined || nilai === null || (typeof nilai === 'string' && !nilai.trim())) {
    if (wajib) throw salah(field, 'REQUIRED');
    return null;
  }
  if (typeof nilai !== 'string') throw salah(field, 'INVALID');
  const v = nilai.trim().replace(/\s+/g, ' ');
  if (v.length < min || v.length > maks) throw salah(field, 'LENGTH');
  return v;
}

function bacaHarga(nilai: unknown): bigint | null {
  if (nilai === null || nilai === '') return null;
  const n = typeof nilai === 'string' ? Number(nilai.replace(/[.\s]/g, '')) : Number(nilai);
  if (!Number.isSafeInteger(n) || n < 0 || n > MAKS_HARGA) throw salah('hargaRp', 'INVALID');
  return BigInt(n);
}

function bacaTanggal(nilai: unknown): Date | null {
  if (nilai === undefined || nilai === null || nilai === '') return null;
  if (typeof nilai !== 'string' || !TANGGAL.test(nilai)) throw salah('tanggalBeli', 'INVALID');
  const d = new Date(`${nilai}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== nilai || d.getTime() > Date.now() + 86_400_000)
    throw salah('tanggalBeli', 'INVALID');
  return d;
}

function bacaKondisi(nilai: unknown, wajib: boolean): KondisiAset | undefined {
  if (nilai === undefined || nilai === null || nilai === '') return wajib ? 'BAIK' : undefined;
  if (!KONDISI_ASET.includes(nilai as KondisiAset)) throw salah('kondisi', 'INVALID');
  return nilai as KondisiAset;
}

const kursorKode = (b: { createdAt: Date; id: string }) =>
  Buffer.from(JSON.stringify([b.createdAt.toISOString(), b.id])).toString('base64url');

function bacaKursor(nilai: string | undefined): { waktu: Date; id: string } | undefined {
  if (!nilai) return undefined;
  try {
    const [w, id] = JSON.parse(Buffer.from(nilai, 'base64url').toString('utf8')) as [string, string];
    const waktu = new Date(w);
    if (typeof id === 'string' && UUID.test(id) && !Number.isNaN(waktu.getTime())) return { waktu, id };
  } catch {
    /* ditolak di bawah */
  }
  throw salah('cursor', 'INVALID');
}

@Injectable()
export class AsetService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private async pastikanTabel() {
    if (typeof (this.db as unknown as { asetPeralatan?: { findMany?: unknown } }).asetPeralatan?.findMany !== 'function' || !(await tabelOpsionalAda(this.db, TABEL)))
      throw new ApiProblem('ASSET_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
  }

  private bisa(principal: SessionPrincipal, cap: string, branchId: string) {
    return this.policy.hasCapability(principal, cap, branchId);
  }

  private wajibCabang(principal: SessionPrincipal, cap: string, branchId: string) {
    if (!this.bisa(principal, cap, branchId)) throw new ApiProblem('FORBIDDEN', HttpStatus.FORBIDDEN);
  }

  private async keluaran(principal: SessionPrincipal, rows: Baris[]): Promise<Aset[]> {
    const cabangIds = [...new Set(rows.map((r) => r.branchId))];
    const userIds = [...new Set(rows.map((r) => r.dibuatOleh))];
    const [cabang, users]: [Array<{ id: string; name: string }>, Array<{ id: string; displayName: string }>] = await Promise.all([
      cabangIds.length ? this.db.cabang.findMany({ where: { id: { in: cabangIds } }, select: { id: true, name: true } }) : [],
      userIds.length ? this.db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } }) : [],
    ]);
    const namaCabang = new Map(cabang.map((c) => [c.id, c.name]));
    const namaUser = new Map(users.map((u) => [u.id, u.displayName]));
    return rows.map((r) => ({
      id: r.id,
      kode: r.kode,
      nama: r.nama,
      merek: r.merek,
      model: r.model,
      label: [r.nama, r.merek, r.model].filter(Boolean).join(' '),
      branchId: r.branchId,
      cabang: namaCabang.get(r.branchId) ?? 'Cabang',
      lokasi: r.lokasi,
      kondisi: (KONDISI_ASET.includes(r.kondisi as KondisiAset) ? r.kondisi : 'BAIK') as KondisiAset,
      tanggalBeli: r.tanggalBeli ? r.tanggalBeli.toISOString().slice(0, 10) : null,
      ...(this.bisa(principal, CAP_ASET.harga, r.branchId) ? { hargaRp: r.hargaRp === null ? null : Number(r.hargaRp) } : {}),
      catatan: r.catatan,
      dibuatOleh: namaUser.get(r.dibuatOleh) ?? 'Staf',
      dibuatPada: r.createdAt.toISOString(),
    }));
  }

  /** Apa yang boleh dilakukan akun ini, untuk menampilkan tombol yang sesuai. */
  izin(principal: SessionPrincipal) {
    const ada = (cap: string) => principal.capabilities.includes(cap);
    return { tambah: ada(CAP_ASET.tambah), harga: ada(CAP_ASET.harga), kelola: ada(CAP_ASET.kelola) };
  }

  async daftar(principal: SessionPrincipal, input: { branchId?: string; q?: string; cursor?: string }) {
    this.policy.requireCapability(principal.capabilities, CAP_ASET.baca);
    if (input.branchId && !UUID.test(input.branchId)) throw salah('branchId', 'INVALID');
    const q = typeof input.q === 'string' ? input.q.trim().slice(0, 80) : '';
    const kursor = bacaKursor(input.cursor);
    if (input.branchId) this.wajibCabang(principal, CAP_ASET.baca, input.branchId);
    await this.pastikanTabel();
    const scope = this.policy.capabilityBranchScope(principal, CAP_ASET.baca);
    const cabang = input.branchId
      ? { branchId: input.branchId }
      : scope.all
        ? scope.excluded.length
          ? { branchId: { notIn: scope.excluded } }
          : {}
        : { branchId: { in: scope.included } };
    const where = {
      AND: [
        { dihapusPada: null },
        cabang,
        q ? { OR: [{ kode: { contains: q } }, { nama: { contains: q } }, { merek: { contains: q } }, { model: { contains: q } }, { lokasi: { contains: q } }] } : {},
        kursor ? { OR: [{ createdAt: { lt: kursor.waktu } }, { createdAt: kursor.waktu, id: { lt: kursor.id } }] } : {},
      ],
    };
    const rows: Baris[] = await this.db.asetPeralatan.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PER_HALAMAN + 1,
    });
    const halaman = rows.slice(0, PER_HALAMAN);
    const akhir = halaman[halaman.length - 1];
    // Total nilai hanya untuk pemegang harga, dan hanya bila harga semua cabang dalam saringan boleh dilihat.
    const hargaScope = this.policy.capabilityBranchScope(principal, CAP_ASET.harga);
    const bolehRingkasan = principal.capabilities.includes(CAP_ASET.harga) &&
      (input.branchId
        ? this.bisa(principal, CAP_ASET.harga, input.branchId)
        : hargaScope.all
          ? hargaScope.excluded.every((b) => !scope.all ? !scope.included.includes(b) : scope.excluded.includes(b))
          : !scope.all && scope.included.every((b) => hargaScope.included.includes(b)));
    let ringkasan: { jumlah: number; totalHargaRp?: number; tanpaHarga?: number } | undefined;
    if (!kursor) {
      const dasar = { AND: where.AND.slice(0, 3) };
      const jumlah: number = await this.db.asetPeralatan.count({ where: dasar });
      ringkasan = { jumlah };
      if (bolehRingkasan) {
        const [total, tanpaHarga] = await Promise.all([
          this.db.asetPeralatan.aggregate({ where: dasar, _sum: { hargaRp: true } }) as Promise<{ _sum: { hargaRp: bigint | null } }>,
          this.db.asetPeralatan.count({ where: { AND: [...dasar.AND, { hargaRp: null }] } }) as Promise<number>,
        ]);
        ringkasan.totalHargaRp = Number(total._sum.hargaRp ?? BigInt(0));
        ringkasan.tanpaHarga = tanpaHarga;
      }
    }
    return {
      items: await this.keluaran(principal, halaman),
      nextCursor: rows.length > PER_HALAMAN && akhir ? kursorKode(akhir) : null,
      ...(ringkasan ? { ringkasan } : {}),
      izin: this.izin(principal),
    };
  }

  private async ambil(principal: SessionPrincipal, id: string, cap: string): Promise<Baris> {
    if (!UUID.test(id)) throw tidakAda();
    await this.pastikanTabel();
    const r: Baris | null = await this.db.asetPeralatan.findFirst({ where: { id, dihapusPada: null } });
    // Aset cabang lain dijawab 404 supaya keberadaannya tidak bocor.
    if (!r || !this.bisa(principal, CAP_ASET.baca, r.branchId)) throw tidakAda();
    this.wajibCabang(principal, cap, r.branchId);
    return r;
  }

  async detail(principal: SessionPrincipal, id: string) {
    this.policy.requireCapability(principal.capabilities, CAP_ASET.baca);
    const r = await this.ambil(principal, id, CAP_ASET.baca);
    const aset = (await this.keluaran(principal, [r]))[0]!;
    return { aset, izin: this.izin(principal) };
  }

  /** Banyak aset sekaligus untuk cetak label (maksimal 100). */
  async untukLabel(principal: SessionPrincipal, idsTeks: string | undefined) {
    this.policy.requireCapability(principal.capabilities, CAP_ASET.baca);
    const ids = [...new Set((idsTeks ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
    if (!ids.length || ids.length > 100 || ids.some((x) => !UUID.test(x))) throw salah('ids', 'INVALID');
    await this.pastikanTabel();
    const rows: Baris[] = await this.db.asetPeralatan.findMany({ where: { id: { in: ids }, dihapusPada: null } });
    const boleh = rows.filter((r) => this.bisa(principal, CAP_ASET.baca, r.branchId));
    const urut = new Map(ids.map((x, i) => [x, i]));
    boleh.sort((a, b) => (urut.get(a.id) ?? 0) - (urut.get(b.id) ?? 0));
    return { items: (await this.keluaran(principal, boleh)).map(({ id, kode, label }) => ({ id, kode, label })) };
  }

  private async kodeBerikutnya(): Promise<string> {
    const rows = await this.db.$queryRaw<Array<{ maks: bigint | number | null }>>`
      SELECT MAX(CAST(kode AS UNSIGNED)) AS maks FROM aset_peralatan WHERE kode REGEXP '^[0-9]+$'`;
    const berikut = Number(rows[0]?.maks ?? 0) + 1;
    return String(berikut).padStart(PANJANG_KODE_OTOMATIS, '0');
  }

  async tambah(principal: SessionPrincipal, input: Record<string, unknown>) {
    this.policy.requireCapability(principal.capabilities, CAP_ASET.tambah);
    const branchId = typeof input.branchId === 'string' ? input.branchId : '';
    if (!UUID.test(branchId)) throw salah('branchId', 'REQUIRED');
    this.wajibCabang(principal, CAP_ASET.tambah, branchId);
    const punyaHarga = input.hargaRp !== undefined && input.hargaRp !== null && input.hargaRp !== '';
    // Admin dan Manager hanya menambah aset; harga diisi Owner, Finance, atau Super Owner.
    if (punyaHarga && !this.bisa(principal, CAP_ASET.harga, branchId)) throw new ApiProblem('ASSET_PRICE_FORBIDDEN', HttpStatus.FORBIDDEN);
    const kodeManual = teks(input.kode, 'kode', 20, false);
    if (kodeManual && !KODE.test(kodeManual)) throw salah('kode', 'INVALID');
    const data = {
      nama: teks(input.nama, 'nama', 120, true, 2)!,
      merek: teks(input.merek, 'merek', 60, false),
      model: teks(input.model, 'model', 60, false),
      lokasi: teks(input.lokasi, 'lokasi', 80, false),
      kondisi: bacaKondisi(input.kondisi, true)!,
      tanggalBeli: bacaTanggal(input.tanggalBeli),
      catatan: teks(input.catatan, 'catatan', 500, false),
      hargaRp: punyaHarga ? bacaHarga(input.hargaRp) : null,
    };
    await this.pastikanTabel();
    const cabang = await this.db.cabang.findFirst({ where: { id: branchId }, select: { id: true } });
    if (!cabang) throw salah('branchId', 'NOT_FOUND');
    const now = new Date();
    for (let percobaan = 0; percobaan < 3; percobaan++) {
      const kode = kodeManual ?? (await this.kodeBerikutnya());
      try {
        const r: Baris = await this.db.asetPeralatan.create({
          data: {
            id: randomUUID(),
            kode,
            ...data,
            branchId,
            dibuatOleh: principal.userId,
            ...(data.hargaRp !== null ? { hargaDiubahOleh: principal.userId, hargaDiubahPada: now } : {}),
          },
        });
        await this.audit?.catat(null, {
          actorId: principal.userId,
          action: 'asset.created',
          objectType: 'AsetPeralatan',
          objectId: r.id,
          branchId,
          afterMasked: { kode, nama: data.nama, merek: data.merek, model: data.model, hargaRp: data.hargaRp === null ? null : Number(data.hargaRp) },
        });
        const aset = (await this.keluaran(principal, [r]))[0]!;
        return aset;
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        // Nomor manual bentrok: beri tahu. Nomor otomatis bentrok (dua admin bersamaan): ambil nomor berikutnya.
        if (kodeManual) throw new ApiProblem('ASSET_CODE_TAKEN', HttpStatus.CONFLICT, false, [{ field: 'kode', issue: 'TAKEN' }]);
      }
    }
    throw new ApiProblem('ASSET_CODE_BUSY', HttpStatus.CONFLICT, true);
  }

  /**
   * Ubah aset. Kolom data (nama, merek, model, lokasi, kondisi, tanggal beli, catatan, cabang, nomor)
   * butuh `asset:manage`; harga butuh `asset:price`. Finance bisa mengirim harga saja.
   */
  async ubah(principal: SessionPrincipal, id: string, input: Record<string, unknown>) {
    this.policy.requireAnyCapability(principal.capabilities, [CAP_ASET.harga, CAP_ASET.kelola]);
    const kolomData = ['kode', 'nama', 'merek', 'model', 'lokasi', 'kondisi', 'tanggalBeli', 'catatan', 'branchId'].filter(
      (k) => input[k] !== undefined,
    );
    const ubahHarga = input.hargaRp !== undefined;
    if (!kolomData.length && !ubahHarga) throw salah('body', 'EMPTY');
    const lama = await this.ambil(principal, id, CAP_ASET.baca);
    if (kolomData.length) this.wajibCabang(principal, CAP_ASET.kelola, lama.branchId);
    if (ubahHarga) this.wajibCabang(principal, CAP_ASET.harga, lama.branchId);

    const data: Record<string, unknown> = {};
    if (input.nama !== undefined) data.nama = teks(input.nama, 'nama', 120, true, 2);
    if (input.merek !== undefined) data.merek = teks(input.merek, 'merek', 60, false);
    if (input.model !== undefined) data.model = teks(input.model, 'model', 60, false);
    if (input.lokasi !== undefined) data.lokasi = teks(input.lokasi, 'lokasi', 80, false);
    if (input.catatan !== undefined) data.catatan = teks(input.catatan, 'catatan', 500, false);
    if (input.kondisi !== undefined) data.kondisi = bacaKondisi(input.kondisi, true);
    if (input.tanggalBeli !== undefined) data.tanggalBeli = bacaTanggal(input.tanggalBeli);
    if (input.kode !== undefined) {
      const kode = teks(input.kode, 'kode', 20, true);
      if (!KODE.test(kode!)) throw salah('kode', 'INVALID');
      data.kode = kode;
    }
    if (input.branchId !== undefined) {
      const branchId = typeof input.branchId === 'string' ? input.branchId : '';
      if (!UUID.test(branchId)) throw salah('branchId', 'INVALID');
      this.wajibCabang(principal, CAP_ASET.kelola, branchId);
      data.branchId = branchId;
    }
    if (ubahHarga) {
      data.hargaRp = bacaHarga(input.hargaRp);
      data.hargaDiubahOleh = principal.userId;
      data.hargaDiubahPada = new Date();
    }
    let r: Baris;
    try {
      r = await this.db.asetPeralatan.update({ where: { id }, data });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ApiProblem('ASSET_CODE_TAKEN', HttpStatus.CONFLICT, false, [{ field: 'kode', issue: 'TAKEN' }]);
      throw error;
    }
    const ringkas = (b: Baris) => ({
      kode: b.kode,
      nama: b.nama,
      merek: b.merek,
      model: b.model,
      branchId: b.branchId,
      lokasi: b.lokasi,
      kondisi: b.kondisi,
      hargaRp: b.hargaRp === null ? null : Number(b.hargaRp),
    });
    await this.audit?.catat(null, {
      actorId: principal.userId,
      action: ubahHarga && !kolomData.length ? 'asset.price_set' : 'asset.updated',
      objectType: 'AsetPeralatan',
      objectId: id,
      branchId: r.branchId,
      beforeMasked: ringkas(lama),
      afterMasked: ringkas(r),
    });
    const aset = (await this.keluaran(principal, [r]))[0]!;
    return aset;
  }

  async hapus(principal: SessionPrincipal, id: string) {
    this.policy.requireCapability(principal.capabilities, CAP_ASET.kelola);
    const lama = await this.ambil(principal, id, CAP_ASET.kelola);
    const hasil = await this.db.asetPeralatan.updateMany({
      where: { id, dihapusPada: null },
      data: { dihapusPada: new Date(), dihapusOleh: principal.userId },
    });
    if (!hasil.count) throw tidakAda();
    await this.audit?.catat(null, {
      actorId: principal.userId,
      action: 'asset.deleted',
      objectType: 'AsetPeralatan',
      objectId: id,
      branchId: lama.branchId,
      beforeMasked: { kode: lama.kode, nama: lama.nama },
    });
    return { ok: true };
  }
}
