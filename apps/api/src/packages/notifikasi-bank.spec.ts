import { createHash } from 'node:crypto';
import { PolicyService } from '../identity/policy.service';
import { bacaNotifikasiBank, bacaRupiah, kandidatPesanan } from './notifikasi-bank';
import { NotifikasiBankService } from './notifikasi-bank.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UNTAR = id(4);
const GG = id(1);
const MYBCA = 'com.bca.mybca.omni.android';
/** Teks asli notifikasi myBCA (contoh dari pemilik), nominal diganti. */
const MASUK_BCA = (nominal: string) =>
  `Financial Diary: Pemasukan sebesar IDR ${nominal} dari **NI ****ANI di kategori Transfer Rekening.`;

const prinsipal = (roles: Array<[string, string | null]>, capabilities: string[], branchIds: string[]) =>
  ({ sessionId: 's', userId: id(100 + roles.length), roles: roles.map(([role, branchId]) => ({ role, branchId })), capabilities, branchIds }) as never;
const superOwner = prinsipal([['SUPER_OWNER', null]], ['branch:all', 'branch:own', 'payment:review', 'payment:decide'], []);
// Izin Owner sungguhan: tidak meninjau atau memutus pembayaran, hanya branch:own.
const ownerUntar = prinsipal([['OWNER', UNTAR]], ['branch:own'], [UNTAR]);
const ownerGg = prinsipal([['OWNER', GG]], ['branch:own'], [GG]);
const adminUntar = prinsipal([['ADMIN', UNTAR]], ['payment:review', 'purchase:review'], [UNTAR]);
const managerUntar = prinsipal([['MANAGER', UNTAR]], ['payment:review', 'purchase:review', 'purchase:decide'], [UNTAR]);

function cocokWhere(row: Record<string, any>, where: Record<string, any> = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === 'OR') return (v as any[]).some((w) => cocokWhere(row, w));
    const nilai = row[k];
    if (v === null) return nilai === null || nilai === undefined;
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return (v.in as unknown[]).includes(nilai);
      if ('notIn' in v) return !(v.notIn as unknown[]).includes(nilai);
      if ('not' in v) return v.not === null ? nilai !== null && nilai !== undefined : nilai !== v.not;
      if ('gt' in v || 'gte' in v || 'lt' in v || 'lte' in v) {
        const t = nilai instanceof Date ? nilai.getTime() : Number(nilai);
        const n = (x: any) => (x instanceof Date ? x.getTime() : Number(x));
        return (!('gt' in v) || t > n(v.gt)) && (!('gte' in v) || t >= n(v.gte)) && (!('lt' in v) || t < n(v.lt)) && (!('lte' in v) || t <= n(v.lte));
      }
    }
    return nilai === v;
  });
}

function tabel(rows: Array<Record<string, any>>, unik: string[] = []) {
  return {
    rows,
    findMany: jest.fn(async ({ where, take }: any = {}) => rows.filter((r) => cocokWhere(r, where)).slice(0, take ?? 1000)),
    findFirst: jest.fn(async ({ where }: any = {}) => rows.find((r) => cocokWhere(r, where)) ?? null),
    findUnique: jest.fn(async ({ where }: any) => rows.find((r) => cocokWhere(r, where)) ?? null),
    count: jest.fn(async ({ where }: any = {}) => rows.filter((r) => cocokWhere(r, where)).length),
    create: jest.fn(async ({ data }: any) => {
      for (const k of unik)
        if (rows.some((r) => r[k] === data[k])) {
          const { Prisma } = jest.requireActual('@prisma/client');
          throw new Prisma.PrismaClientKnownRequestError('unik', { code: 'P2002', clientVersion: 'x' });
        }
      const row = { createdAt: new Date(), status: 'perlu_dicek', purchaseId: null, kandidat: null, terakhirAktifAt: null, dicabutAt: null, ...data };
      rows.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const row = rows.find((r) => cocokWhere(r, where));
      if (!row) throw new Error('tidak ada');
      return Object.assign(row, data);
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const kena = rows.filter((r) => cocokWhere(r, where));
      kena.forEach((r) => Object.assign(r, data));
      return { count: kena.length };
    }),
  };
}

const sekarang = Date.now();
function setup(pesanan: Array<Record<string, any>> = []) {
  const db: any = {
    cabang: { findUnique: jest.fn(async ({ where }: any) => ([UNTAR, GG].includes(where.id) ? { id: where.id } : null)) },
    user: { findUnique: jest.fn(async () => ({ displayName: 'Rina Owner' })) },
    hpBank: tabel([], ['tokenHash']),
    notifikasiBank: tabel([], ['kunciGanda']),
    pembelian: tabel(
      pesanan.map((p) => ({
        paymentMethod: 'BANK_TRANSFER',
        status: 'WAITING_VERIFICATION',
        createdAt: new Date(sekarang - 30 * 60_000),
        user: { displayName: 'Member Uji' },
        package: { name: 'Reformer 8x' },
        ...p,
      })),
    ),
    dokuTransaksi: tabel([]),
  };
  const writer = { writeForUsersInBranch: jest.fn(async () => undefined) };
  const audit = { record: jest.fn(async () => undefined) };
  const service = new NotifikasiBankService(db, new PolicyService(), audit as never, writer as never);
  return { db, service, writer, audit };
}

const kirim = (service: NotifikasiBankService, token: string, body: Record<string, unknown>) =>
  service.terima(`Bearer ${token}`, { packageName: MYBCA, title: 'Catatan Finansial', postedAt: sekarang, ...body });

describe('bacaNotifikasiBank', () => {
  it('membaca teks asli myBCA "Pemasukan" sebagai uang masuk dengan nominal dan pengirim', () => {
    expect(bacaNotifikasiBank('Catatan Finansial', MASUK_BCA('1,140,000.00'))).toEqual({
      rahasia: false,
      nominalRp: 1_140_000,
      arah: 'masuk',
      pengirim: '**NI ****ANI',
    });
  });

  it('"Pengeluaran" adalah uang keluar, OTP ditandai rahasia, dan teks tanpa nominal tidak terbaca', () => {
    expect(bacaNotifikasiBank('Catatan Finansial', 'Financial Diary: Pengeluaran sebesar IDR 50,000.00 di kategori Belanja.').arah).toBe('keluar');
    expect(bacaNotifikasiBank('myBCA', 'Kode OTP Anda 123456 untuk transaksi IDR 1,000.00. Jangan berikan ke siapa pun.').rahasia).toBe(true);
    expect(bacaNotifikasiBank('myBCA', 'Pemasukan dana masuk ke rekening Anda').nominalRp).toBeNull();
  });

  it('bacaRupiah: format titik, koma, dan sen; sen bukan nol ditolak karena pesanan selalu rupiah utuh', () => {
    expect(bacaRupiah('1.250.000')).toBe(1_250_000);
    expect(bacaRupiah('1.250.000,00')).toBe(1_250_000);
    expect(bacaRupiah('1,250,123.00')).toBe(1_250_123);
    expect(bacaRupiah('50000')).toBe(50_000);
    expect(bacaRupiah('1,140,000.50')).toBeNull();
  });

  it('kandidatPesanan: nominal sama persis dalam jendela 48 jam sebelum s.d. 2 jam sesudah', () => {
    const t = new Date('2026-12-10T10:00:00Z');
    const p = (pid: string, rp: number, jam: number) => ({ id: pid, totalAmountRp: rp, at: new Date(t.getTime() + jam * 3_600_000) });
    expect(kandidatPesanan(1_500_123, t, [p('a', 1_500_123, -1), p('b', 1_500_124, -1), p('c', 1_500_123, -49), p('d', 1_500_123, 3)])).toEqual(['a']);
  });
});

describe('NotifikasiBankService', () => {
  it('menghubungkan HP: hanya Super Owner atau Owner cabang itu; token dikembalikan sekali, server menyimpan hash', async () => {
    const { db, service } = setup();
    await expect(service.hubungkanHp(adminUntar, { branchId: UNTAR })).rejects.toMatchObject({ status: 403 });
    await expect(service.hubungkanHp(ownerGg, { branchId: UNTAR })).rejects.toMatchObject({ status: 403 });
    const hp = await service.hubungkanHp(ownerUntar, { branchId: UNTAR, nama: 'HP BCA Untar' });
    expect(hp.token.length).toBeGreaterThanOrEqual(40);
    expect(hp.packages).toEqual([MYBCA, 'com.bca']);
    const row = db.hpBank.rows[0];
    expect(row.tokenHash).toBe(createHash('sha256').update(hp.token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(hp.token);
    expect((await service.hubungkanHp(superOwner, { branchId: GG })).branchId).toBe(GG);
  });

  it('menolak token salah atau HP yang sudah dicabut (401); ping mencatat jam terakhir aktif', async () => {
    const { db, service } = setup();
    const hp = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    expect((await service.terima('Bearer token-salah-yang-cukup-panjang-123', { ping: true })).http).toBe(401);
    expect((await service.terima(undefined, { ping: true })).http).toBe(401);
    const ping = await service.terima(`Bearer ${hp.token}`, { ping: true });
    expect(ping).toMatchObject({ http: 200, body: { data: { stored: false, packages: [MYBCA, 'com.bca'] } } });
    expect(db.hpBank.rows[0].terakhirAktifAt).toBeInstanceOf(Date);
    await expect(service.cabutHp(ownerGg, hp.id)).rejects.toMatchObject({ status: 403 });
    await service.cabutHp(ownerUntar, hp.id);
    expect((await service.terima(`Bearer ${hp.token}`, { ping: true })).http).toBe(401);
  });

  it('tidak menyimpan aplikasi selain bank, uang keluar, OTP, teks tanpa nominal, atau kiriman ganda', async () => {
    const { db, service } = setup();
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    const alasan = async (body: Record<string, unknown>) => ((await kirim(service, token, body)).body as any).data.reason;
    expect(await alasan({ packageName: 'com.whatsapp', text: MASUK_BCA('100,000.00') })).toBe('bukan aplikasi bank');
    expect(await alasan({ text: 'Financial Diary: Pengeluaran sebesar IDR 100,000.00 di kategori Belanja.' })).toBe('uang keluar');
    expect(await alasan({ text: 'Kode OTP 112233 Pemasukan IDR 1,000.00 jangan berikan' })).toBe('berisi kode rahasia');
    expect(await alasan({ text: 'Pemasukan ke rekening Anda' })).toBe('tanpa nominal');
    expect(db.notifikasiBank.rows).toHaveLength(0);
    expect((await kirim(service, token, { text: MASUK_BCA('75,000.00') })).body).toMatchObject({ data: { stored: true } });
    expect(await alasan({ text: MASUK_BCA('75,000.00') })).toBe('sudah diterima');
    expect(db.notifikasiBank.rows).toHaveLength(1);
    expect((await service.terima(`Bearer ${token}`, { packageName: MYBCA })).http).toBe(400);
  });

  it('memasangkan uang masuk ke satu-satunya pesanan cabang itu yang nominalnya sama; cabang lain tidak ikut', async () => {
    const { db, service, writer } = setup([
      { id: id(60), invoiceNumber: 'INV-UNTAR-1', branchId: UNTAR, totalAmountRp: 1_140_123 },
      { id: id(61), invoiceNumber: 'INV-GG-1', branchId: GG, totalAmountRp: 1_140_123 },
    ]);
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    const hasil = await kirim(service, token, { text: MASUK_BCA('1,140,123.00') });
    expect(hasil.body).toMatchObject({ data: { stored: true, status: 'cocok' } });
    expect(db.notifikasiBank.rows[0]).toMatchObject({ purchaseId: id(60), branchId: UNTAR, dicocokkanOleh: 'Otomatis' });
    await new Promise((r) => setImmediate(r));
    expect(writer.writeForUsersInBranch).toHaveBeenCalledWith(db, expect.objectContaining({ branchId: UNTAR, href: '/workspace/uang-masuk' }));
    // Isi kabar tanpa nominal.
    expect(JSON.stringify((writer.writeForUsersInBranch.mock.calls as any[])[0][1])).not.toMatch(/1[.,]?140/);
  });

  it('dua pesanan bernominal sama: perlu dicek, bukan ditebak; dibayar lewat DOKU tidak ikut dicocokkan', async () => {
    const { db, service } = setup([
      { id: id(60), invoiceNumber: 'A', branchId: UNTAR, totalAmountRp: 500_000 },
      { id: id(62), invoiceNumber: 'B', branchId: UNTAR, totalAmountRp: 500_000 },
      { id: id(63), invoiceNumber: 'C', branchId: UNTAR, totalAmountRp: 250_000 },
    ]);
    db.dokuTransaksi.rows.push({ purchaseId: id(63) });
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    expect((await kirim(service, token, { text: MASUK_BCA('500,000.00') })).body).toMatchObject({ data: { status: 'perlu_dicek' } });
    expect(db.notifikasiBank.rows[0].kandidat).toEqual(expect.arrayContaining([id(60), id(62)]));
    expect((await kirim(service, token, { text: MASUK_BCA('250,000.00'), postedAt: sekarang + 1 })).body).toMatchObject({ data: { status: 'perlu_dicek' } });
  });

  it('Sudah dibayar menampilkan pesanan yang uangnya masuk dan belum dikonfirmasi; hilang setelah lunas', async () => {
    const { db, service } = setup([{ id: id(60), invoiceNumber: 'INV-UNTAR-1', branchId: UNTAR, totalAmountRp: 300_123 }]);
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    await kirim(service, token, { text: MASUK_BCA('300,123.00') });
    const daftar = await service.daftar(adminUntar, { status: 'sudah_dibayar' });
    expect(daftar.jumlah).toEqual({ sudahDibayar: 1, perluDicek: 0 });
    expect(daftar.items[0]).toMatchObject({ aplikasi: 'myBCA', nominalRp: 300_123, pesanan: { invoiceNumber: 'INV-UNTAR-1', customerName: 'Member Uji' } });
    expect((await service.daftar(ownerUntar, { status: 'sudah_dibayar' })).items).toHaveLength(1);
    await expect(service.daftar(ownerGg, { branchId: UNTAR })).rejects.toMatchObject({ status: 403 });
    expect((await service.daftar(ownerGg, {})).items).toHaveLength(0);
    db.pembelian.rows[0].status = 'PAID';
    expect((await service.daftar(adminUntar, { status: 'sudah_dibayar' })).items).toHaveLength(0);
  });

  it('pasangkan manual: Admin tidak berwenang; nominal beda, cabang lain, atau sudah terpasang ditolak', async () => {
    const { db, service, audit } = setup([
      { id: id(60), invoiceNumber: 'INV-UNTAR-1', branchId: UNTAR, totalAmountRp: 900_000 },
      { id: id(62), invoiceNumber: 'INV-UNTAR-2', branchId: UNTAR, totalAmountRp: 900_000 },
      { id: id(64), invoiceNumber: 'INV-UNTAR-3', branchId: UNTAR, totalAmountRp: 800_000 },
      { id: id(61), invoiceNumber: 'INV-GG-1', branchId: GG, totalAmountRp: 900_000 },
    ]);
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    await kirim(service, token, { text: MASUK_BCA('900,000.00') });
    const notif = db.notifikasiBank.rows[0];
    await expect(service.pasangkan(adminUntar, notif.id, { purchase: 'INV-UNTAR-1' })).rejects.toMatchObject({ status: 403 });
    await expect(service.pasangkan(ownerGg, notif.id, { purchase: 'INV-UNTAR-1' })).rejects.toMatchObject({ status: 404 });
    await expect(service.pasangkan(managerUntar, notif.id, { purchase: 'INV-UNTAR-3' })).rejects.toMatchObject({ status: 422 });
    await expect(service.pasangkan(managerUntar, notif.id, { purchase: 'INV-GG-1' })).rejects.toMatchObject({ status: 422 });
    expect(await service.pasangkan(managerUntar, notif.id, { purchase: 'INV-UNTAR-2' })).toMatchObject({ status: 'cocok', purchaseId: id(62) });
    expect(notif.dicocokkanOleh).toBe('Rina Owner');
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_notification.matched' }));
    await service.bukaLagi(managerUntar, notif.id);
    expect(notif).toMatchObject({ status: 'perlu_dicek', purchaseId: null });
    await service.tandaiBukanPenjualan(ownerUntar, notif.id);
    expect(notif.status).toBe('bukan_penjualan');
    await expect(service.tandaiBukanPenjualan(ownerUntar, notif.id)).rejects.toMatchObject({ status: 409 });
  });

  it('teks asli dihapus setelah 90 hari; nominal dan pasangannya tetap', async () => {
    const { db, service } = setup();
    const { token } = await service.hubungkanHp(ownerUntar, { branchId: UNTAR });
    await kirim(service, token, { text: MASUK_BCA('10,000.00') });
    db.notifikasiBank.rows[0].createdAt = new Date(sekarang - 91 * 86_400_000);
    await kirim(service, token, { text: MASUK_BCA('20,000.00'), postedAt: sekarang + 5 });
    expect(db.notifikasiBank.rows[0]).toMatchObject({ teks: null, judul: null, nominalRp: 10_000 });
    expect(db.notifikasiBank.rows[1].teks).toContain('20,000.00');
  });
});
