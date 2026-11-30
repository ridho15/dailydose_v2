import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { prisma } from './db-helper';

/**
 * "Ingat saya" selalu aktif dan foto profil, di stack nyata (MySQL + API + web):
 * 1. Setelah login, cookie sesi dan refresh punya masa berlaku (bukan cookie sesi browser), jadi
 *    tetap ada setelah browser ditutup; konteks browser baru dengan cookie yang sama tetap masuk.
 * 2. Token akses dibuat kedaluwarsa di database: halaman tetap terbuka karena apiFetch/`/me`
 *    memperpanjang sesi lewat cookie refresh.
 * 3. Unggah foto muka dari Profil: tersimpan, tampil di header; staf melihatnya di detail member;
 *    member lain ditolak.
 * 4. Logout setelah token akses kedaluwarsa tetap berhasil dan mencabut refresh token.
 */

const EMAIL = { maya: 'customer.maya@dailydose.test', cindy: 'cindyedelene@gmail.com', manager: 'manager.gg@dailydose.test' };
const PASSWORD = 'ridho123';
const VERSI_SYARAT = '2026-11-25';
const HARI = 86_400_000;

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const i = y * (w * 3 + 1) + 1 + x * 3;
      raw[i] = 40;
      raw[i + 1] = 110 + ((x + y) % 60);
      raw[i + 2] = 70;
    }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function masuk(page: import('@playwright/test').Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel(/Email, username, atau WhatsApp/i).fill(email);
  await page.getByLabel(/^Password/i).fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('/sign-in'), { timeout: 20_000 });
}

test.describe('Ingat saya dan foto profil', () => {
  let mayaId = '';

  test.beforeAll(async () => {
    const users: Array<{ id: string; email: string }> = await prisma.user.findMany({
      where: { email: { in: [EMAIL.maya, EMAIL.cindy] } },
      select: { id: true, email: true },
    });
    for (const u of users)
      if (!(await prisma.persetujuanSyarat.findFirst({ where: { userId: u.id, jenis: 'DAFTAR', versi: VERSI_SYARAT } })))
        await prisma.persetujuanSyarat.create({ data: { id: crypto.randomUUID(), userId: u.id, jenis: 'DAFTAR', versi: VERSI_SYARAT } });
    mayaId = users.find((u) => u.email === EMAIL.maya)!.id;
    await prisma.profilPengguna.updateMany({ where: { userId: mayaId }, data: { avatarUrl: null } });
  });

  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test('cookie permanen, perpanjangan otomatis, foto profil, logout', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await masuk(page, EMAIL.maya);

    // 1. Cookie bertahan sekitar 30 hari (AUTH_REFRESH_TTL_SECONDS), bukan cookie sesi (-1).
    const cookies = await ctx.cookies();
    for (const nama of ['dd_session', 'dd_refresh']) {
      const c = cookies.find((x) => x.name === nama)!;
      expect(c, nama).toBeTruthy();
      expect(c.httpOnly).toBe(true);
      expect(c.expires * 1000).toBeGreaterThan(Date.now() + 29 * HARI);
    }
    // "Tutup lalu buka browser": konteks baru hanya membawa cookie yang punya masa berlaku.
    const disimpan = await ctx.storageState();
    await ctx.close();
    const ctx2 = await browser.newContext({
      viewport: { width: 390, height: 844 },
      storageState: { cookies: disimpan.cookies.filter((c) => c.expires > 0), origins: [] },
    });
    const page2 = await ctx2.newPage();
    await page2.goto('/account/profile');
    await expect(page2.getByRole('heading', { name: 'Profil Saya' })).toBeVisible();
    expect(page2.url()).not.toContain('/sign-in');

    // 2. Token akses kedaluwarsa (mis. HP tidak dibuka seharian), dua tab dibuka bersamaan: masing-masing
    //    memperpanjang sesi dengan refresh token yang sama; keduanya tetap masuk (tidak dianggap pencurian).
    await prisma.userSession.updateMany({ where: { userId: mayaId, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const page3 = await ctx2.newPage();
    await Promise.all([page2.goto('/account/teman'), page3.goto('/account/packages')]);
    await expect(page2.getByRole('heading', { name: 'Teman' })).toBeVisible();
    await expect(page3.getByRole('heading', { level: 1 })).toBeVisible();
    expect(page2.url()).not.toContain('/sign-in');
    expect(page3.url()).not.toContain('/sign-in');
    expect(await prisma.userSession.count({ where: { userId: mayaId, revocationReason: 'REFRESH_REUSE_DETECTED' } })).toBe(0);
    await page3.close();

    // 3. Unggah foto muka dari Profil; tampil di halaman dan header.
    await page2.goto('/account/profile');
    await page2.getByLabel('Pilih foto profil dari galeri').setInputFiles({ name: 'muka.png', mimeType: 'image/png', buffer: png(240, 240) });
    await expect(page2.getByText('Foto profil tersimpan.')).toBeVisible();
    const foto = page2.getByRole('img', { name: /^Foto profil / });
    await expect(foto).toBeVisible();
    await expect.poll(() => foto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(240);
    const header = page2.getByRole('button', { name: /Menu profil/ }).locator('img');
    await expect.poll(() => header.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(240);
    // Ukuran tampil di header (bukan hanya gambar termuat): bulat 32 x 32 piksel.
    const kotak = await header.boundingBox();
    expect(Math.round(kotak!.width)).toBe(32);
    expect(Math.round(kotak!.height)).toBe(32);
    const kunci = (await prisma.profilPengguna.findUniqueOrThrow({ where: { userId: mayaId } })).avatarUrl!;
    expect(kunci).toMatch(new RegExp(`^profile-photos/${mayaId}/[0-9a-f-]{36}\\.png$`));
    // Foto profil tidak mengubah status verifikasi selfie.
    expect((await prisma.profilPengguna.findUniqueOrThrow({ where: { userId: mayaId } })).selfieUrl ?? null).toBeNull();
    await page2.screenshot({ path: 'test-results/foto-profil-390.png' });

    // Member lain tidak bisa membuka foto Maya; staf (Manager) bisa, dan melihatnya di detail member.
    const cindy = await (await browser.newContext()).newPage();
    await masuk(cindy, EMAIL.cindy);
    expect((await cindy.request.get(`/api/v1/users/${mayaId}/profile-photo`)).status()).toBe(403);
    const manager = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await masuk(manager, EMAIL.manager);
    const lihat = await manager.request.get(`/api/v1/users/${mayaId}/profile-photo`);
    expect(lihat.status()).toBe(200);
    expect(lihat.headers()['cache-control']).toContain('no-store');
    expect(lihat.headers()['content-type']).toBe('image/png');
    await manager.goto(`/customers/${mayaId}`);
    const fotoStaf = manager.getByRole('img', { name: /^Foto profil / });
    await expect.poll(() => fotoStaf.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(240);

    // 4. Logout setelah token akses kedaluwarsa: berhasil, cookie dihapus, refresh token dicabut.
    await prisma.userSession.updateMany({ where: { userId: mayaId, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const refreshLama = (await ctx2.cookies()).find((c) => c.name === 'dd_refresh')!.value;
    const keluar = await page2.request.post('/api/v1/auth/logout');
    expect(keluar.status()).toBe(204);
    expect((await ctx2.cookies()).filter((c) => c.name.startsWith('dd_'))).toEqual([]);
    const pakaiUlang = await page2.request.post('/api/v1/auth/refresh', { headers: { cookie: `dd_refresh=${refreshLama}` } });
    expect(pakaiUlang.status()).toBe(401);
    await page2.goto('/account/profile');
    await page2.waitForURL('**/sign-in**');
  });
});
