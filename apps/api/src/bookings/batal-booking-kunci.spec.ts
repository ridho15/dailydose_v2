import { BookingsService } from './pemesanan-kelas.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('pembatalan booking: kunci baris sebelum dibaca', () => {
  function setup() {
    const urutan: string[] = [];
    const booking = {
      id: id(1),
      userId: id(2),
      status: 'BOOKED',
      attendance: null,
      bookingNumber: 'BK-1',
      classSlotId: id(3),
      classSlot: {
        branchId: id(4),
        startAt: new Date(Date.now() + 5 * 86_400_000),
        branch: { name: 'GG' },
        classType: { name: 'Reformer' },
      },
      user: { displayName: 'Member' },
    };
    const tx: any = {
      $queryRaw: jest.fn(async () => {
        urutan.push('kunci');
        return [{ id: id(1) }];
      }),
      pemesananKelas: {
        findUnique: jest.fn(async () => {
          urutan.push('baca');
          return booking;
        }),
        update: jest.fn(async ({ data }) => ({ ...booking, ...data })),
      },
      slotKelas: { update: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const idempotency = { execute: jest.fn(async (_c: unknown, run: any) => run(tx)) };
    const config = { value: { bookingCancellation: { enabled: true, cutoffHours: 24 } } };
    const service = new BookingsService(
      {} as never,
      idempotency as never,
      { requireCapability: jest.fn() } as never,
      config as never,
    );
    const member = { userId: id(2), capabilities: ['booking:self:create', 'booking:self:cancel'], roles: [], branchIds: [] };
    return { service, tx, urutan, member };
  }

  it('mengunci baris booking dengan FOR UPDATE sebelum membaca statusnya', async () => {
    const { service, tx, urutan, member } = setup();
    await service.cancel(member as never, id(1), { reasonCode: 'PERSONAL_UNAVAILABLE' }, 'kunci-batal-1', 'c');
    expect(urutan.slice(0, 2)).toEqual(['kunci', 'baca']);
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toMatch(/FROM pemesanan_kelas WHERE id = \? FOR UPDATE/);
    expect(tx.slotKelas.update).toHaveBeenCalledTimes(1);
  });

  it('booking yang sudah dibatalkan (terbaca sesudah kunci) ditolak 409 tanpa mengurangi kursi', async () => {
    const { service, tx, member } = setup();
    tx.pemesananKelas.findUnique.mockResolvedValueOnce({ ...(await tx.pemesananKelas.findUnique()), status: 'CANCELLED' });
    await expect(
      service.cancel(member as never, id(1), { reasonCode: 'PERSONAL_UNAVAILABLE' }, 'kunci-batal-2', 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    expect(tx.slotKelas.update).not.toHaveBeenCalled();
  });
});
