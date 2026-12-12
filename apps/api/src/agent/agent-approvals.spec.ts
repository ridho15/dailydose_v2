import { AuditService } from '../foundation/audit.service';
import { IdempotencyService } from '../foundation/idempotency.service';
import { AuthGuard } from '../identity/auth.guard';
import { IdentityService } from '../identity/identity.service';
import { PolicyService } from '../identity/policy.service';
import { RateLimitService } from '../identity/rate-limit.service';
import { PembatalanTerlambatService } from '../bookings/pembatalan-terlambat.service';
import { ReschedulesService } from '../bookings/ubah-jadwal.service';
import { KotakTindakanService } from '../packages/kotak-tindakan.service';
import { LedgerService } from '../packages/ledger.service';
import { AgentApprovalsController, bacaPerintah } from './agent-approvals.controller';
import { AgentApprovalsService, isoZona } from './agent-approvals.service';

// Pembersihan pengajuan usang diuji di spec masing-masing; di sini antrean dibaca apa adanya.
jest.mock('../bookings/tutup-pembatalan-usang', () => ({ tutupPembatalanUsang: jest.fn(async () => 0) }));
jest.mock('../bookings/tutup-ubah-jadwal-usang', () => ({ tutupUbahJadwalUsang: jest.fn(async () => 0) }));

const TOKEN = 'lorium-test-token-0123456789abcdef0123456789';
const ACTOR = '00000000-0000-4000-8000-00000000a001';
const MEMBER = '00000000-0000-4000-8000-00000000a002';
const ADMIN = '00000000-0000-4000-8000-00000000a003';
const BRANCH = '00000000-0000-4000-8000-00000000b001';
const SLOT_A = '00000000-0000-4000-8000-00000000c001';
const SLOT_B = '00000000-0000-4000-8000-00000000c002';
const BOOKING = '00000000-0000-4000-8000-00000000d001';
const CPKG = '00000000-0000-4000-8000-00000000e001';
const LATE = '00000000-0000-4000-8000-00000000f001';
const ADJ = '00000000-0000-4000-8000-00000000f002';
const RESCH = '00000000-0000-4000-8000-00000000f003';
const now = new Date('2026-12-11T03:00:00Z');

type Row = Record<string, any>;

/** Database tiruan berstatus: cukup untuk service agen dan service domain yang dipanggilnya. */
function fakeDb() {
  const users: Row[] = [
    { id: ACTOR, displayName: 'Reyner', role: 'SUPER_OWNER', status: 'ACTIVE', ownedBranches: [] },
    { id: MEMBER, displayName: 'Mia', role: 'CUSTOMER', status: 'ACTIVE', ownedBranches: [] },
    { id: ADMIN, displayName: 'Admin MK', role: 'ADMIN', status: 'ACTIVE', ownedBranches: [] },
  ];
  const branch = { id: BRANCH, name: 'Muara Karang', timezone: 'Asia/Jakarta' };
  const classType = { id: 'ct-1', name: 'Reformer Group', modality: 'GROUP' };
  const slots: Row[] = [
    { id: SLOT_A, branchId: BRANCH, classTypeId: 'ct-1', startAt: new Date('2026-12-12T02:00:00Z'), endAt: new Date('2026-12-12T02:50:00Z'), status: 'PUBLISHED', version: 1, capacity: 8, bookedCount: 3, instructorId: null },
    { id: SLOT_B, branchId: BRANCH, classTypeId: 'ct-1', startAt: new Date('2026-12-13T02:00:00Z'), endAt: new Date('2026-12-13T02:50:00Z'), status: 'PUBLISHED', version: 1, capacity: 8, bookedCount: 1, instructorId: null },
  ];
  const cpkg: Row = {
    id: CPKG, userId: MEMBER, packageId: 'pkg-1', purchaseId: 'pur-1', totalSessions: 10, remainingSessions: 4, usedSessions: 6,
    validFrom: new Date('2026-11-01T00:00:00Z'), validUntil: new Date('2027-01-31T00:00:00Z'), status: 'ACTIVE', updatedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const bookings: Row[] = [
    { id: BOOKING, bookingNumber: 'BKG-V1-00000001', classSlotId: SLOT_A, branchId: BRANCH, userId: MEMBER, customerPackageId: CPKG, status: 'ATTENDED', bookedAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), cancelledAt: null, cancelledById: null },
  ];
  const adjusts: Row[] = [
    { id: LATE, customerPackageId: CPKG, bookingId: BOOKING, reason: 'Sakit demam, ada surat dokter', sessionCount: 1, status: 'PENDING', requestedById: MEMBER, approvedById: null, reasonCode: 'LATE_CANCELLATION', decisionCode: null, decisionNote: null, decisionReason: null, version: 1, createdAt: new Date('2026-12-11T01:00:00Z'), decidedAt: null },
    { id: ADJ, customerPackageId: CPKG, bookingId: null, reason: 'Sesi hilang saat migrasi', sessionCount: 2, status: 'PENDING', requestedById: ADMIN, approvedById: null, reasonCode: 'SYSTEM_CORRECTION', decisionCode: null, decisionNote: null, decisionReason: null, version: 3, createdAt: new Date('2026-12-11T00:30:00Z'), decidedAt: null },
  ];
  const reschedules: Row[] = [
    { id: RESCH, bookingId: BOOKING, sourceSlotId: SLOT_A, targetSlotId: SLOT_B, requestedById: MEMBER, status: 'PENDING', reason: 'CUSTOMER_SCHEDULE_CONFLICT', requestedAt: new Date('2026-12-11T02:00:00Z') },
  ];
  const ledger: Row[] = [];
  const audit: Row[] = [];

  const user = (id: string) => users.find((u) => u.id === id) ?? null;
  const slot = (id: string) => {
    const s = slots.find((x) => x.id === id)!;
    return { ...s, classType, branch };
  };
  const paket = () => ({
    ...cpkg,
    user: user(cpkg.userId),
    package: { id: 'pkg-1', name: 'Reformer 10x', branchId: BRANCH, classTypeId: null, isMultiBranch: false, branch: { id: BRANCH, name: branch.name }, classType: null },
    purchase: { id: 'pur-1', branchId: BRANCH, branch: { id: BRANCH, name: branch.name } },
  });
  const booking = (id: string | null) => {
    const b = bookings.find((x) => x.id === id);
    return b ? { ...b, user: user(b.userId), classSlot: slot(b.classSlotId), customerPackage: paket(), attendance: null } : null;
  };
  const adjust = (r: Row) => ({
    ...r,
    requestedBy: user(r.requestedById),
    approvedBy: r.approvedById ? user(r.approvedById) : null,
    customerPackage: paket(),
    booking: booking(r.bookingId),
  });
  const ubah = (r: Row) => ({ ...r, booking: booking(r.bookingId), sourceSlot: slot(r.sourceSlotId), targetSlot: slot(r.targetSlotId) });
  const cocok = (r: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === 'OR') return (v as Row[]).some((w) => cocok(r, w));
      if (k === 'AND') return (v as Row[]).every((w) => cocok(r, w));
      if (k === 'booking') return v?.is?.userId ? bookings.find((b) => b.id === r.bookingId)?.userId === v.is.userId : true;
      if (k === 'createdAt' || k === 'cancelledAt' || k === 'customerPackage' || k === 'sourceSlot') return true;
      if (v && typeof v === 'object' && 'not' in v) return r[k] !== v.not;
      if (v && typeof v === 'object' && 'in' in v) return (v.in as unknown[]).includes(r[k]);
      return r[k] === v;
    });
  const terapkan = (row: Row, data: Row) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'increment' in v) row[k] += v.increment;
      else if (v && typeof v === 'object' && 'decrement' in v) row[k] -= v.decrement;
      else row[k] = v;
    }
  };

  const db: Row = {
    user: { findUnique: jest.fn(async ({ where }) => user(where.id)) },
    sessionAdjustRequest: {
      findUnique: jest.fn(async ({ where }) => {
        const r = adjusts.find((x) => x.id === where.id);
        return r ? adjust(r) : null;
      }),
      findUniqueOrThrow: jest.fn(async ({ where }) => adjust(adjusts.find((x) => x.id === where.id)!)),
      findMany: jest.fn(async ({ where }) => adjusts.filter((r) => cocok(r, where)).map(adjust)),
      count: jest.fn(async ({ where }) => adjusts.filter((r) => cocok(r, where)).length),
      updateMany: jest.fn(async ({ where, data }) => {
        const r = adjusts.find((x) => cocok(x, where));
        if (!r) return { count: 0 };
        terapkan(r, data);
        return { count: 1 };
      }),
    },
    ubahJadwal: {
      findUnique: jest.fn(async ({ where }) => {
        const r = reschedules.find((x) => x.id === where.id);
        return r ? ubah(r) : null;
      }),
      findMany: jest.fn(async ({ where }) => reschedules.filter((r) => cocok(r, where)).map(ubah)),
      update: jest.fn(async ({ where, data }) => {
        const r = reschedules.find((x) => x.id === where.id)!;
        terapkan(r, data);
        return r;
      }),
    },
    pemesananKelas: {
      findUnique: jest.fn(async ({ where }) => booking(where.id)),
      findMany: jest.fn(async ({ where }) =>
        bookings.filter((b) => b.userId === where.userId && b.classSlotId === where.classSlotId).map((b) => ({ id: b.id })),
      ),
      count: jest.fn(async () => 0),
      update: jest.fn(async ({ where, data }) => {
        const b = bookings.find((x) => x.id === where.id)!;
        terapkan(b, { ...data, updatedAt: new Date() });
        return b;
      }),
    },
    slotKelas: {
      update: jest.fn(async ({ where, data }) => terapkan(slots.find((s) => s.id === where.id)!, data)),
    },
    paketPelanggan: {
      findUnique: jest.fn(async () => paket()),
      findUniqueOrThrow: jest.fn(async () => paket()),
      update: jest.fn(async ({ data }) => terapkan(cpkg, { ...data, updatedAt: new Date() })),
    },
    sessionLedger: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }) => {
        const entry = { id: `led-${ledger.length + 1}`, createdAt: new Date(), ...data };
        ledger.push(entry);
        return entry;
      }),
    },
    kehadiranPelanggan: { delete: jest.fn() },
    auditLog: { create: jest.fn(async ({ data }) => audit.push(data)) },
    $queryRaw: jest.fn(async () => [{ sourceSlotId: SLOT_A, targetSlotId: SLOT_B }]),
  };
  db.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(db));
  return { db, adjusts, reschedules, bookings, cpkg, ledgerRows: ledger, audit };
}

function setup() {
  const f = fakeDb();
  const policy = new PolicyService();
  const auditService = new AuditService(f.db as never);
  const ledger = new LedgerService(f.db as never, policy, auditService);
  const reschedules = new ReschedulesService(
    f.db as never,
    new IdempotencyService(f.db as never),
    policy,
    { value: {} } as never,
    auditService,
  );
  const pembatalan = new PembatalanTerlambatService(f.db as never, policy);
  const service = new AgentApprovalsService(
    f.db as never,
    policy,
    auditService,
    new KotakTindakanService(f.db as never, policy, {} as never),
    pembatalan,
    reschedules,
    ledger,
  );
  const controller = new AgentApprovalsController(service, new RateLimitService({} as never));
  return { ...f, service, controller };
}

const req = (authorization?: string, ip = '10.0.0.1') =>
  ({
    header: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
    ip,
    correlationId: 'corr-test',
  }) as never;

beforeEach(() => {
  process.env.AGENT_APPROVAL_TOKEN = TOKEN;
  process.env.AGENT_APPROVAL_ACTOR_USER_ID = ACTOR;
  delete process.env.RATE_LIMIT_DISABLED;
});
afterAll(() => {
  delete process.env.AGENT_APPROVAL_TOKEN;
  delete process.env.AGENT_APPROVAL_ACTOR_USER_ID;
});

describe('agent approvals: token', () => {
  it('404 saat token belum diatur, juga saat token terlalu pendek', async () => {
    const { controller } = setup();
    delete process.env.AGENT_APPROVAL_TOKEN;
    await expect(controller.list(req(`Bearer ${TOKEN}`))).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    process.env.AGENT_APPROVAL_TOKEN = 'short';
    await expect(controller.list(req('Bearer short'))).rejects.toMatchObject({ status: 404 });
  });

  it('401 tanpa token atau dengan token salah; 429 setelah 10 percobaan salah dari alamat yang sama', async () => {
    const { controller } = setup();
    await expect(controller.list(req(undefined, '10.9.9.1'))).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED', status: 401 });
    for (let i = 0; i < 9; i += 1)
      await expect(controller.list(req('Bearer salah', '10.9.9.1'))).rejects.toMatchObject({ status: 401 });
    await expect(controller.list(req('Bearer salah', '10.9.9.1'))).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    // Token benar dari alamat itu tetap jalan: batas hanya untuk percobaan yang gagal.
    await expect(controller.list(req(`Bearer ${TOKEN}`, '10.9.9.1'))).resolves.toHaveProperty('items');
  });

  it('token agen bukan sesi: rute lain (AuthGuard) menolaknya dengan 401', async () => {
    const identities = Object.create(IdentityService.prototype) as IdentityService;
    (identities as unknown as { db: unknown }).db = { userSession: { findUnique: jest.fn(async () => null) } };
    const guard = new AuthGuard(identities);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ header: (n: string) => (n === 'authorization' ? `Bearer ${TOKEN}` : undefined) }),
      }),
    } as never;
    await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'SESSION_REVOKED', status: 401 });
  });

  it('hanya status=pending yang didukung', async () => {
    const { controller } = setup();
    await expect(controller.list(req(`Bearer ${TOKEN}`), 'approved')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('agent approvals: daftar dan detail', () => {
  it('memuat tiga jenis pengajuan dengan bentuk kontrak', async () => {
    const { controller } = setup();
    const { items } = await controller.list(req(`Bearer ${TOKEN}`), 'pending');
    expect(items.map((i) => [i.id, i.type])).toEqual([
      [ADJ, 'session_adjustment'],
      [LATE, 'cancel'],
      [RESCH, 'reschedule'],
    ]);
    const cancel = items.find((i) => i.id === LATE)!;
    expect(cancel).toMatchObject({
      status: 'pending',
      createdAt: '2026-12-11T01:00:00.000Z',
      requestedBy: { name: 'Mia', role: 'CUSTOMER' },
      branch: { id: BRANCH, name: 'Muara Karang' },
      member: { id: MEMBER, name: 'Mia' },
      booking: {
        id: BOOKING,
        classType: 'GROUP',
        className: 'Reformer Group',
        startAt: '2026-12-12T09:00:00+07:00',
        endAt: '2026-12-12T09:50:00+07:00',
        participants: [{ name: 'Mia', isGuest: false }],
        seats: 1,
      },
      target: null,
      // Booking V1 yang sudah Hadir: sesinya sudah terpotong, jadi 1 sesi kembali bila disetujui.
      package: { id: CPKG, name: 'Reformer 10x', active: true, sessionsTotal: 10, sessionsLeft: 4, sessionsLeftAfter: 5 },
      reason: 'Sakit demam, ada surat dokter',
      history30d: { cancellationsByMember: 0, lateCancellationsByMember: 0, cancellationsRequestedByAdmin: 0 },
    });
    expect(cancel.version).toMatch(/^[0-9a-f]{24}$/);
    expect(items.find((i) => i.id === RESCH)!.target).toEqual({
      classType: 'GROUP',
      className: 'Reformer Group',
      startAt: '2026-12-13T09:00:00+07:00',
      branch: { id: BRANCH, name: 'Muara Karang' },
    });
    expect(items.find((i) => i.id === ADJ)!.package!.sessionsLeftAfter).toBe(6);
  });

  it('versi berubah saat booking atau paketnya berubah', async () => {
    const { service, bookings, cpkg } = setup();
    const principal = await service.aktor(ACTOR);
    const v1 = (await service.detail(principal, LATE, now)).version;
    expect((await service.detail(principal, LATE, now)).version).toBe(v1);
    cpkg.remainingSessions = 3;
    const v2 = (await service.detail(principal, LATE, now)).version;
    expect(v2).not.toBe(v1);
    bookings[0]!.status = 'BOOKED';
    expect((await service.detail(principal, LATE, now)).version).not.toBe(v2);
  });

  it('id tidak dikenal atau bukan UUID: 404', async () => {
    const { controller } = setup();
    await expect(controller.detail(req(`Bearer ${TOKEN}`), 'abc')).rejects.toMatchObject({ status: 404 });
    await expect(
      controller.detail(req(`Bearer ${TOKEN}`), '00000000-0000-4000-8000-000000000999'),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('agent approvals: keputusan lewat service domain', () => {
  const setuju = { note: 'Surat dokter valid', approvedBy: 'Reyner', code: 'A12' };

  it('approve pembatalan: booking batal, sesi kembali di ledger, audit agen tercatat', async () => {
    const { controller, adjusts, bookings, cpkg, ledgerRows: ledger, audit } = setup();
    const hasil = await controller.approve(req(`Bearer ${TOKEN}`), LATE, setuju);
    expect(hasil.ok).toBe(true);
    expect(hasil.request).toMatchObject({ id: LATE, status: 'approved' });
    expect(adjusts[0]).toMatchObject({ status: 'APPROVED', approvedById: ACTOR, decisionNote: 'Surat dokter valid', version: 2 });
    expect(bookings[0]!.status).toBe('CANCELLED');
    expect(cpkg.remainingSessions).toBe(5);
    expect(ledger).toEqual([expect.objectContaining({ amount: 1, balanceAfter: 5, referenceId: LATE, createdById: ACTOR })]);
    // Audit domain (sama dengan persetujuan manusia) dan audit agen.
    expect(audit.map((a) => a.action)).toEqual(['booking.late_cancellation_approved', 'agent_approval.approved']);
    expect(audit[1]).toMatchObject({
      actorId: ACTOR,
      objectType: 'LateCancellation',
      objectId: LATE,
      targetUserId: MEMBER,
      reason: 'Surat dokter valid',
      correlationId: 'corr-test',
      detail: {
        after: expect.objectContaining({
          actor: 'Lorium atas persetujuan Reyner',
          code: 'A12',
          requestId: LATE,
          note: 'Surat dokter valid',
          status: 'approved',
        }),
      },
    });
  });

  it('reject pembatalan: booking tetap, sesi tidak berubah, alasan tercatat', async () => {
    const { controller, adjusts, bookings, cpkg, ledgerRows: ledger, audit } = setup();
    const hasil = await controller.reject(req(`Bearer ${TOKEN}`), LATE, {
      reason: 'Di luar kebijakan pembatalan',
      approvedBy: 'Reyner',
      code: 'A14',
    });
    expect(hasil.request.status).toBe('rejected');
    expect(adjusts[0]).toMatchObject({ status: 'REJECTED', decisionNote: 'Di luar kebijakan pembatalan' });
    expect(bookings[0]!.status).toBe('ATTENDED');
    expect(cpkg.remainingSessions).toBe(4);
    expect(ledger).toEqual([]);
    expect(audit.at(-1)).toMatchObject({
      action: 'agent_approval.rejected',
      reason: 'Di luar kebijakan pembatalan',
      detail: { after: expect.objectContaining({ actor: 'Lorium atas persetujuan Reyner', code: 'A14', reason: 'Di luar kebijakan pembatalan' }) },
    });
  });

  it('reject reschedule lewat ReschedulesService: status REJECTED, audit domain dan agen', async () => {
    const { controller, reschedules, audit } = setup();
    const hasil = await controller.reject(req(`Bearer ${TOKEN}`), RESCH, {
      reason: 'Kelas tujuan hampir penuh',
      approvedBy: 'Reyner',
      code: 'A14',
      reasonCode: 'TARGET_UNAVAILABLE',
    });
    expect(hasil.request).toMatchObject({ type: 'reschedule', status: 'rejected' });
    expect(reschedules[0]).toMatchObject({ status: 'REJECTED', reason: 'TARGET_UNAVAILABLE' });
    expect(audit.map((a) => a.action)).toEqual(['reschedule.rejected', 'agent_approval.rejected']);
  });

  it('approve penyesuaian sesi lewat LedgerService: saldo bertambah dan tercatat di ledger', async () => {
    const { controller, adjusts, cpkg, ledgerRows: ledger, audit } = setup();
    const hasil = await controller.approve(req(`Bearer ${TOKEN}`), ADJ, { approvedBy: 'Reyner', code: 'A12' });
    expect(hasil.request).toMatchObject({ type: 'session_adjustment', status: 'approved' });
    expect(adjusts[1]).toMatchObject({ status: 'APPROVED', decisionCode: 'CORRECTION_VERIFIED', version: 4 });
    expect(cpkg.remainingSessions).toBe(6);
    expect(ledger).toEqual([expect.objectContaining({ type: 'ADJUST_MANUAL', amount: 2, balanceAfter: 6 })]);
    expect(audit.map((a) => a.action)).toEqual(['SESSION_ADJUSTMENT_APPROVED', 'agent_approval.approved']);
  });

  it('409 bila pengajuan sudah tidak pending; tidak ada perubahan atau audit baru', async () => {
    const { controller, audit } = setup();
    await controller.approve(req(`Bearer ${TOKEN}`), LATE, setuju);
    const jumlahAudit = audit.length;
    await expect(controller.reject(req(`Bearer ${TOKEN}`), LATE, { reason: 'x', approvedBy: 'Reyner', code: 'A14' }))
      .rejects.toMatchObject({ code: 'REQUEST_NOT_PENDING', status: 409, details: [{ field: 'status', issue: 'APPROVED' }] });
    expect(audit.length).toBe(jumlahAudit);
  });

  it('409 bila expectedVersion berbeda; diterima bila sama', async () => {
    const { controller, service, adjusts } = setup();
    await expect(
      controller.approve(req(`Bearer ${TOKEN}`), LATE, { ...setuju, expectedVersion: 'deadbeef' }),
    ).rejects.toMatchObject({ code: 'REQUEST_VERSION_MISMATCH', status: 409 });
    expect(adjusts[0]!.status).toBe('PENDING');
    const versi = (await service.detail(await service.aktor(ACTOR), LATE, now)).version;
    await expect(
      controller.approve(req(`Bearer ${TOKEN}`), LATE, { ...setuju, expectedVersion: versi }),
    ).resolves.toMatchObject({ ok: true });
  });

  it('penyesuaian ditolak tanpa reasonCode: 422, tidak ada perubahan', async () => {
    const { controller, adjusts } = setup();
    await expect(
      controller.reject(req(`Bearer ${TOKEN}`), ADJ, { reason: 'Bukti kurang', approvedBy: 'Reyner', code: 'A14' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'reasonCode', issue: 'REQUIRED' }] });
    expect(adjusts[1]!.status).toBe('PENDING');
  });

  it('batas 30 keputusan per menit', async () => {
    const { controller } = setup();
    let terakhir: unknown;
    for (let i = 0; i < 31; i += 1)
      terakhir = await controller
        .approve(req(`Bearer ${TOKEN}`), '00000000-0000-4000-8000-000000000999', setuju)
        .catch((e: { code: string }) => e.code);
    expect(terakhir).toBe('RATE_LIMITED');
  });
});

describe('validasi badan keputusan', () => {
  it('menolak kolom asing, approvedBy/code kosong, reason kosong saat reject', () => {
    expect(() => bacaPerintah({ approvedBy: 'Reyner', code: 'A12', admin: true }, 'approve')).toThrow(
      expect.objectContaining({ details: [{ field: 'admin', issue: 'UNKNOWN_FIELD' }] }),
    );
    expect(() => bacaPerintah({ code: 'A12' }, 'approve')).toThrow(
      expect.objectContaining({ details: [{ field: 'approvedBy', issue: 'REQUIRED' }] }),
    );
    expect(() => bacaPerintah({ approvedBy: 'Reyner', code: 'A 12' }, 'approve')).toThrow(
      expect.objectContaining({ details: [{ field: 'code', issue: 'INVALID' }] }),
    );
    expect(() => bacaPerintah({ approvedBy: 'Reyner', code: 'A14' }, 'reject')).toThrow(
      expect.objectContaining({ details: [{ field: 'reason', issue: 'REQUIRED' }] }),
    );
    expect(bacaPerintah({ approvedBy: ' Reyner ', code: 'A12', note: ' ok ' }, 'approve')).toEqual({
      approvedBy: 'Reyner',
      code: 'A12',
      text: 'ok',
      expectedVersion: undefined,
      reasonCode: undefined,
    });
  });

  it('isoZona memberi offset zona cabang', () => {
    expect(isoZona(new Date('2026-12-12T02:00:00Z'), 'Asia/Jakarta')).toBe('2026-12-12T09:00:00+07:00');
    expect(isoZona(new Date('2026-12-12T02:00:00Z'), 'Asia/Makassar')).toBe('2026-12-12T10:00:00+08:00');
  });
});
