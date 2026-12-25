import { PolicyService } from './policy.service';
import { UserAdministrationService } from './user-administration.service';

const admin = {
  sessionId: 's',
  userId: 'admin-1',
  roles: [{ role: 'ADMIN', branchId: 'mk' }],
  capabilities: ['customer:credential:initialize', 'customer:manage'],
  branchIds: ['mk'],
} as never;

function setup(
  target: { role: string; status: string; preferredBranchId?: string | null; _count?: { bookings: number; purchases: number } } | null,
  terkait: { booking?: boolean; pembelian?: boolean } = {},
) {
  const tx = { user: { update: jest.fn() }, userSession: { updateMany: jest.fn() } };
  const db = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue(target ? { id: 't1', preferredBranchId: 'mk', _count: { bookings: 0, purchases: 0 }, ...target } : null),
    },
    pemesananKelas: { findMany: jest.fn().mockResolvedValue(terkait.booking ? [{ userId: 't1' }] : []) },
    pembelian: { findMany: jest.fn().mockResolvedValue(terkait.pembelian ? [{ userId: 't1' }] : []) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    auditLog: { create: jest.fn() },
  };
  return {
    tx,
    service: new UserAdministrationService(db as never, new PolicyService(), {} as never),
  };
}

describe('resetPasswordDirect oleh admin cabang', () => {
  it('admin bisa mengganti kata sandi akun member yang aktif', async () => {
    const { tx, service } = setup({ role: 'CUSTOMER', status: 'ACTIVE' });
    await expect(
      service.resetPasswordDirect(admin, 't1', 'SandiBaru123', 'c'),
    ).resolves.toMatchObject({
      status: 'PASSWORD_RESET_SUCCESS',
    });
    expect(tx.user.update).toHaveBeenCalled();
  });

  it('admin tidak bisa mengganti kata sandi akun staf', async () => {
    const { tx, service } = setup({ role: 'MANAGER', status: 'ACTIVE' });
    await expect(
      service.resetPasswordDirect(admin, 't1', 'SandiBaru123', 'c'),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('akun yang benar-benar nonaktif mendapat pesan yang jujur', async () => {
    const { service } = setup({ role: 'CUSTOMER', status: 'INACTIVE' });
    await expect(
      service.resetPasswordDirect(admin, 't1', 'SandiBaru123', 'c'),
    ).rejects.toMatchObject({
      code: 'CUSTOMER_NOT_ACTIVE',
    });
  });

  it('admin tidak bisa mengganti kata sandi member cabang lain', async () => {
    const { tx, service } = setup({
      role: 'CUSTOMER',
      status: 'ACTIVE',
      preferredBranchId: 'gg',
      _count: { bookings: 3, purchases: 1 },
    });
    await expect(service.resetPasswordDirect(admin, 't1', 'SandiBaru123', 'c')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('admin bisa mengganti kata sandi member cabang lain yang pernah booking di cabangnya', async () => {
    const { tx, service } = setup(
      { role: 'CUSTOMER', status: 'ACTIVE', preferredBranchId: 'gg', _count: { bookings: 3, purchases: 0 } },
      { booking: true },
    );
    await service.resetPasswordDirect(admin, 't1', 'SandiBaru123', 'c');
    expect(tx.user.update).toHaveBeenCalled();
  });
});

describe('updateUserRoles', () => {
  it('akun dengan user:admin tidak bisa mengubah perannya sendiri', async () => {
    const update = jest.fn();
    const service = new UserAdministrationService({ user: { update } } as never, new PolicyService(), {} as never);
    const diriSendiri = {
      sessionId: 's',
      userId: 'u-1',
      roles: [{ role: 'ADMIN', branchId: 'mk' }],
      capabilities: ['user:admin'],
      branchIds: ['mk'],
    } as never;
    await expect(
      service.updateUserRoles(diriSendiri, 'u-1', { roles: [{ role: 'SUPER_OWNER' }], reason: 'naik peran' }, 'c'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(update).not.toHaveBeenCalled();
  });
});
