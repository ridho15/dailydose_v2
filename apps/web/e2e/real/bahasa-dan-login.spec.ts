import { expect, test } from '@playwright/test';
import { prisma } from './db-helper';

/**
 * Stack nyata (MySQL + API + web):
 * 1. Bahasa: bawaan Indonesia; tombol bahasa terlihat di header beranda publik, halaman login, dan
 *    header member; ganti ke 中文 atau EN kapan saja; pilihan bertahan setelah muat ulang dan login.
 * 2. Login: member diingat (cookie bermasa berlaku), staf (Manager) tidak (cookie sesi browser).
 */

const PASSWORD = 'ridho123';
const VERSI_SYARAT = '2026-12-06';
const HARI = 86_400_000;

test.describe('Bahasa tampilan dan aturan ingat login', () => {
  test.beforeAll(async () => {
    const maya = await prisma.user.findFirstOrThrow({ where: { email: 'customer.maya@dailydose.test' } });
    if (!(await prisma.persetujuanSyarat.findFirst({ where: { userId: maya.id, jenis: 'DAFTAR', versi: VERSI_SYARAT } })))
      await prisma.persetujuanSyarat.create({ data: { id: crypto.randomUUID(), userId: maya.id, jenis: 'DAFTAR', versi: VERSI_SYARAT } });
  });
  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test('bahasa: bawaan Indonesia, ganti kapan saja, tersimpan', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/');
    const pilih = page.getByRole('combobox', { name: /Language/ }).first();
    await expect(pilih).toBeVisible();
    await expect(pilih).toHaveValue('id');
    await expect(page.getByRole('heading', { name: /Ruang kecil untuk/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('id');

    await pilih.selectOption('zh');
    await expect(page.getByRole('heading', { name: /一个小小的空间/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-Hans');
    await page.screenshot({ path: 'test-results/bahasa-beranda-zh-390.png' });
    await page.reload();
    await expect(page.getByRole('heading', { name: /一个小小的空间/ })).toBeVisible();

    // Halaman login mengikuti pilihan dan juga punya tombol bahasa.
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: '登录 Daily Dose' })).toBeVisible();
    await page.getByRole('combobox', { name: /Language/ }).selectOption('id');
    await expect(page.getByRole('heading', { name: 'Masuk ke Daily Dose' })).toBeVisible();
    await page.getByLabel(/Email, username, atau WhatsApp/i).fill('customer.maya@dailydose.test');
    await page.getByLabel(/^Password/i).fill(PASSWORD);
    await page.getByRole('button', { name: 'Masuk', exact: true }).click();
    await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });

    // Header member: ganti ke English, navigasi bawah ikut berganti; tetap setelah muat ulang.
    await page.goto('/account/teman');
    const nav = page.getByRole('navigation', { name: 'Navigasi Bawah Mobile' });
    await expect(nav.getByRole('link', { name: /Teman/ })).toBeVisible();
    await page.getByRole('combobox', { name: /Language/ }).first().selectOption('en');
    const navEn = page.getByRole('navigation', { name: 'Bottom navigation' });
    await expect(navEn.getByRole('link', { name: /Friends/ })).toBeVisible();
    await expect(navEn.getByRole('link', { name: /Home/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Friends', level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Friends', level: 1 })).toBeVisible();
    await page.screenshot({ path: 'test-results/bahasa-teman-en-390.png' });
    await ctx.close();
  });

  test('bahasa akun tersimpan di database dan ikut ke perangkat lain setelah login', async ({ browser }) => {
    const maya = await prisma.user.findFirstOrThrow({ where: { email: 'customer.maya@dailydose.test' } });
    await prisma.preferensiBahasa.deleteMany({ where: { userId: maya.id } });
    const masuk = async (ctx: Awaited<ReturnType<typeof browser.newContext>>) => {
      const page = await ctx.newPage();
      await page.goto('/sign-in');
      await page.getByLabel(/Email, username, atau WhatsApp/i).fill('customer.maya@dailydose.test');
      await page.getByLabel(/^Password/i).fill(PASSWORD);
      await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });
      return page;
    };

    // Perangkat 1: login dalam bahasa Indonesia, lalu ganti ke Mandarin.
    const hp = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p1 = await masuk(hp);
    await p1.goto('/account/teman');
    await p1.getByRole('combobox', { name: /Language/ }).first().selectOption('zh');
    await expect(p1.getByRole('heading', { name: '好友', level: 1 })).toBeVisible();
    await expect
      .poll(async () => (await prisma.preferensiBahasa.findUnique({ where: { userId: maya.id } }))?.bahasa, { timeout: 10_000 })
      .toBe('zh');

    // Perangkat 2: tanpa cookie bahasa; halaman login masih Indonesia, setelah login ikut bahasa akun.
    const laptop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p2 = await masuk(laptop);
    await p2.goto('/account/teman');
    await expect(p2.getByRole('heading', { name: '好友', level: 1 })).toBeVisible();
    expect((await laptop.cookies()).find((c) => c.name === 'dd_bahasa')?.value).toBe('zh');
    await p2.screenshot({ path: 'test-results/bahasa-akun-zh-1280.png' });

    await prisma.preferensiBahasa.deleteMany({ where: { userId: maya.id } });
    await Promise.all([hp.close(), laptop.close()]);
  });

  test('member diingat; Manager wajib login lagi (cookie sesi browser)', async ({ browser }) => {
    const masuk = async (email: string) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/sign-in');
      await page.getByLabel(/Email, username, atau WhatsApp/i).fill(email);
      await page.getByLabel(/^Password/i).fill(PASSWORD);
      await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });
      return ctx;
    };
    const member = await masuk('customer.maya@dailydose.test');
    for (const c of (await member.cookies()).filter((x) => x.name === 'dd_session' || x.name === 'dd_refresh'))
      expect(c.expires * 1000, c.name).toBeGreaterThan(Date.now() + 29 * HARI);

    const manager = await masuk('manager.gg@dailydose.test');
    const kue = (await manager.cookies()).filter((x) => x.name === 'dd_session' || x.name === 'dd_refresh');
    expect(kue.map((c) => c.name).sort()).toEqual(['dd_refresh', 'dd_session']);
    // -1 = cookie sesi: hilang saat browser ditutup.
    for (const c of kue) expect(c.expires, c.name).toBe(-1);
    // "Tutup browser lalu buka lagi": hanya cookie bermasa berlaku yang tersisa, Manager harus login.
    const state = await manager.storageState();
    const ulang = await browser.newContext({ storageState: { cookies: state.cookies.filter((c) => c.expires > 0), origins: [] } });
    const halaman = await ulang.newPage();
    await halaman.goto('/workspace');
    await halaman.waitForURL('**/sign-in**');
    await Promise.all([member.close(), manager.close(), ulang.close()]);
  });
});
