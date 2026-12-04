import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { encryptEnvelope } from '@dailydose/notification-core';
import { EmailNotificationService } from '../email/email-notification.service';
import { IdentityService } from '../identity/identity.service';
import { ApiProblem } from '../identity/security';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { keteranganQr } from '../notifications/kirim-qr.service';
import { PesanOtomatisMemberService } from '../notifications/pesan-otomatis-member.service';
import { teksTemplateBahasa } from '../notifications/notification-template.registry';
import { bahasaPengguna, teks, terjemahkanServer } from './bahasa';
import { BahasaAkunService } from './bahasa-akun.service';
import { renderEmailBahasa, variabelDetailEmail } from './email-bahasa';

const tabelBelumAda = () => new Prisma.PrismaClientKnownRequestError('tabel', { code: 'P2021', clientVersion: 'x' });

/** db tiruan dengan pilihan bahasa per userId; tanpa $queryRawUnsafe, jadi tabel dianggap ada. */
const preferensi = (peta: Record<string, string>) => ({
  findUnique: jest.fn(async ({ where }: { where: { userId: string } }) =>
    peta[where.userId] ? { bahasa: peta[where.userId] } : null,
  ),
  upsert: jest.fn(async () => ({})),
});

const principal = { userId: 'u-1' } as never;

describe('PUT/GET me/language (BahasaAkunService)', () => {
  it('menolak nilai selain id/en/zh dengan 422', async () => {
    const service = new BahasaAkunService({ preferensiBahasa: preferensi({}) } as never);
    for (const body of [{ bahasa: 'fr' }, { bahasa: 'EN' }, {}, null, { bahasa: 1 }]) {
      const galat = await service.simpan(principal, body).catch((e: unknown) => e);
      expect(galat).toBeInstanceOf(ApiProblem);
      expect((galat as ApiProblem).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect((galat as ApiProblem).details).toEqual([{ field: 'bahasa', issue: 'Pilih salah satu: id, en, zh' }]);
    }
  });

  it('menyimpan pilihan untuk akun sendiri lalu membacanya kembali', async () => {
    const model = preferensi({ 'u-1': 'zh' });
    const service = new BahasaAkunService({ preferensiBahasa: model } as never);
    await expect(service.simpan(principal, { bahasa: 'en' })).resolves.toEqual({ bahasa: 'en', tersimpan: true });
    expect(model.upsert).toHaveBeenCalledWith({
      where: { userId: 'u-1' },
      create: { userId: 'u-1', bahasa: 'en' },
      update: { bahasa: 'en' },
    });
    await expect(service.baca(principal)).resolves.toEqual({ bahasa: 'zh' });
  });

  it('tabel preferensi_bahasa belum ada: GET null, PUT tidak galat (tersimpan: false)', async () => {
    const model = {
      findUnique: jest.fn().mockRejectedValue(tabelBelumAda()),
      upsert: jest.fn().mockRejectedValue(tabelBelumAda()),
    };
    const service = new BahasaAkunService({ preferensiBahasa: model } as never);
    await expect(service.baca(principal)).resolves.toEqual({ bahasa: null });
    await expect(service.simpan(principal, { bahasa: 'zh' })).resolves.toEqual({ bahasa: 'zh', tersimpan: false });

    const tanpaModel = new BahasaAkunService({} as never);
    await expect(tanpaModel.baca(principal)).resolves.toEqual({ bahasa: null });
    await expect(tanpaModel.simpan(principal, { bahasa: 'en' })).resolves.toEqual({ bahasa: 'en', tersimpan: false });
  });

  it('bahasaPengguna: bawaan id untuk tanpa pilihan, nilai rusak, tabel belum ada, atau db tiruan', async () => {
    const db = { preferensiBahasa: preferensi({ a: 'en', b: 'xx' }) };
    await expect(bahasaPengguna(db, 'a')).resolves.toBe('en');
    await expect(bahasaPengguna(db, 'b')).resolves.toBe('id');
    await expect(bahasaPengguna(db, 'c')).resolves.toBe('id');
    await expect(bahasaPengguna(db, null)).resolves.toBe('id');
    await expect(bahasaPengguna({}, 'a')).resolves.toBe('id');
    await expect(
      bahasaPengguna({ preferensiBahasa: { findUnique: jest.fn().mockRejectedValue(tabelBelumAda()) } }, 'a'),
    ).resolves.toBe('id');
  });
});

describe('Sesi /me memuat bahasa akun', () => {
  const buat = (preferensiBahasa?: unknown) => {
    const db = {
      user: {
        findUnique: jest.fn(async () => ({
          id: 'u-1',
          displayName: 'Rina',
          username: 'rina',
          role: 'ADMIN',
          status: 'ACTIVE',
          preferredBranchId: null,
          ownedBranches: [],
        })),
      },
      cabang: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) },
      ...(preferensiBahasa ? { preferensiBahasa } : {}),
    };
    const policy = { resolveAccess: () => ({ branchIds: [], capabilities: [] }) };
    return new IdentityService(db as never, policy as never, {} as never, {} as never, {} as never);
  };
  const sesi = { userId: 'u-1', sessionExpiresAt: new Date('2026-12-01T00:00:00Z') } as never;

  it('bahasa tersimpan ikut di payload sesi', async () => {
    await expect(buat(preferensi({ 'u-1': 'zh' })).meForSession(sesi)).resolves.toMatchObject({ bahasa: 'zh' });
  });

  it('null bila belum memilih atau tabelnya belum ada', async () => {
    await expect(buat(preferensi({})).meForSession(sesi)).resolves.toMatchObject({ bahasa: null });
    await expect(
      buat({ findUnique: jest.fn().mockRejectedValue(tabelBelumAda()) }).meForSession(sesi),
    ).resolves.toMatchObject({ bahasa: null });
    await expect(buat().meForSession(sesi)).resolves.toMatchObject({ bahasa: null });
  });
});

describe('Notifikasi aplikasi diterjemahkan ke bahasa penerima', () => {
  const buatDb = () => {
    const tersimpan: Array<{ userId: string; title: string; message: string; eventKey: string }> = [];
    return {
      tersimpan,
      db: {
        preferensiBahasa: preferensi({ en: 'en', zh: 'zh' }),
        user: { findMany: jest.fn(async () => [{ id: 'id' }, { id: 'en' }, { id: 'zh' }]) },
        notification: { create: jest.fn(async ({ data }: { data: (typeof tersimpan)[number] }) => tersimpan.push(data)) },
      },
    };
  };
  const pesan = teks('Kelas "{kelas}" di {cabang} pada {waktu} berhasil dipesan.', {
    kelas: 'Reformer',
    cabang: 'Green Garden',
    waktu: '1 Des 2026 07.00',
  });

  it('writeForUser: en dan zh diterjemahkan, id sama persis dengan teks lama', async () => {
    const { db, tersimpan } = buatDb();
    const writer = new NotificationWriterService(db as never);
    for (const userId of ['id', 'en', 'zh'])
      await writer.writeForUser(db as never, {
        userId,
        eventKey: 'booking.created:b1',
        category: 'BOOKING',
        tone: 'SUCCESS',
        title: teks('Booking Berhasil'),
        message: pesan,
      });
    expect(tersimpan.map((n) => [n.userId, n.title, n.message, n.eventKey])).toEqual([
      ['id', 'Booking Berhasil', 'Kelas "Reformer" di Green Garden pada 1 Des 2026 07.00 berhasil dipesan.', 'booking.created:b1'],
      ['en', 'Booking Confirmed', '"Reformer" at Green Garden on 1 Des 2026 07.00 has been booked.', 'booking.created:b1'],
      ['zh', '预约成功', '已成功预约 1 Des 2026 07.00 在 Green Garden 的课程“Reformer”。', 'booking.created:b1'],
    ]);
  });

  it('writeForUsersInBranch: siaran diterjemahkan per penerima, eventKey tidak berubah', async () => {
    const { db, tersimpan } = buatDb();
    await new NotificationWriterService(db as never).writeForUsersInBranch(db as never, {
      branchId: 'gg',
      roles: ['ADMIN'],
      eventKey: 'payment.proof.uploaded:p1:x',
      category: 'PAYMENT',
      tone: 'INFO',
      title: teks('Bukti Pembayaran Baru'),
      message: teks('Bukti transfer baru diunggah untuk pesanan #{pesanan}. Silakan verifikasi.', { pesanan: 'abcd1234' }),
    });
    expect(tersimpan.map((n) => [n.eventKey, n.title])).toEqual([
      ['payment.proof.uploaded:p1:x:id', 'Bukti Pembayaran Baru'],
      ['payment.proof.uploaded:p1:x:en', 'New Payment Proof'],
      ['payment.proof.uploaded:p1:x:zh', '新的付款凭证'],
    ]);
    expect(tersimpan[0]!.message).toBe('Bukti transfer baru diunggah untuk pesanan #abcd1234. Silakan verifikasi.');
  });
});

describe('WhatsApp diterjemahkan ke bahasa penerima', () => {
  const NOW = new Date('2026-11-30T03:00:00.000Z');

  it('pesan akun baru: en/zh untuk akun yang memilihnya, Indonesia untuk lainnya', async () => {
    const db = {
      preferensiBahasa: preferensi({ 'u-en': 'en', 'u-zh': 'zh' }),
      user: {
        findMany: jest.fn(async () => [
          { id: 'u-id', displayName: 'Sinta Dewi', phone: '+628111', preferredBranchId: 'gg' },
          { id: 'u-en', displayName: 'John Smith', phone: '+628112', preferredBranchId: 'gg' },
          { id: 'u-zh', displayName: 'Li Wei', phone: '+628113', preferredBranchId: 'gg' },
        ]),
      },
    };
    const wa = {
      bisaKirimNyata: jest.fn(async () => true),
      sendMessage: jest.fn(async () => ({ status: 'SENT' })),
    };
    const service = new PesanOtomatisMemberService(db as never, wa as never);
    await expect(service.akunTerdaftar(NOW)).resolves.toBe(3);
    const teksKirim = wa.sendMessage.mock.calls.map((c) => (c as unknown as [{ text: string }])[0].text);
    expect(teksKirim[0]).toBe(
      'Halo Kak Sinta\n\nAkun Daily Dose Pilates Kakak sudah terdaftar.\n\nMohon dibaca Syarat & Ketentuan paket di sini:\nhttps://dailydosepilates.com/terms\n\n' +
        'Dengan membalas "Saya setuju", membeli paket, atau mengikuti sesi setelah WhatsApp ini, Kakak dianggap telah menyetujui Syarat & Ketentuan tersebut 🙏\n\nTerima kasih!',
    );
    expect(teksKirim[1]).toMatch(/^Hi John\n\nYour Daily Dose Pilates account has been registered\./);
    expect(teksKirim[1]).toContain('https://dailydosepilates.com/terms');
    expect(teksKirim[2]).toMatch(/^Li，您好\n\n您的 Daily Dose Pilates 账户已注册成功。/);
  });

  it('keterangan QR dan template pengingat masa berlaku dalam tiga bahasa', () => {
    expect(keteranganQr('Asrida Putri', 'INSTRUCTOR')).toMatch(/^Halo Asrida, ini QR kehadiran mengajar/);
    expect(keteranganQr('Asrida Putri', 'INSTRUCTOR', 'en')).toMatch(/^Hi Asrida, this is your Daily Dose teaching attendance QR\./);
    expect(keteranganQr('Asrida Putri', 'CUSTOMER', 'zh')).toMatch(/^Asrida，您好，这是您的 Daily Dose 签到二维码。/);
    const nilai = { nama: 'Maya', paket: 'Paket 8 Sesi', berlaku_sampai: '30 September 2026', sisa_sesi: 3 };
    expect(teksTemplateBahasa('en', 'WA_REMINDER_EXPIRY_H1', nilai)).toContain('Your *Paket 8 Sesi* expires *TOMORROW* (*30 September 2026*) with *3 sessions* left.');
    expect(teksTemplateBahasa('zh', 'WA_REMINDER_EXPIRY_H7', nilai)).toContain('有效期还剩 *7 天*');
  });
});

describe('Email diterjemahkan ke bahasa penerima', () => {
  const KUNCI = Buffer.alloc(32, 7).toString('base64');

  const kirim = async (userId: string | null, to: string) => {
    const baris = {
      id: 'e-1',
      templateKey: 'AUTH_PASSWORD_RESET_V1',
      envelope: encryptEnvelope(
        {
          to,
          variables: {
            href: 'https://dailydosepilates.com/reset-password?token=x',
            detail: 'Tautan berlaku selama 15 menit dan hanya dapat digunakan sekali.',
          },
        },
        KUNCI,
      ),
      attemptCount: 1,
      maxAttempts: 3,
      expiresAt: null,
      userId,
    };
    const db = {
      emailDelivery: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUnique: jest.fn(async () => baris),
      },
      user: { findUnique: jest.fn(async ({ where }: { where: { email: string } }) => (where.email === 'zh@contoh.test' ? { id: 'u-zh' } : null)) },
      preferensiBahasa: preferensi({ 'u-en': 'en', 'u-zh': 'zh' }),
    };
    const sender = { send: jest.fn(async () => undefined) };
    const config = {
      value: { email: { deliveryEnabled: true, encryptionKey: KUNCI, maxAttempts: 3, rateLimitPerMinute: 0, rateLimitPerHour: 0 } },
    };
    const service = new EmailNotificationService(db as never, config as never, sender as never, {
      emailCopy: jest.fn(async () => ({})),
    } as never);
    await service.deliver('e-1');
    return (sender.send.mock.calls[0] as unknown as [{ subject: string; text: string; html: string }])[0];
  };

  it('reset password: en lewat userId, zh lewat alamat email pemilik akun, id untuk lainnya', async () => {
    const en = await kirim('u-en', 'en@contoh.test');
    expect(en.subject).toBe('Reset your Daily Dose Pilates password');
    expect(en.text).toBe(
      'We received a request to reset the password for your account.\n\nThis link is valid for 15 minutes and can only be used once.\n\n' +
        'Reset password: https://dailydosepilates.com/reset-password?token=x',
    );
    expect(en.html).toContain('Automated message from Daily Dose Pilates.');

    const zh = await kirim(null, 'zh@contoh.test');
    expect(zh.subject).toBe('重置您的 Daily Dose Pilates 密码');
    expect(zh.text).toContain('此链接有效期为 15 分钟，且只能使用一次。');
    expect(zh.html).toContain('>重置密码</a>');

    const id = await kirim(null, 'lain@contoh.test');
    expect(id.subject).toBe('Reset password Daily Dose Pilates');
    expect(id.text).toBe(
      'Kami menerima permintaan reset password untuk akun Anda.\n\nTautan berlaku selama 15 menit dan hanya dapat digunakan sekali.\n\n' +
        'Reset password: https://dailydosepilates.com/reset-password?token=x',
    );
  });

  it('detail dinamis (alasan penolakan) disimpan sebagai templat dan dirender per bahasa', () => {
    const variabel = {
      href: 'https://dailydosepilates.com/orders/1',
      ...variabelDetailEmail(teks('Alasan: {alasan}{catatan}', { alasan: teks('lihat aplikasi'), catatan: ' — buram' })),
    };
    expect(variabel.detail).toBe('Alasan: lihat aplikasi — buram');
    expect(renderEmailBahasa('id', 'ORDER_ACTION_REQUIRED_V1', variabel).text).toContain('Alasan: lihat aplikasi — buram');
    expect(renderEmailBahasa('en', 'ORDER_ACTION_REQUIRED_V1', variabel).text).toContain('Reason: see the app — buram');
    expect(renderEmailBahasa('zh', 'ORDER_ACTION_REQUIRED_V1', variabel).subject).toBe('付款需要修正');
  });
});

describe('terjemahkanServer', () => {
  it('teks yang belum ada di kamus tetap bahasa Indonesia; variabel tidak dievaluasi ulang', () => {
    expect(terjemahkanServer('en', 'Teks baru {x}', { x: '{y}' })).toBe('Teks baru {y}');
    expect(terjemahkanServer('id', 'Halo {nama}', { nama: teks('Member') })).toBe('Halo Member');
    expect(terjemahkanServer('zh', 'Halo {nama},\n\n{isi}\n\nRincian kelas ada di menu Payroll aplikasi Daily Dose. Terima kasih.', {
      nama: 'Budi',
      isi: teks('Honor sudah ditransfer'),
    })).toBe('Budi，您好：\n\n授课酬劳已转账\n\n课程明细请查看 Daily Dose 应用的 Payroll 菜单。谢谢。');
  });
});
