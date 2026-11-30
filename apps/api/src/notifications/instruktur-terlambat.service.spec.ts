import { InstrukturTerlambatService } from './instruktur-terlambat.service';
import { PemberitahuanSuperOwnerService } from './pemberitahuan-super-owner.service';

const MULAI = new Date('2026-11-29T03:00:00Z'); // 10.00 WIB
const kelas = {
  id: 'slot-1',
  startAt: MULAI,
  branchId: 'gg',
  branch: { name: 'Green Garden', timezone: 'Asia/Jakarta' },
  classType: { name: 'Reformer Group' },
  instructor: { displayName: 'Viola' },
};

function setup() {
  const db: any = {
    user: {
      findMany: jest.fn(async () => [{ id: 'so-1', phone: '081200000001' }]),
      findUnique: jest.fn(async () => ({ displayName: 'Budi OB' })),
    },
    slotKelas: { findUnique: jest.fn(async () => kelas), findMany: jest.fn(async () => [kelas]) },
  };
  const notif = { writeForUser: jest.fn(async () => ({})) };
  const wa = { sendMessage: jest.fn(async () => ({ status: 'SENT' })) };
  const superOwner = new PemberitahuanSuperOwnerService(db, notif as never, wa as never);
  return { service: new InstrukturTerlambatService(db, superOwner), db, notif, wa };
}

describe('InstrukturTerlambatService', () => {
  it('dicatat hadir sampai 10 menit setelah mulai: tidak ada pemberitahuan', async () => {
    const { service, notif, wa } = setup();
    expect(await service.catatHadir('slot-1', new Date(MULAI.getTime() + 10 * 60_000), 'ob-1')).toBe(false);
    expect(notif.writeForUser).not.toHaveBeenCalled();
    expect(wa.sendMessage).not.toHaveBeenCalled();
  });

  it('dicatat hadir lewat 10 menit: Super Owner diberi tahu di aplikasi dan WhatsApp, menyebut pencatat', async () => {
    const { service, notif, wa } = setup();
    expect(await service.catatHadir('slot-1', new Date(MULAI.getTime() + 25 * 60_000), 'ob-1')).toBe(true);
    expect(notif.writeForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'so-1', eventKey: 'INSTRUKTUR_TERLAMBAT:slot-1', title: 'Instruktur dicatat hadir terlambat' }),
    );
    const teks = (wa.sendMessage.mock.calls[0] as any[])[0];
    expect(teks).toMatchObject({ to: '081200000001', branchId: 'gg', reminderType: 'INSTRUKTUR_TERLAMBAT:slot-1' });
    expect(teks.text).toContain('Viola dicatat hadir pukul 10.25 (25 menit setelah mulai) untuk Reformer Group pukul 10.00 di Green Garden, dicatat oleh Budi OB.');
  });

  it('penjadwal: kelas lewat 10 menit tanpa presensi instruktur dilaporkan sekali per kelas', async () => {
    const { service, db, notif } = setup();
    const now = new Date(MULAI.getTime() + 12 * 60_000);
    expect(await service.periksaBelumHadir(now)).toBe(1);
    const where = db.slotKelas.findMany.mock.calls[0][0].where;
    expect(where.instructorAttendance).toEqual({ is: null });
    expect(where.startAt.lte).toEqual(new Date(now.getTime() - 10 * 60_000));
    expect(notif.writeForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventKey: 'INSTRUKTUR_BELUM_HADIR:slot-1', title: 'Instruktur belum check-in' }),
    );
  });
});
