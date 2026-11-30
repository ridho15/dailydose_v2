import { expect, test, type Locator, type Page } from '@playwright/test';
import { prisma } from './db-helper';

/**
 * Honor ditransfer (30 November 2026) di stack nyata (MySQL + API + web):
 * catat transfer honor November bertanggal 30 Nov lewat Status pembayaran honor, lalu beranda Owner
 * November menunjukkan dana aktual dan kas payroll simpanan berkurang persis sebesar rincian per
 * cabang, laba tidak berubah. Angka layar = respons API = baca ulang database (QA-13..QA-16).
 *
 * Data uji milik spec ini sendiri: instruktur Devi mengajar satu kelas 1 jam di Green Garden
 * (Rp200.000/jam) dan satu di Orange Groves PIK 2 (Rp150.000/jam), keduanya check-in terverifikasi.
 * Butuh seed minimal (superowner@dailydose.test, cabang, studio, jenis kelas) dan tabel
 * pembayaran_honor + pembayaran_honor_cabang. Hanya berlaku bila hari ini (WIB) 30 November 2026,
 * karena tanggal transfer tidak boleh di masa depan dan bulan honor tidak boleh setelah bulan ini.
 */

const DEVI = '10000000-0000-4000-8000-000000000003';
const GG = 'a1000000-0000-4000-8000-000000000001';
const PIK2 = 'a1000000-0000-4000-8000-000000000005';
const GROUP = 'c1000000-0000-4000-8000-000000000001';
const SLOT_GG = 'e2e00000-0000-4000-8000-0000000000a1';
const SLOT_PIK2 = 'e2e00000-0000-4000-8000-0000000000a2';
const HONOR = { [GG]: 200_000, [PIK2]: 150_000 } as const;
const PERIODE = '2026-11';
const TANGGAL_TRANSFER = '2026-11-30';
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b00000000049454e44ae426082',
  'hex',
);

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;

type Angka = { branchId: string; branchName: string; profitRp: number; danaAktualRp: number; honorDitransferRp: number; payrollRp: number };
type Kas = { branchId: string; keluarPayrollRp: number; saldoAkhirRp: number; honorTerhutangRp: number };
type Ringkasan = { cabang: Angka[]; total: Omit<Angka, 'branchId' | 'branchName'>; kasPayroll: { cabang: Kas[] } };

async function bersihkan() {
  const bayar = await prisma.pembayaranHonor.findMany({ where: { instructorId: DEVI, periode: PERIODE }, select: { id: true } });
  await prisma.pembayaranHonorCabang.deleteMany({ where: { pembayaranHonorId: { in: bayar.map((b: { id: string }) => b.id) } } });
  await prisma.pembayaranHonor.deleteMany({ where: { instructorId: DEVI, periode: PERIODE } });
  await prisma.kehadiranInstruktur.deleteMany({ where: { classSlotId: { in: [SLOT_GG, SLOT_PIK2] } } });
  await prisma.slotKelas.deleteMany({ where: { id: { in: [SLOT_GG, SLOT_PIK2] } } });
}

async function masukSuperOwner(page: Page) {
  await page.goto('/sign-in');
  await page.getByLabel(/Email, username, or WhatsApp/i).fill('superowner@dailydose.test');
  await page.getByLabel(/^Password/i).fill('ridho123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });
}

/** Isi sel tabel berdasarkan judul kolom dan nama baris. */
async function sel(tabel: Locator, baris: string, kolom: string) {
  const judul = await tabel.getByRole('columnheader').allInnerTexts();
  const i = judul.findIndex((j) => j.trim() === kolom);
  expect(i, `kolom ${kolom}`).toBeGreaterThan(0);
  const tr = tabel.getByRole('row').filter({ has: tabel.page().getByRole('rowheader', { name: baris, exact: true }) });
  return tr.locator('th, td').nth(i);
}

test.describe('Honor ditransfer mengurangi dana aktual dan kas payroll, laba tetap', () => {
  test.beforeAll(async () => {
    await bersihkan();
    const studio = { [GG]: '00000000-0000-4000-8000-000000000010', [PIK2]: '00000000-0000-4000-8000-000000000020' };
    for (const [branchId, feePerJamRp] of Object.entries(HONOR)) {
      await prisma.instructorFee.deleteMany({ where: { instructorId: DEVI, branchId, classTypeId: GROUP } });
      await prisma.instructorFee.create({
        data: { instructorId: DEVI, branchId, classTypeId: GROUP, feePerJamRp, effectiveDate: new Date('2026-01-01') },
      });
    }
    for (const [id, branchId, hari] of [
      [SLOT_GG, GG, '10'],
      [SLOT_PIK2, PIK2, '12'],
    ] as const) {
      await prisma.slotKelas.create({
        data: {
          id,
          branchId,
          studioId: studio[branchId],
          classTypeId: GROUP,
          instructorId: DEVI,
          startAt: new Date(`2026-11-${hari}T02:00:00.000Z`),
          endAt: new Date(`2026-11-${hari}T03:00:00.000Z`),
          capacity: 10,
          status: 'COMPLETED',
        },
      });
      await prisma.kehadiranInstruktur.create({
        data: { classSlotId: id, instructorId: DEVI, checkedInAt: new Date(`2026-11-${hari}T01:50:00.000Z`) },
      });
    }
  });

  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test('catat transfer 30 Nov lalu beranda Owner November: layar = API = database', async ({ page }) => {
    test.skip(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()) !== TANGGAL_TRANSFER,
      'Skenario ini dirancang untuk dijalankan pada 30 November 2026 (WIB).',
    );
    await masukSuperOwner(page);
    const ambil = async () => {
      const r = await page.request.get(`/api/v1/finance/owner-month?period=${PERIODE}`);
      expect(r.status()).toBe(200);
      return (await r.json()) as Ringkasan;
    };
    const sebelum = await ambil();

    // Hitungan sistem sama dengan sumber independen (tarif x 1 jam per cabang).
    const status = await (await page.request.get(`/api/v1/instructor-payouts?period=${PERIODE}`)).json();
    const devi = status.baris.find((b: { instructorId: string }) => b.instructorId === DEVI);
    expect(devi).toMatchObject({ status: 'BELUM', honorRp: 350_000 });
    expect(devi.perCabang).toEqual(
      [
        { branchId: GG, jumlahRp: 200_000 },
        { branchId: PIK2, jumlahRp: 150_000 },
      ].sort((a, b) => a.branchId.localeCompare(b.branchId)),
    );

    // Catat lewat UI.
    await page.goto('/workspace/kas');
    const bagian = page.locator('section[aria-labelledby="bayar-honor-title"]');
    await bagian.getByLabel('Bulan honor').selectOption(PERIODE);
    const centang = bagian.getByRole('checkbox', { name: 'Bayar Devi' });
    await expect(centang).toBeChecked();
    for (const lain of await bagian.getByRole('checkbox', { checked: true }).all())
      if ((await lain.getAttribute('aria-label')) !== 'Bayar Devi') await lain.uncheck();
    await bagian.getByRole('button', { name: 'Catat transfer (1)' }).click();
    const dialog = page.getByRole('dialog');
    const tanggal = dialog.getByLabel(/Tanggal transfer/);
    await expect(tanggal).toHaveValue(TANGGAL_TRANSFER);
    // Klien menolak tanggal setelah hari ini sebelum mengirim apa pun.
    await tanggal.fill('2026-12-01');
    await dialog.getByLabel(/Bukti transfer/).setInputFiles({ name: 'bukti.png', mimeType: 'image/png', buffer: PNG });
    await dialog.getByRole('button', { name: 'Simpan dan beri tahu instruktur' }).click();
    await expect(dialog.getByText(/tidak boleh setelah hari ini/)).toBeVisible();
    await tanggal.fill(TANGGAL_TRANSFER);
    await dialog.getByRole('button', { name: 'Simpan dan beri tahu instruktur' }).click();
    await expect(page.getByText('1 instruktur tercatat sudah dibayar (Rp 350.000) dan sudah diberi tahu.')).toBeVisible();

    // Server menolak tanggal masa depan juga (422), tanpa menulis apa pun.
    const tolak = await page.request.post('/api/v1/instructor-payouts', {
      multipart: { period: PERIODE, instructorIds: DEVI, tanggalTransfer: '2026-12-01', bukti: { name: 'b.png', mimeType: 'image/png', buffer: PNG } },
    });
    expect(tolak.status()).toBe(422);

    // Database: satu baris pembayaran + dua rincian, jumlah rincian = jumlahRp, tanggal 30 Nov 12.00 WIB.
    const bayar = await prisma.pembayaranHonor.findMany({ where: { instructorId: DEVI, periode: PERIODE } });
    expect(bayar).toHaveLength(1);
    expect(bayar[0].jumlahRp).toBe(350_000);
    expect(bayar[0].dibayarPada.toISOString()).toBe('2026-11-30T05:00:00.000Z');
    const rincian: { branchId: string; jumlahRp: number; dibayarPada: Date }[] = await prisma.pembayaranHonorCabang.findMany({
      where: { pembayaranHonorId: bayar[0].id },
    });
    expect(rincian.reduce((s, r) => s + r.jumlahRp, 0)).toBe(bayar[0].jumlahRp);
    const dariDb = Object.fromEntries(rincian.map((r) => [r.branchId, r.jumlahRp]));
    expect(dariDb).toEqual(HONOR);

    // API: dana aktual dan kas turun persis sebesar rincian; laba sama persis.
    const sesudah = await ambil();
    for (const c of sesudah.cabang) {
      const a = sebelum.cabang.find((x) => x.branchId === c.branchId)!;
      const turun = dariDb[c.branchId] ?? 0;
      expect(c.profitRp).toBe(a.profitRp);
      expect(c.honorDitransferRp - a.honorDitransferRp).toBe(turun);
      expect(a.danaAktualRp - c.danaAktualRp).toBe(turun);
      const ka = sebelum.kasPayroll.cabang.find((x) => x.branchId === c.branchId)!;
      const kb = sesudah.kasPayroll.cabang.find((x) => x.branchId === c.branchId)!;
      expect(kb.keluarPayrollRp - ka.keluarPayrollRp).toBe(turun);
      expect(ka.saldoAkhirRp - kb.saldoAkhirRp).toBe(turun);
      expect(ka.honorTerhutangRp - kb.honorTerhutangRp).toBe(turun);
    }
    expect(sesudah.total.profitRp).toBe(sebelum.total.profitRp);

    // Layar: beranda Owner November = respons API.
    await page.goto('/workspace');
    await page.getByRole('button', { name: 'November 2026', exact: true }).click();
    const perCabang = page.locator('section[aria-labelledby="per-cabang-title"]').getByRole('table');
    const kas = page.locator('section[aria-labelledby="kas-payroll-title"]').getByRole('table');
    await expect(perCabang).toBeVisible();
    for (const id of [GG, PIK2]) {
      const c = sesudah.cabang.find((x) => x.branchId === id)!;
      const k = sesudah.kasPayroll.cabang.find((x) => x.branchId === id)!;
      await expect(await sel(perCabang, c.branchName, 'Laba')).toHaveText(rp(c.profitRp));
      await expect(await sel(perCabang, c.branchName, 'Dana aktual')).toContainText(rp(c.danaAktualRp));
      await expect(await sel(kas, c.branchName, 'Honor ditransfer')).toHaveText(rp(k.keluarPayrollRp));
      await expect(await sel(kas, c.branchName, 'Saldo akhir')).toHaveText(rp(k.saldoAkhirRp));
      await expect(await sel(kas, c.branchName, 'Honor terhutang belum ditransfer')).toHaveText(rp(k.honorTerhutangRp));
    }
    // Muat ulang: angka tetap sama (QA-13).
    await page.reload();
    await page.getByRole('button', { name: 'November 2026', exact: true }).click();
    const gg = sesudah.cabang.find((x) => x.branchId === GG)!;
    await expect(await sel(page.locator('section[aria-labelledby="per-cabang-title"]').getByRole('table'), gg.branchName, 'Dana aktual')).toContainText(
      rp(gg.danaAktualRp),
    );
    await page.screenshot({ path: 'test-results/honor-ditransfer-beranda-owner.png', fullPage: true });
  });
});
