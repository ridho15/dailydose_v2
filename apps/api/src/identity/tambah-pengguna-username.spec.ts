import { PolicyService } from './policy.service';
import { UserAdministrationService } from './user-administration.service';

// Tambah Pengguna Baru (14 Desember 2026): username bisa diisi langsung, email opsional.
const superOwner = {
  sessionId: 's',
  userId: '00000000-0000-4000-8000-000000000001',
  roles: [{ role: 'SUPER_OWNER', branchId: null }],
  capabilities: ['user:admin', 'branch:all'],
  branchIds: [],
} as never;
const untar = '00000000-0000-4000-8000-000000000009';

function setup(ada: { email?: boolean; username?: boolean } = {}) {
  const db = {
    user: {
      findUnique: jest.fn().mockResolvedValue(ada.email ? { id: 'x' } : null),
      findFirst: jest.fn().mockImplementation(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(where.username && ada.username ? { id: 'y' } : null),
      ),
      create: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...data, profile: null, createdAt: new Date(), updatedAt: new Date() }),
      ),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const service = new UserAdministrationService(db as never, new PolicyService(), {} as never);
  return { db, service };
}

describe('Tambah Pengguna Baru: username dan email opsional', () => {
  it('membuat Finance cabang dengan username saja, tanpa email', async () => {
    const { db, service } = setup();
    await service.inviteUser(
      superOwner,
      {
        username: ' Finance.Untar ',
        displayName: 'Finance Untar',
        password: 'rahasia-untar-1',
        roleAssignments: [{ role: 'FINANCE', branchId: untar }],
      },
      'c',
    );
    expect(db.user.create.mock.calls[0]![0].data).toMatchObject({
      email: null,
      username: 'finance.untar',
      role: 'FINANCE',
      preferredBranchId: untar,
    });
  });

  it('menolak bila email dan username dua-duanya kosong', async () => {
    const { db, service } = setup();
    await expect(
      service.inviteUser(superOwner, { email: ' ', username: '', password: 'rahasia-untar-1' }, 'c'),
    ).rejects.toMatchObject({ status: 422, details: [{ field: 'username', issue: 'EMAIL_OR_USERNAME_REQUIRED' }] });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('tanpa email, kata sandi awal wajib (tidak ada login Google atau reset email)', async () => {
    const { service } = setup();
    await expect(service.inviteUser(superOwner, { username: 'finance.untar' }, 'c')).rejects.toMatchObject({
      details: [{ field: 'password', issue: 'REQUIRED_WITHOUT_EMAIL' }],
    });
  });

  it('username tidak valid atau sudah dipakai ditolak dengan nama kolomnya', async () => {
    await expect(
      setup().service.inviteUser(superOwner, { username: 'a b', password: 'rahasia-untar-1' }, 'c'),
    ).rejects.toMatchObject({ details: [{ field: 'username', issue: 'INVALID' }] });
    await expect(
      setup({ username: true }).service.inviteUser(superOwner, { username: 'finance.untar', password: 'rahasia-untar-1' }, 'c'),
    ).rejects.toMatchObject({ status: 409, details: [{ field: 'username', issue: 'ALREADY_EXISTS' }] });
    await expect(
      setup({ email: true }).service.inviteUser(superOwner, { email: 'a@b.test' }, 'c'),
    ).rejects.toMatchObject({ status: 409, details: [{ field: 'email', issue: 'ALREADY_EXISTS' }] });
  });

  it('cara lama (email saja) tetap jalan', async () => {
    const { db, service } = setup();
    await service.inviteUser(superOwner, { email: 'Sarah@DailyDose.test', roles: ['ADMIN'], branchIds: [untar] }, 'c');
    expect(db.user.create.mock.calls[0]![0].data).toMatchObject({ email: 'sarah@dailydose.test', username: null });
  });
});
