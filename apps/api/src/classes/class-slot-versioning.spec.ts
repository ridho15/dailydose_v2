import { PolicyService } from '../identity/policy.service';
import { ClassSlotService } from './slot-kelas.service';

const branchId = '00000000-0000-4000-8000-000000000002';
const slotId = '00000000-0000-4000-8000-000000000010';
const instructorId = '00000000-0000-4000-8000-000000000050';
const classTypeId = '00000000-0000-4000-8000-000000000060';
const key = '1234567890123456';
const principal = {
  sessionId: 'session',
  userId: '00000000-0000-4000-8000-000000000001',
  roles: [{ role: 'ADMIN' as const, branchId }],
  capabilities: ['class-slot:read', 'class-slot:manage'],
  branchIds: [branchId],
};
const superOwner = {
  ...principal,
  roles: [{ role: 'SUPER_OWNER' as const, branchId: null }],
};

type Row = Record<string, unknown>;

/** Slot yang dikembalikan `findUnique`; `version` dan `status` diatur per tes. */
const slotRow = (overrides: Row = {}): Row => ({
  id: slotId,
  branchId,
  studioId: '00000000-0000-4000-8000-000000000070',
  roomId: null,
  classTypeId,
  instructorId,
  startAt: new Date('2026-10-12T14:00:00Z'),
  endAt: new Date('2026-10-12T14:50:00Z'),
  capacity: 8,
  bookedCount: 3,
  status: 'DRAFT',
  version: 4,
  notes: null,
  bookings: [],
  ...overrides,
});

function build(initial: Row, opts: { claimCount?: number; afterClaim?: Row } = {}) {
  const current = initial;
  const tx = {
    slotKelas: {
      findUnique: jest.fn(async () => current),
      findFirst: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: opts.claimCount ?? 1 })),
      findUniqueOrThrow: jest.fn(async () => ({
        ...current,
        ...(opts.afterClaim ?? {}),
        version: Number(current.version) + 1,
      })),
    },
    pemesananKelas: { update: jest.fn(async () => ({})) },
    sessionLedger: { create: jest.fn(async () => ({})), findFirst: jest.fn(async () => null) },
    paketPelanggan: { findUnique: jest.fn(async () => null), update: jest.fn(async () => ({})) },
    checkInToken: { updateMany: jest.fn(async () => ({ count: 0 })) },
  };
  const execute = jest.fn(async (_options: unknown, action: (t: unknown) => Promise<object>) => ({
    ...(await action(tx)),
    replay: false,
  }));
  const service = new ClassSlotService(
    { slotKelas: { findUnique: jest.fn(async () => current) }, pemesananKelas: { findMany: jest.fn(async () => []) } } as never,
    new PolicyService(),
    { execute } as never,
    { value: {} } as never,
  );
  return { service, tx };
}

describe('class slot status changes require a version', () => {
  it.each([
    ['publish', (s: ClassSlotService) => s.publish(principal, slotId, {}, key, 'c')],
    ['cancel', (s: ClassSlotService) => s.cancel(principal, slotId, { reasonCode: 'SAFETY_ISSUE' } as never, key, 'c')],
  ])('rejects %s without expectedVersion before touching the database', async (_name, call) => {
    const { service, tx } = build(slotRow());
    await expect(call(service)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
    });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });
});

describe('assigning an instructor and editing a draft: the version is optional', () => {
  const editInput = { classTypeId, startAt: '2026-10-12T21:00:00+07:00', endAt: '2026-10-12T21:50:00+07:00', reason: 'Ubah jam' };

  it('assign works without a version and then relies on the status guard only', async () => {
    const { service, tx } = build(slotRow({ instructorId: null }));
    await service.assign(principal, slotId, { instructorUserId: instructorId }, key, 'c');
    const [call] = tx.slotKelas.updateMany.mock.calls as unknown as Array<[{ where: Record<string, unknown> }]>;
    expect(call![0].where).not.toHaveProperty('version');
    expect(call![0].where).toMatchObject({ id: slotId, status: { in: expect.any(Array) } });
  });

  it('update works without a version and keeps the instructor when none is sent', async () => {
    const { service, tx } = build(slotRow());
    await service.update(principal, slotId, editInput as never, key, 'c');
    const [call] = tx.slotKelas.updateMany.mock.calls as unknown as Array<[{ where: Record<string, unknown> }]>;
    expect(call![0].where).not.toHaveProperty('version');
  });

  it('a version that is sent is still checked (stale form is refused)', async () => {
    const { service, tx } = build(slotRow({ version: 5 }));
    await expect(
      service.assign(principal, slotId, { instructorUserId: instructorId, expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
    await expect(
      service.update(principal, slotId, { ...editInput, expectedVersion: 4 } as never, key, 'c'),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });

  it('the status guard still applies without a version', async () => {
    const { service } = build(slotRow({ status: 'COMPLETED' }));
    await expect(
      service.assign(principal, slotId, { instructorUserId: instructorId }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });
});

describe('class slot status guards', () => {
  it.each(['CANCELLED', 'COMPLETED', 'PUBLISHED', 'CONFIRMED'])('refuses to publish a %s class', async (status) => {
    const { service, tx } = build(slotRow({ status }));
    await expect(
      service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });

  it.each(['CANCELLED', 'COMPLETED'])('refuses to assign an instructor to a %s class', async (status) => {
    const { service } = build(slotRow({ status }));
    await expect(
      service.assign(principal, slotId, { instructorUserId: instructorId, expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it.each(['PUBLISHED', 'CONFIRMED'])('allows assigning an instructor to a %s class', async (status) => {
    const { service, tx } = build(slotRow({ status, instructorId: null }));
    await service.assign(principal, slotId, { instructorUserId: instructorId, expectedVersion: 4 }, key, 'c');
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ instructorId }) }),
    );
  });

  it.each(['COMPLETED', 'CANCELLED'])(
    'completed or cancelled classes cannot be edited (%s refused)',
    async (status) => {
      const { service } = build(slotRow({ status }));
      await expect(
        service.update(
          principal,
          slotId,
          {
            classTypeId,
            startAt: '2026-10-12T21:00:00+07:00',
            endAt: '2026-10-12T21:50:00+07:00',
            expectedVersion: 4,
          },
          key,
          'c',
        ),
      ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    },
  );

  it('refuses to edit a published class if it already has bookings', async () => {
    const { service } = build(slotRow({ status: 'PUBLISHED', bookedCount: 1 }));
    await expect(
      service.update(
        principal,
        slotId,
        {
          classTypeId,
          startAt: '2026-10-12T21:00:00+07:00',
          endAt: '2026-10-12T21:50:00+07:00',
          expectedVersion: 4,
        },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'CLASS_SLOT_HAS_BOOKINGS' });
  });

  it('allows editing a published class if it has 0 bookings', async () => {
    const { service, tx } = build(slotRow({ status: 'PUBLISHED', bookedCount: 0 }));
    await service.update(
      principal,
      slotId,
      {
        classTypeId,
        startAt: '2026-10-12T21:00:00+07:00',
        endAt: '2026-10-12T21:50:00+07:00',
        expectedVersion: 4,
      },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classTypeId }) }),
    );
  });

  it('allows editing a confirmed class if it has 0 bookings', async () => {
    const { service, tx } = build(slotRow({ status: 'CONFIRMED', bookedCount: 0 }));
    await service.update(
      principal,
      slotId,
      {
        classTypeId,
        startAt: '2026-10-12T21:00:00+07:00',
        endAt: '2026-10-12T21:50:00+07:00',
        expectedVersion: 4,
      },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classTypeId }) }),
    );
  });

  it('refuses to edit a confirmed class if it already has bookings', async () => {
    const { service } = build(slotRow({ status: 'CONFIRMED', bookedCount: 2 }));
    await expect(
      service.update(
        principal,
        slotId,
        {
          classTypeId,
          startAt: '2026-10-12T21:00:00+07:00',
          endAt: '2026-10-12T21:50:00+07:00',
          expectedVersion: 4,
        },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'CLASS_SLOT_HAS_BOOKINGS' });
  });

  it('allows SUPER_OWNER to edit a confirmed/published class even if it already has bookings', async () => {
    const { service, tx } = build(slotRow({ status: 'CONFIRMED', bookedCount: 2 }));
    await service.update(
      superOwner,
      slotId,
      {
        classTypeId,
        startAt: '2026-10-12T21:00:00+07:00',
        endAt: '2026-10-12T21:50:00+07:00',
        expectedVersion: 4,
      },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classTypeId }) }),
    );
  });

  it('allows SUPER_OWNER to edit a COMPLETED class (historical schedule correction)', async () => {
    const { service, tx } = build(slotRow({ status: 'COMPLETED', bookedCount: 4 }));
    await service.update(
      superOwner,
      slotId,
      {
        classTypeId,
        startAt: '2026-10-12T21:00:00+07:00',
        endAt: '2026-10-12T21:50:00+07:00',
        expectedVersion: 4,
      },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classTypeId }) }),
    );
  });

  it('allows SUPER_OWNER to reassign an instructor to a COMPLETED class', async () => {
    const { service, tx } = build(slotRow({ status: 'COMPLETED', instructorId }));
    const newInstructorId = '00000000-0000-4000-8000-000000000055';
    await service.assign(
      superOwner,
      slotId,
      { instructorUserId: newInstructorId, expectedVersion: 4 },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ instructorId: newInstructorId }) }),
    );
  });

  it('allows increasing capacity on a published class that already has bookings', async () => {
    const { service, tx } = build(slotRow({ status: 'PUBLISHED', bookedCount: 2, capacity: 6 }));
    await service.update(
      principal,
      slotId,
      {
        classTypeId,
        startAt: '2026-10-12T21:00:00+07:00',
        endAt: '2026-10-12T21:50:00+07:00',
        capacity: 8,
        expectedVersion: 4,
      },
      key,
      'c',
    );
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ capacity: 8 }) }),
    );
  });

  it('refuses to lower capacity below current booked count', async () => {
    const { service } = build(slotRow({ status: 'PUBLISHED', bookedCount: 4, capacity: 6 }));
    await expect(
      service.update(
        principal,
        slotId,
        {
          classTypeId,
          startAt: '2026-10-12T21:00:00+07:00',
          endAt: '2026-10-12T21:50:00+07:00',
          capacity: 3,
          expectedVersion: 4,
        },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'CAPACITY_BELOW_BOOKED_COUNT' });
  });

  it('refuses to change schedule on a published class with bookings even if capacity is sent', async () => {
    const { service } = build(slotRow({ status: 'PUBLISHED', bookedCount: 2, capacity: 6 }));
    await expect(
      service.update(
        principal,
        slotId,
        {
          classTypeId,
          startAt: '2026-10-12T22:00:00+07:00',
          endAt: '2026-10-12T22:50:00+07:00',
          capacity: 8,
          expectedVersion: 4,
        },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'CLASS_SLOT_HAS_BOOKINGS' });
  });

  it.each(['COMPLETED', 'CANCELLED'])('never cancels a %s class or touches its bookings', async (status) => {
    const { service, tx } = build(slotRow({ status, bookings: [{ id: 'b1', customerPackageId: 'p1' }] }));
    await expect(
      service.cancel(principal, slotId, { reasonCode: 'SAFETY_ISSUE', expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    expect(tx.pemesananKelas.update).not.toHaveBeenCalled();
    expect(tx.sessionLedger.create).not.toHaveBeenCalled();
  });

  it.each(['DRAFT', 'CANCELLED'])('completes only PUBLISHED/CONFIRMED classes (%s refused)', async (status) => {
    const { service, tx } = build(slotRow({ status, bookings: [] }));
    await expect(service.complete(principal, slotId, {}, key, 'c')).rejects.toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
    });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });

  it('refuses to publish a draft that has no instructor', async () => {
    const { service, tx } = build(slotRow({ instructorId: null }));
    await expect(
      service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INSTRUCTOR_REQUIRED', status: 422 });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });
});

describe('class slot optimistic locking', () => {
  it('reports a stale version without writing', async () => {
    const { service, tx } = build(slotRow({ version: 5 }));
    await expect(
      service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });

  it('claims with the version and allowed statuses, bumps the version by one and returns the new one', async () => {
    const { service, tx } = build(slotRow());
    const result = await service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c');
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith({
      where: { id: slotId, version: 4, status: { in: ['DRAFT'] } },
      data: { status: 'PUBLISHED', version: { increment: 1 } },
    });
    expect((result as { body: { version: number } }).body.version).toBe(5);
  });

  it('turns a lost race into STALE_VERSION when the status is still allowed', async () => {
    const { service } = build(slotRow(), { claimCount: 0 });
    await expect(
      service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('turns a lost race into INVALID_STATE_TRANSITION when the status moved on', async () => {
    // Pembacaan awal masih DRAFT (lolos pemeriksaan awal); saat klaim gagal, kelas sudah dibatalkan.
    const draft = slotRow();
    const cancelled = slotRow({ status: 'CANCELLED' });
    const { service, tx } = build(draft, { claimCount: 0 });
    let reads = 0;
    tx.slotKelas.findUnique.mockImplementation(async () => (reads++ === 0 ? draft : cancelled));
    await expect(
      service.publish(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it('keeps the instructor when an edit does not send one, and clears it only on an explicit null', async () => {
    const edit = {
      classTypeId,
      startAt: '2026-10-12T21:00:00+07:00',
      endAt: '2026-10-12T21:50:00+07:00',
      expectedVersion: 4,
    };
    const kept = build(slotRow());
    await kept.service.update(principal, slotId, edit, key, 'c');
    expect(kept.tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ instructorId }) }),
    );

    const cleared = build(slotRow());
    await cleared.service.update(principal, slotId, { ...edit, instructorUserId: null }, key, 'c');
    expect(cleared.tx.slotKelas.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ instructorId: null }) }),
    );
  });

  it('cancels a published class, releases its bookings and bumps the version once', async () => {
    const { service, tx } = build(
      slotRow({ status: 'PUBLISHED', bookings: [{ id: 'b1', customerPackageId: null }] }),
    );
    await service.cancel(principal, slotId, { reasonCode: 'SAFETY_ISSUE', expectedVersion: 4 }, key, 'c');
    expect(tx.slotKelas.updateMany).toHaveBeenCalledWith({
      where: { id: slotId, version: 4, status: { in: ['DRAFT', 'PUBLISHED', 'CONFIRMED'] } },
      data: {
        status: 'CANCELLED',
        cancellationReason: 'SAFETY_ISSUE',
        bookedCount: 0,
        version: { increment: 1 },
      },
    });
    expect(tx.pemesananKelas.update).toHaveBeenCalledTimes(1);
  });

  it('completion needs the version to match when one is sent, and moves CONFIRMED to COMPLETED', async () => {
    const stale = build(slotRow({ status: 'CONFIRMED', version: 6 }));
    await expect(
      stale.service.complete(principal, slotId, { expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });

    const ok = build(slotRow({ status: 'CONFIRMED', version: 4, bookings: [] }));
    await ok.service.complete(principal, slotId, { expectedVersion: 4 }, key, 'c');
    expect(ok.tx.slotKelas.updateMany).toHaveBeenCalledWith({
      where: { id: slotId, status: { in: ['PUBLISHED', 'CONFIRMED'] }, version: 4 },
      data: { status: 'COMPLETED', version: { increment: 1 } },
    });
  });

  it('exposes the real version through completion-control and the slot view', async () => {
    const { service } = build(slotRow({ status: 'CONFIRMED', version: 7 }));
    await expect(service.completionControl(principal, slotId)).resolves.toMatchObject({
      expectedVersion: 7,
    });
  });
});

describe('SUPER_OWNER membatalkan jadwal kelas yang sudah lewat', () => {
  const pastStart = new Date(Date.now() - 26 * 3_600_000);
  const pastEnd = new Date(Date.now() - 25 * 3_600_000);

  function buildPast(
    initial: Row,
    opts: {
      ledgerRows?: Array<{ referenceId: string; type: string; amount: number }>;
      packages?: Record<string, { id: string; remainingSessions: number; usedSessions: number; status: string; validUntil: Date | null }>;
      paidPayroll?: boolean;
      withWhatsapp?: boolean;
      withAudit?: boolean;
    } = {},
  ) {
    const current = { ...initial };
    const packages = opts.packages ?? {};
    const ledger = [...(opts.ledgerRows ?? [])];
    const whatsapp = opts.withWhatsapp ? { sendMessage: jest.fn(async () => ({})) } : undefined;
    const audit = opts.withAudit ? { catat: jest.fn(async () => ({})) } : undefined;
    const tx = {
      $queryRaw: jest.fn(async (_strings: TemplateStringsArray, id: string) => {
        const pkg = packages[id];
        return pkg ? [{ ...pkg }] : [];
      }),
      slotKelas: {
        findUnique: jest.fn(async () => current),
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(async ({ data }: { data: Row }) => {
          Object.assign(current, { status: data.status, cancellationReason: data.cancellationReason, bookedCount: data.bookedCount, version: Number(current.version) + 1 });
          return { count: 1 };
        }),
        findUniqueOrThrow: jest.fn(async () => ({ ...current })),
      },
      pemesananKelas: { update: jest.fn(async () => ({})) },
      sessionLedger: {
        findFirst: jest.fn(async ({ where }: { where: { referenceId?: string; type?: string; amount?: { gt?: number } } }) => {
          return (
            ledger.find(
              (r) =>
                r.referenceId === where.referenceId &&
                r.type === where.type &&
                (where.amount?.gt === undefined || r.amount > where.amount.gt),
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: { data: { referenceId: string; type: string; amount: number; balanceAfter: number; notes: string; customerPackageId: string } }) => {
          ledger.push(data);
          return data;
        }),
      },
      paketPelanggan: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => packages[where.id] ?? null),
        update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
          const pkg = packages[where.id];
          if (!pkg) return null;
          if (data.remainingSessions?.increment) pkg.remainingSessions += data.remainingSessions.increment;
          if (data.usedSessions?.set !== undefined) pkg.usedSessions = data.usedSessions.set;
          if (data.status) pkg.status = data.status;
          return { ...pkg };
        }),
      },
      pembayaranHonor: {
        findUnique: jest.fn(async () => (opts.paidPayroll ? { id: 'ph-1', instructorId, periode: '2026-12' } : null)),
      },
      checkInToken: { updateMany: jest.fn(async () => ({ count: 0 })) },
    };
    const execute = jest.fn(async (_options: unknown, action: (t: unknown) => Promise<object>) => ({
      ...(await action(tx)),
      replay: false,
    }));
    const db = { ...tx };
    const service = new ClassSlotService(
      db as never,
      new PolicyService(),
      { execute } as never,
      { value: {} } as never,
      audit as never,
      whatsapp as never,
    );
    return { service, tx, packages, ledger, whatsapp, audit, current };
  }

  it('SUPER_OWNER membatalkan kelas COMPLETED: pulihkan +1 sesi hanya untuk booking terpotong (non-V1, belum refund), DEPLETED -> ACTIVE, WA default OFF', async () => {
    const { service, tx, packages, ledger, whatsapp, audit } = buildPast(
      slotRow({
        status: 'COMPLETED',
        startAt: pastStart,
        endAt: pastEnd,
        branch: { name: 'PIK2', timezone: 'Asia/Jakarta' },
        classType: { name: 'Reformer' },
        instructor: { displayName: 'Coach', phone: '+628111111111' },
        bookings: [
          { id: 'b-attend', status: 'ATTENDED', bookingNumber: 'BK-1', customerPackageId: 'p1', user: { id: 'u1', displayName: 'Ayu', phone: '+628120000001' } },
          { id: 'b-noshow', status: 'NO_SHOW', bookingNumber: 'BK-2', customerPackageId: 'p2', user: { id: 'u2', displayName: 'Budi', phone: '+628120000002' } },
          { id: 'b-v1', status: 'ATTENDED', bookingNumber: 'BKG-V1-001', customerPackageId: 'p3', user: { id: 'u3', displayName: 'V1', phone: null } },
          { id: 'b-already-refunded', status: 'ATTENDED', bookingNumber: 'BK-4', customerPackageId: 'p4', user: { id: 'u4', displayName: 'Rina', phone: null } },
        ],
      }),
      {
        ledgerRows: [
          { referenceId: 'b-attend', type: 'ATTEND', amount: -1 },
          { referenceId: 'b-noshow', type: 'ATTEND', amount: -1 },
          { referenceId: 'b-already-refunded', type: 'ATTEND', amount: -1 },
          { referenceId: 'b-already-refunded', type: 'REFUND_AUTOCANCEL', amount: 1 },
        ],
        packages: {
          p1: { id: 'p1', remainingSessions: 0, usedSessions: 8, status: 'DEPLETED', validUntil: new Date(Date.now() + 7 * 86_400_000) },
          p2: { id: 'p2', remainingSessions: 3, usedSessions: 5, status: 'ACTIVE', validUntil: new Date(Date.now() + 7 * 86_400_000) },
          p3: { id: 'p3', remainingSessions: 2, usedSessions: 6, status: 'ACTIVE', validUntil: new Date(Date.now() + 7 * 86_400_000) },
          p4: { id: 'p4', remainingSessions: 1, usedSessions: 7, status: 'ACTIVE', validUntil: new Date(Date.now() + 7 * 86_400_000) },
        },
        withWhatsapp: true,
        withAudit: true,
      },
    );

    const res = await service.cancel(
      superOwner,
      slotId,
      { reasonCode: 'INSTRUCTOR_UNAVAILABLE', note: 'Kelas salah input setelah selesai', expectedVersion: 4 },
      key,
      'corr-1',
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
    expect(res.body.sessionsRestored).toBe(2);
    expect(packages.p1).toMatchObject({ remainingSessions: 1, usedSessions: 7, status: 'ACTIVE' });
    expect(packages.p2).toMatchObject({ remainingSessions: 4, usedSessions: 4, status: 'ACTIVE' });
    expect(packages.p3).toMatchObject({ remainingSessions: 2, usedSessions: 6 }); // V1 tidak dipulihkan
    expect(packages.p4).toMatchObject({ remainingSessions: 1, usedSessions: 7 }); // tidak double-refund
    expect(tx.pemesananKelas.update).toHaveBeenCalledTimes(4);
    expect(ledger.filter((l) => l.type === 'REFUND_AUTOCANCEL' && l.amount === 1 && l.referenceId !== 'b-already-refunded')).toHaveLength(2);
    expect(whatsapp!.sendMessage).not.toHaveBeenCalled();
    expect(audit!.catat).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'class_slot.override_cancelled_by_super_owner',
        afterMasked: expect.objectContaining({ sessionsRestored: 2, notifyParticipants: false }),
      }),
    );
  });

  it('SUPER_OWNER membatalkan kelas COMPLETED mewajibkan note minimal 3 karakter', async () => {
    const { service, tx } = buildPast(slotRow({ status: 'COMPLETED', startAt: pastStart, endAt: pastEnd, bookings: [] }));
    await expect(
      service.cancel(superOwner, slotId, { reasonCode: 'INSTRUCTOR_UNAVAILABLE', expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 422 });
    await expect(
      service.cancel(superOwner, slotId, { reasonCode: 'INSTRUCTOR_UNAVAILABLE', note: 'ab', expectedVersion: 4 }, key, 'c'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 422 });
    expect(tx.slotKelas.updateMany).not.toHaveBeenCalled();
  });

  it('SUPER_OWNER membatalkan kelas COMPLETED dengan honor sudah dibayar: ditolak default, diizinkan dengan overridePaidPayroll + audit', async () => {
    const slot = slotRow({
      status: 'COMPLETED',
      startAt: pastStart,
      endAt: pastEnd,
      branch: { name: 'PIK2', timezone: 'Asia/Jakarta' },
      bookings: [],
    });
    const blocked = buildPast(slot, { paidPayroll: true, withAudit: true });
    await expect(
      blocked.service.cancel(
        superOwner,
        slotId,
        { reasonCode: 'OTHER_REVIEW_REQUIRED', note: 'Salah input kelas', expectedVersion: 4 },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'CLASS_CANCEL_PAYROLL_ALREADY_PAID', status: 409 });
    expect(blocked.tx.slotKelas.updateMany).not.toHaveBeenCalled();

    const allowed = buildPast(slot, { paidPayroll: true, withAudit: true });
    const res = await allowed.service.cancel(
      superOwner,
      slotId,
      {
        reasonCode: 'OTHER_REVIEW_REQUIRED',
        note: 'Salah input kelas dan sudah koordinasi finance',
        expectedVersion: 4,
        overridePaidPayroll: true,
      },
      key,
      'c',
    );
    expect(res.status).toBe(200);
    expect(res.body.payrollAlreadyPaid).toBe(true);
    expect(allowed.audit!.catat).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'class_slot.override_cancelled_by_super_owner',
        afterMasked: expect.objectContaining({ payrollAlreadyPaid: true, overridePaidPayroll: true }),
      }),
    );
  });

  it('SUPER_OWNER dapat mengaktifkan notifyParticipants: true untuk mengirim WA pada kelas lewat, sementara CANCELLED tetap ditolak', async () => {
    const { service, whatsapp } = buildPast(
      slotRow({
        status: 'COMPLETED',
        startAt: pastStart,
        endAt: pastEnd,
        branch: { name: 'PIK2', timezone: 'Asia/Jakarta' },
        classType: { name: 'Reformer' },
        instructor: { displayName: 'Coach', phone: '+628111111111' },
        bookings: [{ id: 'b1', status: 'ATTENDED', bookingNumber: 'BK-1', customerPackageId: null, user: { id: 'u1', displayName: 'Ayu', phone: '+628120000001' } }],
      }),
      { withWhatsapp: true },
    );
    await service.cancel(
      superOwner,
      slotId,
      { reasonCode: 'SAFETY_ISSUE', note: 'Beritahu peserta', expectedVersion: 4, notifyParticipants: true },
      key,
      'c',
    );
    expect(whatsapp!.sendMessage).toHaveBeenCalledTimes(2); // 1 member + 1 instruktur

    const alreadyCancelled = buildPast(slotRow({ status: 'CANCELLED', startAt: pastStart, endAt: pastEnd, bookings: [] }));
    await expect(
      alreadyCancelled.service.cancel(
        superOwner,
        slotId,
        { reasonCode: 'SAFETY_ISSUE', note: 'Coba lagi', expectedVersion: 4 },
        key,
        'c',
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION', status: 409 });
  });

  it('SUPER_OWNER membatalkan kelas PUBLISHED lewat dengan booking BOOKED dan ATTENDED ikut dilepas tanpa memulihkan sesi yang belum terpotong', async () => {
    const { service, tx, ledger } = buildPast(
      slotRow({
        status: 'PUBLISHED',
        startAt: pastStart,
        endAt: pastEnd,
        bookings: [
          { id: 'b-booked', status: 'BOOKED', bookingNumber: 'BK-1', customerPackageId: 'p1', user: { id: 'u1', displayName: 'Ayu', phone: null } },
          { id: 'b-att', status: 'ATTENDED', bookingNumber: 'BK-2', customerPackageId: 'p2', user: { id: 'u2', displayName: 'Budi', phone: null } },
        ],
      }),
      {
        packages: {
          p1: { id: 'p1', remainingSessions: 5, usedSessions: 3, status: 'ACTIVE', validUntil: null },
          p2: { id: 'p2', remainingSessions: 5, usedSessions: 3, status: 'ACTIVE', validUntil: null },
        },
      },
    );
    const res = await service.cancel(superOwner, slotId, { reasonCode: 'STUDIO_UNAVAILABLE', expectedVersion: 4 }, key, 'c');
    expect(res.body.sessionsRestored).toBe(0);
    expect(tx.pemesananKelas.update).toHaveBeenCalledTimes(2);
    expect(tx.paketPelanggan.update).not.toHaveBeenCalled();
    expect(ledger.filter((l) => l.type === 'REFUND_AUTOCANCEL' && l.amount === 0)).toHaveLength(2);
    const findArgs = tx.slotKelas.findUnique.mock.calls[0] as unknown as [{ include: { bookings: { where: { status: { in: string[] } } } } }];
    expect(findArgs[0].include.bookings.where.status.in).toEqual(expect.arrayContaining(['BOOKED', 'ATTENDED']));
  });
});
