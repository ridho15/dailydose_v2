import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../foundation/audit.service';
import type { SessionPrincipal } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { NotificationWriterService } from '../notifications/notification-writer.service';
import { SosialMemberService } from './sosial-member.service';

/**
 * Teman dan chat member di MySQL nyata. Data uji memakai namespace sendiri dan dihapus di akhir.
 *
 * Kelas K1 (Green, 2 hari lalu): Ani, Budi, Citra, Dedi (tersembunyi), Eka (staf ADMIN berperan pelanggan
 * tidak mungkin; Eka di sini INSTRUCTOR yang ikut kelas). Kelas K2 (Green, 8 hari lalu): Ani dan Fani.
 * Kelas K3 (Blue, 1 hari lalu): Gita saja (tidak sekelas dengan siapa pun).
 */
describe('teman dan chat member (MySQL)', () => {
  const db = new PrismaClient();
  const ns = `sos-${Date.now()}`;
  const now = new Date();
  const hariLalu = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const id = () => randomUUID();
  const green = id();
  const blue = id();
  const studioG = id();
  const studioB = id();
  const tipe = id();
  const paket = id();
  const u = { ani: id(), budi: id(), citra: id(), dedi: id(), eka: id(), fani: id(), gita: id(), manager: id(), managerBiru: id(), so: id(), admin: id() };
  const slot = { k1: id(), k2: id(), k3: id() };
  const notif = new NotificationWriterService(db as never);
  const service = new SosialMemberService(db as never, new PolicyService(), notif, new AuditService(db as never));

  const member = (userId: string): SessionPrincipal => ({
    sessionId: id(),
    userId,
    capabilities: ['customer:self'],
    branchIds: [],
    roles: [{ role: 'CUSTOMER', branchId: null }],
  });
  const manager = (userId: string, branchId: string): SessionPrincipal => ({
    sessionId: id(),
    userId,
    capabilities: ['member-report:manage'],
    branchIds: [branchId],
    roles: [{ role: 'MANAGER', branchId }],
  });
  const admin: SessionPrincipal = { sessionId: id(), userId: u.admin, capabilities: ['customer:read'], branchIds: [green], roles: [{ role: 'ADMIN', branchId: green }] };

  async function hadir(userId: string, classSlotId: string) {
    const cp = id();
    await db.paketPelanggan.create({ data: { id: cp, userId, packageId: paket, totalSessions: 10, remainingSessions: 9, validUntil: hariLalu(-30) } });
    const bookingId = id();
    await db.pemesananKelas.create({
      data: { id: bookingId, bookingNumber: `${ns}-${bookingId.slice(0, 8)}`, classSlotId, userId, customerPackageId: cp, status: 'ATTENDED' },
    });
    await db.kehadiranPelanggan.create({ data: { bookingId } });
  }

  beforeAll(async () => {
    await db.$connect();
    await db.cabang.createMany({
      data: [
        { id: green, code: `${ns}-g`, name: 'Green Uji', timezone: 'Asia/Jakarta' },
        { id: blue, code: `${ns}-b`, name: 'Blue Uji', timezone: 'Asia/Jakarta' },
      ],
    });
    await db.studio.createMany({
      data: [
        { id: studioG, branchId: green, code: `${ns}-sg`, name: 'Studio G' },
        { id: studioB, branchId: blue, code: `${ns}-sb`, name: 'Studio B' },
      ],
    });
    await db.jenisKelas.create({ data: { id: tipe, code: `${ns}-t`.slice(0, 32), name: 'Reformer Uji' } });
    await db.paket.create({ data: { id: paket, code: `${ns}-p`.slice(0, 32), name: 'Paket Uji', sessionCount: 10, validityDays: 30, priceRp: 100_000 } });
    const orang: Array<[string, string, string, string | null]> = [
      [u.ani, 'Ani Lestari', 'CUSTOMER', null],
      [u.budi, 'Budi Santoso', 'CUSTOMER', null],
      [u.citra, 'Citra', 'CUSTOMER', null],
      [u.dedi, 'Dedi Tersembunyi', 'CUSTOMER', null],
      [u.eka, 'Eka Instruktur', 'INSTRUCTOR', null],
      [u.fani, 'Fani Lama', 'CUSTOMER', null],
      [u.gita, 'Gita Biru', 'CUSTOMER', null],
      [u.manager, 'Manager Green', 'MANAGER', green],
      [u.managerBiru, 'Manager Blue', 'MANAGER', blue],
      [u.so, 'Super Owner Uji', 'SUPER_OWNER', null],
      [u.admin, 'Admin Green', 'ADMIN', green],
    ];
    await db.user.createMany({
      data: orang.map(([uid, nama, role, cabang], i) => ({
        id: uid,
        displayName: nama,
        role: role as never,
        email: `${ns}-${i}@uji.test`,
        phone: `+6281${String(Date.now()).slice(-8)}${i}`,
        preferredBranchId: cabang,
      })),
    });
    const kelas = (sid: string, studioId: string, branchId: string, mulai: Date) => ({
      id: sid,
      branchId,
      studioId,
      classTypeId: tipe,
      startAt: mulai,
      endAt: new Date(mulai.getTime() + 3_600_000),
      capacity: 10,
      status: 'COMPLETED' as never,
    });
    await db.slotKelas.createMany({
      data: [kelas(slot.k1, studioG, green, hariLalu(2)), kelas(slot.k2, studioG, green, hariLalu(8)), kelas(slot.k3, studioB, blue, hariLalu(1))],
    });
    for (const x of [u.ani, u.budi, u.citra, u.dedi, u.eka]) await hadir(x, slot.k1);
    for (const x of [u.ani, u.fani]) await hadir(x, slot.k2);
    await hadir(u.gita, slot.k3);
    for (const x of [u.ani, u.budi, u.citra, u.eka, u.fani, u.gita])
      await service.aturTampil(member(x), { tampil: true });
    // Dedi pernah menyalakan lalu mematikan: barisnya ada dengan tampil = false.
    await service.aturTampil(member(u.dedi), { tampil: true });
    await service.aturTampil(member(u.dedi), { tampil: false });
  });

  afterAll(async () => {
    const semua = Object.values(u);
    await db.laporanMember.deleteMany({ where: { OR: [{ pelaporId: { in: semua } }, { dilaporId: { in: semua } }] } });
    await db.pesanMember.deleteMany({ where: { pengirimId: { in: semua } } });
    await db.blokirMember.deleteMany({ where: { pemblokirId: { in: semua } } });
    await db.pertemanan.deleteMany({ where: { pengajakId: { in: semua } } });
    await db.sosialMember.deleteMany({ where: { userId: { in: semua } } });
    await db.notification.deleteMany({ where: { userId: { in: semua } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: semua } } });
    await db.kehadiranPelanggan.deleteMany({ where: { booking: { userId: { in: semua } } } });
    await db.pemesananKelas.deleteMany({ where: { userId: { in: semua } } });
    await db.paketPelanggan.deleteMany({ where: { userId: { in: semua } } });
    await db.slotKelas.deleteMany({ where: { id: { in: Object.values(slot) } } });
    await db.user.deleteMany({ where: { id: { in: semua } } });
    await db.paket.deleteMany({ where: { id: paket } });
    await db.jenisKelas.deleteMany({ where: { id: tipe } });
    await db.studio.deleteMany({ where: { id: { in: [studioG, studioB] } } });
    await db.cabang.deleteMany({ where: { id: { in: [green, blue] } } });
    await db.$disconnect();
  });

  it('1. hanya member sekelas (7 hari) yang menyalakan "tampilkan" yang terlihat; hanya nama, inisial, tahun', async () => {
    const r = await service.ringkasan(member(u.ani), now);
    expect(r.siap).toBe(true);
    expect(r.tampil).toBe(true);
    // Dedi tersembunyi, Eka staf, Fani sekelas 8 hari lalu, Gita kelas lain: tidak tampil.
    expect(r.sekelas.map((m) => m.nama)).toEqual(['Budi Santoso', 'Citra']);
    expect(Object.keys(r.sekelas[0]!).sort()).toEqual(['ajakanId', 'hubungan', 'id', 'inisial', 'kelasTerakhir', 'nama', 'tahunBergabung']);
    expect(r.sekelas[0]).toMatchObject({ inisial: 'BS', hubungan: 'BELUM', kelasTerakhir: { nama: 'Reformer Uji' } });
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/@uji\.test|\+6281|phone|email/);

    // Yang mematikan "tampilkan" tidak melihat siapa pun dan tidak bisa mengajak.
    const dedi = await service.ringkasan(member(u.dedi), now);
    expect(dedi.tampil).toBe(false);
    expect(dedi.sekelas).toEqual([]);
    await expect(service.ajak(member(u.dedi), u.ani, now)).rejects.toMatchObject({ response: 'SOCIAL_HIDDEN' });
    // Staf tidak bisa memakai rute member.
    await expect(service.ringkasan(admin, now)).rejects.toMatchObject({ response: 'FORBIDDEN' });
  });

  it('2. ajak, notifikasi, pesan ditolak sebelum berteman, terima, kirim, belum dibaca, buka chat menandai dibaca', async () => {
    const a = await service.ajak(member(u.ani), u.budi, now);
    expect(a.status).toBe('PENDING');
    expect(await db.notification.count({ where: { userId: u.budi, title: 'Ajakan berteman' } })).toBe(1);
    await expect(service.kirimPesan(member(u.ani), u.budi, { isi: 'Halo' }, now)).rejects.toMatchObject({ response: 'MESSAGE_NOT_FRIENDS', status: 422 });

    const budi = await service.ringkasan(member(u.budi), now);
    expect(budi.ajakanMasuk.map((x) => x.dari.nama)).toEqual(['Ani Lestari']);
    expect(budi.sekelas.find((m) => m.id === u.ani)).toMatchObject({ hubungan: 'AJAKAN_MASUK', ajakanId: a.id });
    expect((await service.ringkasan(member(u.ani), now)).sekelas.find((m) => m.id === u.budi)!.hubungan).toBe('MENUNGGU');

    await service.terima(member(u.budi), a.id, now);
    expect(await db.notification.count({ where: { userId: u.ani, title: 'Ajakan diterima' } })).toBe(1);

    await service.kirimPesan(member(u.ani), u.budi, { isi: '  Halo Budi, besok kelas lagi?  ' }, now);
    await service.kirimPesan(member(u.ani), u.budi, { isi: 'Jam 7 ya' }, new Date(now.getTime() + 1000));
    await expect(service.kirimPesan(member(u.ani), u.budi, { isi: '   ' }, now)).rejects.toMatchObject({ status: 422 });
    await expect(service.kirimPesan(member(u.ani), u.budi, { isi: 'x'.repeat(1001) }, now)).rejects.toMatchObject({ status: 422 });

    expect(await service.jumlahBaru(member(u.budi))).toEqual({ ajakan: 0, pesan: 2 });
    const rb = await service.ringkasan(member(u.budi), now);
    expect(rb.teman).toHaveLength(1);
    expect(rb.teman[0]).toMatchObject({ nama: 'Ani Lestari', belumDibaca: 2, pesanTerakhir: { isi: 'Jam 7 ya', dariSaya: false } });

    const chat = await service.percakapan(member(u.budi), u.ani, new Date(now.getTime() + 5000));
    expect(chat.bisaKirim).toBe(true);
    expect(chat.pesan.map((p) => p.isi)).toEqual(['Halo Budi, besok kelas lagi?', 'Jam 7 ya']);
    expect(await service.jumlahBaru(member(u.budi))).toEqual({ ajakan: 0, pesan: 0 });
    const sisiAni = await service.percakapan(member(u.ani), u.budi, now);
    expect(sisiAni.pesan.at(-1)!.dibacaPada).not.toBeNull();
    // Orang lain tidak bisa membaca percakapan yang bukan miliknya (404, tanpa riwayat).
    await expect(service.percakapan(member(u.citra), u.ani, now)).rejects.toMatchObject({ status: 404 });
  });

  it('3. tidak bisa mengajak yang tidak sekelas; penolakan tidak diberitahukan dan ajakan ulang diabaikan 30 hari', async () => {
    await expect(service.ajak(member(u.ani), u.fani, now)).rejects.toMatchObject({ response: 'FRIEND_NOT_CLASSMATE' });
    await expect(service.ajak(member(u.ani), u.gita, now)).rejects.toMatchObject({ response: 'FRIEND_NOT_CLASSMATE' });
    await expect(service.ajak(member(u.ani), u.dedi, now)).rejects.toMatchObject({ status: 404 });
    await expect(service.ajak(member(u.ani), u.eka, now)).rejects.toMatchObject({ status: 404 });

    const a = await service.ajak(member(u.citra), u.ani, now);
    const sebelum = await db.notification.count({ where: { userId: u.citra } });
    await service.tolak(member(u.ani), a.id, now);
    expect(await db.notification.count({ where: { userId: u.citra } })).toBe(sebelum);
    const citra = await service.ringkasan(member(u.citra), now);
    expect(citra.ajakanTerkirim.map((x) => x.ke.nama)).toEqual(['Ani Lestari']);
    expect(citra.sekelas.find((m) => m.id === u.ani)!.hubungan).toBe('MENUNGGU');

    const notifAni = await db.notification.count({ where: { userId: u.ani, title: 'Ajakan berteman' } });
    const ulang = await service.ajak(member(u.citra), u.ani, new Date(now.getTime() + 60_000));
    expect(ulang).toEqual({ id: a.id, status: 'PENDING' });
    expect(await db.notification.count({ where: { userId: u.ani, title: 'Ajakan berteman' } })).toBe(notifAni);
    expect((await service.ringkasan(member(u.ani), now)).ajakanMasuk).toEqual([]);

    // Membatalkan tidak melewati jeda: ajakan berikutnya masih diabaikan.
    await service.batal(member(u.citra), a.id, now);
    expect((await service.ringkasan(member(u.citra), now)).ajakanTerkirim).toEqual([]);
    await service.ajak(member(u.citra), u.ani, now);
    expect((await service.ringkasan(member(u.ani), now)).ajakanMasuk).toEqual([]);
  });

  it('4. saling mengajak langsung berteman; ajakan milik orang lain tidak bisa diterima (404); batas 30 ajakan per hari', async () => {
    const dariBudi = await service.ajak(member(u.budi), u.citra, now);
    await expect(service.terima(member(u.ani), dariBudi.id, now)).rejects.toMatchObject({ status: 404 });
    await expect(service.batal(member(u.ani), dariBudi.id, now)).rejects.toMatchObject({ status: 404 });
    const balas = await service.ajak(member(u.citra), u.budi, now);
    expect(balas).toEqual({ id: dariBudi.id, status: 'ACCEPTED' });
    await expect(service.ajak(member(u.budi), u.citra, now)).rejects.toMatchObject({ response: 'ALREADY_FRIENDS' });

    // 30 ajakan hari ini (baris tiruan ke id acak) membuat ajakan ke-31 ditolak.
    await db.pertemanan.createMany({
      data: Array.from({ length: 30 }, () => ({ id: id(), pengajakId: u.gita, diajakId: id(), status: 'PENDING', diajakPada: now })),
    });
    await hadir(u.budi, slot.k3);
    await expect(service.ajak(member(u.gita), u.budi, now)).rejects.toMatchObject({ response: 'FRIEND_LIMIT', status: 422 });
    await db.pertemanan.deleteMany({ where: { pengajakId: u.gita } });
  });

  it('5. blokir menyembunyikan dua arah; laporan menyimpan pesan terakhir, memblokir, memberi tahu Manager cabang dan Super Owner', async () => {
    // Ani dan Budi berteman sejak tes 2.
    await service.kirimPesan(member(u.budi), u.ani, { isi: 'Pesan yang tidak sopan' }, new Date(now.getTime() + 2000));
    await expect(service.laporkan(member(u.ani), u.budi, { alasan: 'abc' }, now)).rejects.toMatchObject({ status: 422 });
    await expect(service.laporkan(member(u.ani), u.gita, { alasan: 'Tidak kenal sama sekali' }, now)).rejects.toMatchObject({ status: 404 });

    const lapor = await service.laporkan(member(u.ani), u.budi, { alasan: 'Mengirim pesan yang membuat tidak nyaman' }, now);
    expect(lapor.diblokir).toBe(true);
    const row = await db.laporanMember.findUniqueOrThrow({ where: { id: lapor.id } });
    expect(row.branchId).toBe(green);
    expect((row.pesanTerakhir as Array<{ isi: string; dari: string }>).at(-1)).toMatchObject({ isi: 'Pesan yang tidak sopan', dari: 'DILAPOR' });
    expect(await db.notification.count({ where: { userId: u.manager, title: 'Laporan member baru' } })).toBe(1);
    expect(await db.notification.count({ where: { userId: u.so, title: 'Laporan member baru' } })).toBe(1);
    expect(await db.notification.count({ where: { userId: u.managerBiru, title: 'Laporan member baru' } })).toBe(0);

    // Diblokir dua arah: tidak berteman lagi, tidak saling terlihat, tidak bisa kirim pesan atau buka chat.
    const ani = await service.ringkasan(member(u.ani), now);
    expect(ani.teman.map((t) => t.id)).not.toContain(u.budi);
    expect(ani.sekelas.map((m) => m.id)).not.toContain(u.budi);
    expect(ani.diblokir.map((d) => d.id)).toEqual([u.budi]);
    const budi = await service.ringkasan(member(u.budi), now);
    expect(budi.sekelas.map((m) => m.id)).not.toContain(u.ani);
    expect(budi.diblokir).toEqual([]);
    await expect(service.kirimPesan(member(u.budi), u.ani, { isi: 'Halo?' }, now)).rejects.toMatchObject({ status: 404 });
    await expect(service.percakapan(member(u.budi), u.ani, now)).rejects.toMatchObject({ status: 404 });
    await expect(service.ajak(member(u.budi), u.ani, now)).rejects.toMatchObject({ status: 404 });

    // Staf: Admin ditolak; Manager cabang lain tidak melihat; Manager cabangnya menandai selesai.
    await expect(service.daftarLaporan(admin)).rejects.toMatchObject({ response: 'FORBIDDEN' });
    expect((await service.daftarLaporan(manager(u.managerBiru, blue))).laporan).toEqual([]);
    await expect(service.tandaiSelesai(manager(u.managerBiru, blue), lapor.id, { catatan: 'Ditegur' }, now)).rejects.toMatchObject({ status: 404 });
    const daftar = await service.daftarLaporan(manager(u.manager, green));
    expect(daftar.terbuka).toBe(1);
    expect(daftar.laporan[0]).toMatchObject({ pelapor: { nama: 'Ani Lestari' }, dilapor: { nama: 'Budi Santoso' }, cabang: 'Green Uji' });
    await expect(service.tandaiSelesai(manager(u.manager, green), lapor.id, { catatan: 'ok' }, now)).rejects.toMatchObject({ status: 422 });
    await service.tandaiSelesai(manager(u.manager, green), lapor.id, { catatan: 'Member sudah ditegur lewat telepon' }, now);
    await expect(service.tandaiSelesai(manager(u.manager, green), lapor.id, { catatan: 'Ulang lagi ya' }, now)).rejects.toMatchObject({ response: 'REPORT_ALREADY_HANDLED' });
    const selesai = await service.daftarLaporan(manager(u.manager, green), { status: 'HANDLED' });
    expect(selesai.laporan[0]!.ditangani).toMatchObject({ oleh: 'Manager Green', catatan: 'Member sudah ditegur lewat telepon' });
    expect(await db.auditLog.count({ where: { action: 'member.report_handled', objectId: lapor.id } })).toBe(1);

    // Buka blokir: kembali saling terlihat, tetapi tidak otomatis berteman.
    await service.bukaBlokir(member(u.ani), u.budi);
    expect((await service.ringkasan(member(u.ani), now)).sekelas.find((m) => m.id === u.budi)!.hubungan).toBe('BELUM');
  });

  it('6. hapus teman: riwayat tetap bisa dibaca, pesan baru ditolak', async () => {
    // Citra dan Budi berteman sejak tes 4.
    await service.kirimPesan(member(u.citra), u.budi, { isi: 'Sampai jumpa' }, now);
    await service.hapusTeman(member(u.citra), u.budi);
    const chat = await service.percakapan(member(u.budi), u.citra, now);
    expect(chat.bisaKirim).toBe(false);
    expect(chat.pesan.map((p) => p.isi)).toEqual(['Sampai jumpa']);
    await expect(service.kirimPesan(member(u.budi), u.citra, { isi: 'Halo' }, now)).rejects.toMatchObject({ response: 'MESSAGE_NOT_FRIENDS' });
    await expect(service.hapusTeman(member(u.citra), u.budi)).rejects.toMatchObject({ status: 404 });
  });
});
