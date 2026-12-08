import { expect, test, type Browser, type Page } from '@playwright/test';
import { prisma } from './db-helper';

/**
 * Teman dan chat member di stack nyata (MySQL + API + web), dua member dalam dua browser terpisah:
 * Maya dan Cindy check-in di kelas yang sama 2 hari lalu (Green Garden). Maya menyalakan
 * "Tampilkan saya", mengajak Cindy; Cindy menerima; saling kirim pesan; Cindy melaporkan Maya;
 * Manager Green Garden melihat laporan dan menandainya selesai. Layar dibandingkan dengan database.
 *
 * Butuh seed minimal (akun maya, cindy, manager.gg; cabang Green Garden; paket; jenis kelas) dan
 * kelima tabel fitur teman.
 */

const GG = 'a1000000-0000-4000-8000-000000000001';
const STUDIO_GG = '00000000-0000-4000-8000-000000000010';
const GROUP = 'c1000000-0000-4000-8000-000000000001';
const PAKET = '20000000-0000-4000-8000-000000000001';
const SLOT = 'e2e00000-0000-4000-8000-0000000000c1';
const PASSWORD = 'ridho123';
const BASE_URL = process.env.DD_PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:32120';
const EMAIL = { maya: 'customer.maya@dailydose.test', cindy: 'cindyedelene@gmail.com', manager: 'manager.gg@dailydose.test' };
const VERSI_SYARAT = '2026-12-06';

let id: { maya: string; cindy: string };

async function bersihkan(ids: string[]) {
  await prisma.laporanMember.deleteMany({ where: { OR: [{ pelaporId: { in: ids } }, { dilaporId: { in: ids } }] } });
  await prisma.pesanMember.deleteMany({ where: { OR: [{ pengirimId: { in: ids } }, { penerimaId: { in: ids } }] } });
  await prisma.blokirMember.deleteMany({ where: { OR: [{ pemblokirId: { in: ids } }, { diblokirId: { in: ids } }] } });
  await prisma.pertemanan.deleteMany({ where: { OR: [{ pengajakId: { in: ids } }, { diajakId: { in: ids } }] } });
  await prisma.sosialMember.deleteMany({ where: { userId: { in: ids } } });
  await prisma.preferensiBahasa.deleteMany({ where: { userId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids }, eventKey: { startsWith: 'teman.' } } });
  await prisma.kehadiranPelanggan.deleteMany({ where: { booking: { classSlotId: SLOT } } });
  await prisma.pemesananKelas.deleteMany({ where: { classSlotId: SLOT } });
  await prisma.slotKelas.deleteMany({ where: { id: SLOT } });
}

async function masuk(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // Tampilan tetap bahasa Indonesia (cookie mengalahkan bahasa akun); bahasa akun dipakai untuk notifikasi.
  await context.addCookies([{ name: 'dd_bahasa', value: 'id', url: BASE_URL }]);
  const page = await context.newPage();
  await page.goto('/sign-in');
  await page.getByLabel(/Email, username, atau WhatsApp/i).fill(email);
  await page.getByLabel(/^Password/i).fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });
  return page;
}

test.describe('Teman dan chat member', () => {
  test.beforeAll(async () => {
    const users: Array<{ id: string; email: string }> = await prisma.user.findMany({
      where: { email: { in: [EMAIL.maya, EMAIL.cindy] } },
      select: { id: true, email: true },
    });
    id = { maya: users.find((u) => u.email === EMAIL.maya)!.id, cindy: users.find((u) => u.email === EMAIL.cindy)!.id };
    await bersihkan([id.maya, id.cindy]);
    const mulai = new Date(Date.now() - 2 * 86_400_000);
    await prisma.slotKelas.create({
      data: { id: SLOT, branchId: GG, studioId: STUDIO_GG, classTypeId: GROUP, startAt: mulai, endAt: new Date(mulai.getTime() + 3_600_000), capacity: 10, status: 'COMPLETED' },
    });
    for (const [nama, userId] of Object.entries(id)) {
      const cp = await prisma.paketPelanggan.create({
        data: { userId, packageId: PAKET, totalSessions: 10, remainingSessions: 9, validUntil: new Date(Date.now() + 30 * 86_400_000) },
      });
      const booking = await prisma.pemesananKelas.create({
        data: { bookingNumber: `E2E-TEMAN-${nama}-${Date.now()}`, classSlotId: SLOT, userId, customerPackageId: cp.id, status: 'ATTENDED' },
      });
      await prisma.kehadiranPelanggan.create({ data: { bookingId: booking.id } });
      if (!(await prisma.persetujuanSyarat.findFirst({ where: { userId, jenis: 'DAFTAR', versi: VERSI_SYARAT } })))
        await prisma.persetujuanSyarat.create({ data: { id: crypto.randomUUID(), userId, jenis: 'DAFTAR', versi: VERSI_SYARAT } });
    }
    // Cindy sudah menyalakan "Tampilkan saya"; Maya menyalakannya lewat layar.
    await prisma.sosialMember.create({ data: { userId: id.cindy, tampil: true } });
    await prisma.preferensiBahasa.create({ data: { userId: id.cindy, bahasa: 'zh' } });
  });

  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test('ajak, terima, chat, laporkan, Manager menangani: layar = database', async ({ browser }) => {
    const maya = await masuk(browser, EMAIL.maya);
    await maya.goto('/account/teman');
    const sw = maya.getByRole('switch', { name: /Tampilkan saya ke member lain/ });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(maya.getByText(/Nyalakan .*Tampilkan saya ke member lain/)).toBeVisible();
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect((await prisma.sosialMember.findUnique({ where: { userId: id.maya } }))?.tampil).toBe(true);

    const daftar = maya.getByRole('list', { name: 'Member sekelas' });
    const barisCindy = daftar.getByRole('listitem').filter({ hasText: 'Cindy' });
    await expect(barisCindy).toContainText('Group Class');
    // Tidak ada nomor HP atau email member lain di layar.
    await expect(maya.locator('body')).not.toContainText(EMAIL.cindy);
    await barisCindy.getByRole('button', { name: /Ajak berteman/ }).click();
    await expect(maya.getByText(/Ajakan terkirim ke /)).toBeVisible();
    await expect(barisCindy).toContainText('Menunggu');
    await maya.screenshot({ path: 'test-results/teman-sekelas-390.png', fullPage: true });
    const ajakan = await prisma.pertemanan.findFirstOrThrow({ where: { pengajakId: id.maya, diajakId: id.cindy } });
    expect(ajakan).toMatchObject({ status: 'PENDING', branchId: GG, classSlotId: SLOT });
    // Notifikasi ke Cindy (bahasa akun Mandarin) ditulis dalam bahasa Mandarin.
    const notifCindy = await prisma.notification.findFirstOrThrow({ where: { userId: id.cindy, eventKey: { startsWith: 'teman.ajakan:' } } });
    expect(notifCindy.title).toBe('好友邀请');
    expect(notifCindy.message).toMatch(/^Maya.* 在 .* 课后向您发送了好友邀请。$/);

    // Cindy menerima dari tab Ajakan; badge menu Teman menghitung ajakan masuk.
    const cindy = await masuk(browser, EMAIL.cindy);
    await cindy.goto('/account/teman?tab=ajakan');
    await expect(cindy.getByRole('tab', { name: /Ajakan/ })).toHaveAttribute('aria-selected', 'true');
    await cindy.getByRole('button', { name: 'Terima' }).click();
    await expect(cindy.getByText(/Anda sekarang berteman dengan /)).toBeVisible();
    expect((await prisma.pertemanan.findUniqueOrThrow({ where: { id: ajakan.id } })).status).toBe('ACCEPTED');
    // Maya belum memilih bahasa akun: notifikasinya tetap bahasa Indonesia.
    const notifMaya = await prisma.notification.findFirstOrThrow({ where: { userId: id.maya, eventKey: `teman.diterima:${ajakan.id}` } });
    expect(notifMaya.title).toBe('Ajakan diterima');
    expect(notifMaya.message).toMatch(/menerima ajakan berteman Anda\. Sekarang Anda bisa saling kirim pesan\.$/);

    // Maya membuka chat dari tab Teman dan mengirim pesan dengan Enter.
    await maya.goto('/account/teman?tab=teman');
    await maya.getByRole('link', { name: /Cindy/ }).click();
    await maya.waitForURL(`**/account/teman/${id.cindy}`);
    const kotak = maya.getByLabel(/Tulis pesan untuk/);
    await kotak.fill('Halo Cindy, besok ikut kelas jam 7?');
    await kotak.press('Enter');
    await expect(maya.getByText('Halo Cindy, besok ikut kelas jam 7?')).toBeVisible();
    await expect(kotak).toHaveValue('');

    // Cindy melihat 1 pesan belum dibaca, membuka chat (menandai dibaca), membalas.
    await cindy.goto('/account/teman?tab=teman');
    await expect(cindy.getByLabel('1 pesan belum dibaca')).toBeVisible();
    await cindy.getByRole('link', { name: /Maya/ }).click();
    // Pratinjau pesan juga tampil di daftar; tunggu layar chat benar-benar terbuka.
    await cindy.waitForURL(`**/account/teman/${id.maya}`);
    await expect(cindy.getByRole('list').getByText('Halo Cindy, besok ikut kelas jam 7?')).toBeVisible();
    await expect(cindy.getByLabel(/Tulis pesan untuk/)).toBeVisible();
    const db1 = await prisma.pesanMember.findFirstOrThrow({ where: { pengirimId: id.maya, penerimaId: id.cindy } });
    expect(db1.dibacaPada).not.toBeNull();
    await cindy.getByLabel(/Tulis pesan untuk/).fill('Iya, sampai besok');
    await cindy.getByRole('button', { name: 'Kirim' }).click();
    await expect(cindy.getByText('Iya, sampai besok')).toBeVisible();
    // Maya melihat balasan lewat pembaruan otomatis (tiap 5 detik) dan "Dibaca" di pesannya.
    await expect(maya.getByText('Iya, sampai besok')).toBeVisible({ timeout: 12_000 });
    await expect(maya.getByText(/· Dibaca/)).toBeVisible();
    await maya.screenshot({ path: 'test-results/teman-chat-390.png' });
    expect(await prisma.pesanMember.count({ where: { OR: [{ pengirimId: id.maya, penerimaId: id.cindy }, { pengirimId: id.cindy, penerimaId: id.maya }] } })).toBe(2);

    // Cindy melaporkan Maya: wajib alasan; setelah lapor otomatis diblokir dan kembali ke daftar teman.
    await cindy.getByRole('button', { name: 'Pilihan percakapan' }).click();
    await cindy.getByRole('menuitem', { name: 'Laporkan ke manajemen' }).click();
    const dialog = cindy.getByRole('dialog');
    await dialog.getByLabel(/Apa yang terjadi/).fill('Uji alur laporan member (Playwright)');
    await dialog.getByRole('button', { name: 'Kirim laporan' }).click();
    await cindy.waitForURL('**/account/teman?tab=teman');
    const laporan = await prisma.laporanMember.findFirstOrThrow({ where: { pelaporId: id.cindy, dilaporId: id.maya } });
    expect(laporan).toMatchObject({ status: 'OPEN', branchId: GG, alasan: 'Uji alur laporan member (Playwright)' });
    expect((laporan.pesanTerakhir as unknown[]).length).toBe(2);
    expect(await prisma.blokirMember.count({ where: { pemblokirId: id.cindy, diblokirId: id.maya } })).toBe(1);
    expect(await prisma.pertemanan.count({ where: { OR: [{ pengajakId: id.maya, diajakId: id.cindy }, { pengajakId: id.cindy, diajakId: id.maya }] } })).toBe(0);
    await cindy.getByRole('button', { name: /Lihat member yang diblokir \(1\)/ }).click();
    await expect(cindy.getByText(/Maya/)).toBeVisible();

    // Maya tidak lagi melihat Cindy di daftar sekelas maupun teman.
    await maya.goto('/account/teman?tab=sekelas');
    await expect(maya.getByText(/Belum ada member lain dari kelas Anda/)).toBeVisible();
    const tolak = await maya.request.post(`/api/v1/me/social/messages/${id.cindy}`, { data: { isi: 'halo?' } });
    expect(tolak.status()).toBe(404);

    // Manager Green Garden: notifikasi dan halaman Laporan member.
    expect(await prisma.notification.count({ where: { eventKey: `laporan-member:${laporan.id}` } })).toBeGreaterThanOrEqual(1);
    const manager = await masuk(browser, EMAIL.manager);
    await manager.setViewportSize({ width: 1280, height: 900 });
    await manager.goto('/workspace/laporan-member');
    const kartu = manager.getByRole('listitem').filter({ hasText: 'Uji alur laporan member (Playwright)' });
    await expect(kartu).toBeVisible();
    await kartu.getByText(/Pesan terakhir \(2\)/).click();
    await expect(kartu.getByText('Halo Cindy, besok ikut kelas jam 7?')).toBeVisible();
    await kartu.getByRole('button', { name: 'Tandai selesai' }).click();
    const d2 = manager.getByRole('dialog');
    await d2.getByLabel(/Catatan tindakan/).fill('Uji Playwright: kedua member dihubungi');
    await d2.getByRole('button', { name: 'Simpan dan tandai selesai' }).click();
    await expect(manager.getByText(/ditandai selesai/)).toBeVisible();
    const selesai = await prisma.laporanMember.findUniqueOrThrow({ where: { id: laporan.id } });
    expect(selesai).toMatchObject({ status: 'HANDLED', catatan: 'Uji Playwright: kedua member dihubungi' });
    await manager.screenshot({ path: 'test-results/teman-laporan-member.png', fullPage: true });

    // Member tidak bisa membuka halaman/endpoint laporan staf.
    const dilarang = await maya.request.get('/api/v1/member-reports');
    expect(dilarang.status()).toBe(403);
  });
});
