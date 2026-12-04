import { deflateSync } from 'node:zlib';
import { FotoProfilService, versiFoto } from './foto-profil.service';
import { PolicyService } from './policy.service';
import { statusSelfie } from './verifikasi-selfie';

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
/** PNG asli w x h (abu-abu) supaya validator gambar KYC benar-benar dijalankan. */
function png(w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 0x80);
  for (let y = 0; y < h; y += 1) raw[y * (w + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const member = (userId: string) => ({ sessionId: 's', userId, capabilities: ['customer:self'], branchIds: [], roles: [{ role: 'CUSTOMER', branchId: null }] }) as never;
const admin = { sessionId: 's', userId: 'adm', capabilities: ['customer:read'], branchIds: ['gg'], roles: [{ role: 'ADMIN', branchId: 'gg' }] } as never;

function setup() {
  const profil = new Map<string, { avatarUrl: string | null; selfieUrl: string | null }>();
  const berkas = new Map<string, Buffer>();
  const db = {
    profilPengguna: {
      findUnique: jest.fn(async ({ where }: { where: { userId: string } }) => profil.get(where.userId) ?? null),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const ada = profil.get(where.userId);
        profil.set(where.userId, ada ? { ...ada, ...update } : { selfieUrl: null, ...create });
      }),
      update: jest.fn(async ({ where, data }: any) => profil.set(where.userId, { ...profil.get(where.userId)!, ...data })),
    },
  };
  const storage = {
    put: jest.fn(async ({ key, content }: { key: string; content: Buffer }) => void berkas.set(key, content)),
    delete: jest.fn(async (key: string) => void berkas.delete(key)),
    read: jest.fn(async (key: string) => berkas.get(key)),
  };
  const audit = { catat: jest.fn(async () => undefined) };
  const service = new FotoProfilService(db as never, new PolicyService(), storage as never, audit as never);
  return { service, profil, berkas, storage, audit };
}

const unggah = (buffer: Buffer, mimetype = 'image/png') => ({ buffer, mimetype, originalname: 'muka.png', size: buffer.length });

describe('Foto profil', () => {
  it('menyimpan foto muka ke penyimpanan privat, mengganti yang lama, dan tidak mengubah status verifikasi selfie', async () => {
    const { service, profil, berkas, audit } = setup();
    const r1 = await service.simpan(member('u1'), unggah(png(200, 200)));
    const kunci1 = profil.get('u1')!.avatarUrl!;
    expect(kunci1).toMatch(/^profile-photos\/u1\/[0-9a-f-]{36}\.png$/);
    expect(r1.fotoProfil).toBe(versiFoto(kunci1));
    expect(r1.fotoProfil).not.toContain('profile-photos');
    expect(statusSelfie(profil.get('u1') as never)).toBe('ACTION_REQUIRED');

    await service.simpan(member('u1'), unggah(png(320, 400)));
    const kunci2 = profil.get('u1')!.avatarUrl!;
    expect(kunci2).not.toBe(kunci1);
    expect([...berkas.keys()]).toEqual([kunci2]);
    expect(audit.catat).toHaveBeenCalledWith(null, expect.objectContaining({ action: 'profile.photo_updated', objectId: 'u1' }));
  });

  it('menolak berkas bukan gambar, gambar terlalu kecil, jenis palsu, dan tanpa berkas (422)', async () => {
    const { service, berkas } = setup();
    for (const b of [
      unggah(Buffer.from('%PDF-1.4 bukan gambar'), 'image/png'),
      unggah(png(100, 100)),
      unggah(png(200, 200), 'image/jpeg'),
    ])
      await expect(service.simpan(member('u1'), b)).rejects.toMatchObject({ response: 'PHOTO_REJECTED', status: 422 });
    await expect(service.simpan(member('u1'), undefined)).rejects.toMatchObject({ response: 'PHOTO_REQUIRED' });
    expect(berkas.size).toBe(0);
  });

  it('dilihat pemiliknya dan staf; member lain ditolak; hapus membersihkan berkas', async () => {
    const { service, berkas } = setup();
    await service.simpan(member('00000000-0000-4000-8000-000000000001'), unggah(png(200, 200)));
    const pemilik = '00000000-0000-4000-8000-000000000001';
    expect((await service.baca(member(pemilik), pemilik)).mimeType).toBe('image/png');
    expect((await service.baca(admin, pemilik)).mimeType).toBe('image/png');
    await expect(service.baca(member('00000000-0000-4000-8000-000000000002'), pemilik)).rejects.toMatchObject({ response: 'FORBIDDEN' });
    await expect(service.baca(admin, 'bukan-id')).rejects.toMatchObject({ status: 404 });

    expect(await service.hapus(member(pemilik))).toEqual({ fotoProfil: null });
    expect(berkas.size).toBe(0);
    await expect(service.baca(member(pemilik), pemilik)).rejects.toMatchObject({ status: 404 });
  });

  it('kolom avatarUrl lama yang bukan kunci foto profil (mis. URL lama) diabaikan', async () => {
    const { service, profil } = setup();
    profil.set('00000000-0000-4000-8000-000000000003', { avatarUrl: 'https://contoh.test/a.png', selfieUrl: null });
    await expect(service.baca(admin, '00000000-0000-4000-8000-000000000003')).rejects.toMatchObject({ status: 404 });
  });
});
