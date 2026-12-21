import { createHash, createHmac } from 'node:crypto';
import { PolicyService } from '../identity/policy.service';
import { bukaRahasia, digestDoku, invoiceDoku, kunciDoku, sandiRahasia, tandaTanganDoku, waktuDoku } from './doku';
import { DokuService, PELAKU_DOKU } from './doku.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UNTAR = id(4);
const GG = id(1);
const MEMBER = id(300);
const PURCHASE = id(60);
const NOTIFY = '/api/v1/payments/doku/notify';
const SECRET_UNTAR = 'SK-untar-rahasia-123';
const SECRET_GG = 'SK-gg-rahasia-456';

const superOwner = { sessionId: 's1', userId: id(100), roles: [{ role: 'SUPER_OWNER', branchId: null }], capabilities: ['branch:all', 'branch:own'], branchIds: [] } as never;
const adminUntar = { sessionId: 's2', userId: id(101), roles: [{ role: 'ADMIN', branchId: UNTAR }], capabilities: ['master:read'], branchIds: [UNTAR] } as never;
const member = (userId = MEMBER) => ({ sessionId: 's3', userId, roles: [{ role: 'CUSTOMER', branchId: null }], capabilities: [], branchIds: [] }) as never;

beforeAll(() => {
  process.env.DOKU_KEY = 'kunci-uji-doku-minimal-32-karakter-abcdef';
  process.env.PUBLIC_WEB_BASE_URL = 'https://dailydose.test';
  delete process.env.DOKU_API_BASE_URL;
});

function setup(opts: { purchase?: Record<string, unknown>; transaksi?: Array<Record<string, unknown>> } = {}) {
  const kunci = kunciDoku()!;
  const cabang = [
    { branchId: UNTAR, clientId: 'BRN-UNTAR-01', secretSandi: sandiRahasia(SECRET_UNTAR, kunci), lingkungan: 'SANDBOX', aktif: true, updatedAt: new Date() },
    { branchId: GG, clientId: 'BRN-GG-01', secretSandi: sandiRahasia(SECRET_GG, kunci), lingkungan: 'SANDBOX', aktif: true, updatedAt: new Date() },
  ];
  const purchase: Record<string, any> = {
    id: PURCHASE,
    userId: MEMBER,
    branchId: UNTAR,
    packageId: id(40),
    invoiceNumber: 'INV/2026/0001',
    totalAmountRp: 1_500_123,
    status: 'PENDING',
    paymentExpiresAt: new Date(Date.now() + 3 * 3_600_000),
    package: { name: 'Reformer 8x' },
    user: { displayName: 'Ayu', email: 'ayu@example.com', phone: '0812-3456-789' },
    ...opts.purchase,
  };
  const transaksi: Array<Record<string, any>> = (opts.transaksi ?? []).map((t) => ({ ...t }));
  const db: any = {
    cabang: { findUnique: jest.fn(async ({ where }: any) => (where.id === UNTAR || where.id === GG ? { id: where.id } : null)) },
    dokuCabang: {
      findUnique: jest.fn(async ({ where }: any) => cabang.find((c) => c.branchId === where.branchId) ?? null),
      findMany: jest.fn(async ({ where }: any) => cabang.filter((c) => c.clientId === where.clientId)),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const ada = cabang.find((c) => c.branchId === where.branchId);
        if (ada) Object.assign(ada, update);
        else cabang.push({ ...create, updatedAt: new Date() });
      }),
    },
    dokuTransaksi: {
      findFirst: jest.fn(async ({ where }: any) => [...transaksi].reverse().find((t) => t.purchaseId === where.purchaseId) ?? null),
      findUnique: jest.fn(async ({ where }: any) => transaksi.find((t) => t.invoiceNumber === where.invoiceNumber) ?? null),
      count: jest.fn(async ({ where }: any) => transaksi.filter((t) => t.purchaseId === where.purchaseId).length),
      create: jest.fn(async ({ data }: any) => {
        const row = { ...data, createdAt: new Date(), channel: null, dicekAt: null };
        transaksi.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(transaksi.find((t) => t.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const cocok = transaksi.filter(
          (t) => t.id === where.id && (typeof where.status === 'string' ? t.status === where.status : where.status.in.includes(t.status)),
        );
        cocok.forEach((t) => Object.assign(t, data));
        return { count: cocok.length };
      }),
    },
    pembelian: {
      findUnique: jest.fn(async () => purchase),
      update: jest.fn(async ({ data }: any) => Object.assign(purchase, data)),
    },
  };
  const review = { decide: jest.fn(async () => ({ status: 200, body: {}, replay: false })) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new DokuService(db, new PolicyService(), review as never, audit as never);
  return { service, db, review, audit, cabang, transaksi, purchase };
}

/** Notifikasi seperti dikirim DOKU: tanda tangan dihitung terpisah dari kode produksi (rumus pustaka resmi DOKU). */
function notifikasi(body: Record<string, unknown>, clientId = 'BRN-UNTAR-01', secret = SECRET_UNTAR) {
  const badan = Buffer.from(JSON.stringify(body));
  const requestId = 'req-1';
  const timestamp = '2026-12-21T08:00:00Z';
  const digest = createHash('sha256').update(badan).digest('base64');
  const komponen = `Client-Id:${clientId}\nRequest-Id:${requestId}\nRequest-Timestamp:${timestamp}\nRequest-Target:${NOTIFY}\nDigest:${digest}`;
  const signature = `HMACSHA256=${createHmac('sha256', secret).update(komponen).digest('base64')}`;
  return { headers: { 'client-id': clientId, 'request-id': requestId, 'request-timestamp': timestamp, signature }, badan };
}

const menunggu = (extra: Record<string, unknown> = {}) => ({
  id: id(900),
  purchaseId: PURCHASE,
  branchId: UNTAR,
  invoiceNumber: 'INV20260001-D1',
  amountRp: 1_500_123,
  status: 'MENUNGGU',
  paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/abc',
  kedaluwarsaAt: new Date(Date.now() + 30 * 60_000),
  channel: null,
  dicekAt: null,
  createdAt: new Date(),
  ...extra,
});
const sukses = (extra: Record<string, unknown> = {}) => ({
  order: { invoice_number: 'INV20260001-D1', amount: 1_500_123 },
  transaction: { status: 'SUCCESS', date: '2026-12-21T08:00:00Z' },
  channel: { id: 'QRIS' },
  ...extra,
});

describe('tanda tangan DOKU', () => {
  it('sama dengan rumus pustaka resmi DOKU (komponen baris baru, Digest base64 SHA-256, HMACSHA256=)', () => {
    const badan = '{"order":{"amount":10000}}';
    const diharapkan = createHmac('sha256', 'rahasia')
      .update(`Client-Id:C1\nRequest-Id:R1\nRequest-Timestamp:2026-12-21T08:00:00Z\nRequest-Target:/checkout/v1/payment\nDigest:${createHash('sha256').update(badan).digest('base64')}`)
      .digest('base64');
    expect(tandaTanganDoku({ clientId: 'C1', requestId: 'R1', timestamp: '2026-12-21T08:00:00Z', target: '/checkout/v1/payment', secret: 'rahasia', badan })).toBe(`HMACSHA256=${diharapkan}`);
    expect(digestDoku(badan)).toBe(createHash('sha256').update(badan).digest('base64'));
    expect(waktuDoku(new Date('2026-12-21T08:00:00.123Z'))).toBe('2026-12-21T08:00:00Z');
  });

  it('invoice DOKU hanya huruf, angka, tanda hubung, maksimal 64 karakter', () => {
    expect(invoiceDoku('INV/2026/0001', 2)).toBe('INV20260001-D2');
    expect(invoiceDoku('x'.repeat(100), 3).length).toBeLessThanOrEqual(64);
  });
});

describe('setelan DOKU per cabang', () => {
  it('hanya Super Owner yang bisa mengubah; Secret Key disimpan terenkripsi dan tidak pernah dikembalikan', async () => {
    const { service, cabang, audit } = setup();
    await expect(service.ubahSetelan(adminUntar, UNTAR, { clientId: 'BRN-X-1', secretKey: 'SK-baru-123', lingkungan: 'SANDBOX', aktif: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const hasil = await service.ubahSetelan(superOwner, UNTAR, { clientId: 'BRN-UNTAR-02', secretKey: 'SK-baru-123', lingkungan: 'PRODUCTION', aktif: true });
    expect(hasil).toMatchObject({ clientId: 'BRN-UNTAR-02', lingkungan: 'PRODUCTION', aktif: true, adaSecret: true });
    expect(JSON.stringify(hasil)).not.toContain('SK-baru-123');
    const row = cabang.find((c) => c.branchId === UNTAR)!;
    expect(row.secretSandi).not.toContain('SK-baru-123');
    expect(bukaRahasia(row.secretSandi, kunciDoku()!)).toBe('SK-baru-123');
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('SK-baru-123');
  });

  it('Secret Key kosong mempertahankan yang lama; input salah ditolak dengan field yang jelas', async () => {
    const { service, cabang } = setup();
    const lama = cabang[0]!.secretSandi;
    await service.ubahSetelan(superOwner, UNTAR, { clientId: 'BRN-UNTAR-01', secretKey: '', lingkungan: 'SANDBOX', aktif: false });
    expect(cabang[0]!.secretSandi).toBe(lama);
    await expect(service.ubahSetelan(superOwner, UNTAR, { clientId: 'a b', lingkungan: 'LIVE', aktif: 'ya' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: expect.arrayContaining([expect.objectContaining({ field: 'clientId' }), expect.objectContaining({ field: 'lingkungan' }), expect.objectContaining({ field: 'aktif' })]),
    });
  });
});

describe('member membayar lewat DOKU', () => {
  afterEach(() => jest.restoreAllMocks());

  it('membuat sesi DOKU bertanda tangan dengan akun PT cabang pesanan dan nominal pesanan', async () => {
    const { service, transaksi } = setup();
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ response: { payment: { url: 'https://sandbox.doku.com/checkout-link-v2/xyz' } } }), { status: 200 }),
    );
    const hasil = await service.buatPembayaran(member(), PURCHASE);
    expect(hasil).toMatchObject({ status: 'MENUNGGU', paymentUrl: 'https://sandbox.doku.com/checkout-link-v2/xyz', amountRp: 1_500_123 });
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://api-sandbox.doku.com/checkout/v1/payment');
    const headers = init.headers as Record<string, string>;
    expect(headers['Client-Id']).toBe('BRN-UNTAR-01');
    expect(headers.Signature).toBe(
      tandaTanganDoku({ clientId: 'BRN-UNTAR-01', requestId: headers['Request-Id']!, timestamp: headers['Request-Timestamp']!, target: '/checkout/v1/payment', secret: SECRET_UNTAR, badan: init.body as string }),
    );
    const badan = JSON.parse(init.body as string);
    expect(badan.order).toMatchObject({ amount: 1_500_123, invoice_number: 'INV20260001-D1', callback_url: `https://dailydose.test/orders/${PURCHASE}` });
    expect(badan.payment.payment_method_types).toContain('QRIS');
    expect(badan.payment.payment_due_date).toBe(60);
    expect(transaksi).toHaveLength(1);

    // Klik "Bayar" lagi selama sesi masih berlaku: tidak membuat sesi DOKU kedua.
    await service.buatPembayaran(member(), PURCHASE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('pesanan orang lain 404, pesanan bukan PENDING 409, cabang tanpa DOKU 409, sisa waktu < 5 menit 409', async () => {
    const lain = setup();
    await expect(lain.service.buatPembayaran(member(id(301)), PURCHASE)).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    await expect(setup({ purchase: { status: 'WAITING_VERIFICATION' } }).service.buatPembayaran(member(), PURCHASE)).rejects.toMatchObject({ code: 'PURCHASE_NOT_PAYABLE' });
    const mati = setup();
    mati.cabang[0]!.aktif = false;
    await expect(mati.service.buatPembayaran(member(), PURCHASE)).rejects.toMatchObject({ code: 'DOKU_NOT_ENABLED' });
    await expect(setup({ purchase: { paymentExpiresAt: new Date(Date.now() + 4 * 60_000) } }).service.buatPembayaran(member(), PURCHASE)).rejects.toMatchObject({ code: 'PAYMENT_WINDOW_TOO_SHORT' });
  });

  it('notifikasi terlewat: status dicek langsung ke DOKU; respons tanpa nominal tetap melunasi, nominal beda tidak', async () => {
    const lama = new Date(Date.now() - 60_000);
    const tanpaNominal = setup({ transaksi: [menunggu({ dicekAt: lama })] });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ order: { invoice_number: 'INV20260001-D1' }, transaction: { status: 'SUCCESS' }, channel: { id: 'VIRTUAL_ACCOUNT_BCA' } }), { status: 200 }),
    );
    await tanpaNominal.service.statusPesanan(member(), PURCHASE);
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://api-sandbox.doku.com/orders/v1/status/INV20260001-D1');
    expect(init.method).toBe('GET');
    expect(tanpaNominal.transaksi[0]).toMatchObject({ status: 'LUNAS', channel: 'VIRTUAL_ACCOUNT_BCA' });
    expect(tanpaNominal.review.decide).toHaveBeenCalledTimes(1);

    const beda = setup({ transaksi: [menunggu({ dicekAt: lama })] });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ order: { invoice_number: 'INV20260001-D1', amount: 1000 }, transaction: { status: 'SUCCESS' } }), { status: 200 }));
    await beda.service.statusPesanan(member(), PURCHASE);
    expect(beda.transaksi[0]!.status).toBe('NOMINAL_BEDA');
    expect(beda.review.decide).not.toHaveBeenCalled();
  });

  it('galat DOKU menjadi 502 tanpa membuat transaksi', async () => {
    const { service, transaksi } = setup();
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { message: 'invalid' } }), { status: 400 }));
    await expect(service.buatPembayaran(member(), PURCHASE)).rejects.toMatchObject({ code: 'DOKU_REQUEST_FAILED', status: 502 });
    expect(transaksi).toHaveLength(0);
  });
});

describe('notifikasi DOKU', () => {
  it('tanda tangan sah: transaksi lunas dan pesanan disetujui otomatis lewat jalur verifikasi', async () => {
    const { service, review, transaksi, purchase } = setup({ transaksi: [menunggu()] });
    const { headers, badan } = notifikasi(sukses());
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'LUNAS' });
    expect(review.decide).toHaveBeenCalledWith(PELAKU_DOKU, PURCHASE, 'APPROVED', expect.objectContaining({ reasonCode: 'PAYMENT_VERIFIED' }), 'doku:INV20260001-D1', 'doku:INV20260001-D1');
    expect(transaksi[0]).toMatchObject({ status: 'LUNAS', channel: 'QRIS' });
    expect(purchase.paymentMethod).toBe('QRIS');
  });

  it('notifikasi ulang tidak memproses dua kali', async () => {
    const { service, review } = setup({ transaksi: [menunggu()] });
    const { headers, badan } = notifikasi(sukses());
    await service.terimaNotifikasi(headers, NOTIFY, badan);
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'SUDAH_DIPROSES' });
    expect(review.decide).toHaveBeenCalledTimes(1);
  });

  it('tanda tangan salah, badan diubah, atau jalur lain: 401 dan tidak ada yang disetujui', async () => {
    const { service, review } = setup({ transaksi: [menunggu()] });
    const palsu = notifikasi(sukses(), 'BRN-UNTAR-01', 'tebakan-secret');
    await expect(service.terimaNotifikasi(palsu.headers, NOTIFY, palsu.badan)).resolves.toMatchObject({ http: 401 });
    const asli = notifikasi(sukses());
    const diubah = Buffer.from(asli.badan.toString().replace('1500123', '1'));
    await expect(service.terimaNotifikasi(asli.headers, NOTIFY, diubah)).resolves.toMatchObject({ http: 401 });
    await expect(service.terimaNotifikasi(asli.headers, '/api/v1/lain', asli.badan)).resolves.toMatchObject({ http: 401 });
    await expect(service.terimaNotifikasi({ ...asli.headers, signature: undefined }, NOTIFY, asli.badan)).resolves.toMatchObject({ http: 401 });
    expect(review.decide).not.toHaveBeenCalled();
  });

  it('akun PT cabang lain tidak bisa melunasi invoice cabang Untar', async () => {
    const { service, review, transaksi } = setup({ transaksi: [menunggu()] });
    const { headers, badan } = notifikasi(sukses(), 'BRN-GG-01', SECRET_GG);
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'INVOICE_TIDAK_DIKENAL' });
    expect(review.decide).not.toHaveBeenCalled();
    expect(transaksi[0]!.status).toBe('MENUNGGU');
  });

  it('nominal beda tidak mengaktifkan paket', async () => {
    const { service, review, transaksi, audit } = setup({ transaksi: [menunggu()] });
    const { headers, badan } = notifikasi(sukses({ order: { invoice_number: 'INV20260001-D1', amount: 1000 } }));
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'NOMINAL_BEDA' });
    expect(review.decide).not.toHaveBeenCalled();
    expect(transaksi[0]!.status).toBe('NOMINAL_BEDA');
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'payment.doku_amount_mismatch' }));
  });

  it('uang masuk setelah pesanan kedaluwarsa: tidak diaktifkan diam-diam, dicatat untuk ditinjau', async () => {
    const { service, review, transaksi, audit } = setup({ transaksi: [menunggu()], purchase: { status: 'EXPIRED' } });
    const { headers, badan } = notifikasi(sukses());
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'LUNAS_TERLAMBAT' });
    expect(review.decide).not.toHaveBeenCalled();
    expect(transaksi[0]!.status).toBe('LUNAS_TERLAMBAT');
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'payment.doku_paid_needs_review' }));
  });

  it('persetujuan gagal: transaksi kembali MENUNGGU supaya notifikasi ulang DOKU memprosesnya', async () => {
    const { service, review, transaksi } = setup({ transaksi: [menunggu()] });
    review.decide.mockRejectedValueOnce(new Error('database sibuk'));
    const { headers, badan } = notifikasi(sukses());
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).rejects.toThrow('database sibuk');
    expect(transaksi[0]!.status).toBe('MENUNGGU');
    await expect(service.terimaNotifikasi(headers, NOTIFY, badan)).resolves.toEqual({ http: 200, hasil: 'LUNAS' });
  });
});
