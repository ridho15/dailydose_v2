import { PolicyService } from './policy.service';

/**
 * Audit BugHunter: member bisa mengganti cabang pilihannya sendiri. Izin member (`package:read`, `ledger:read`)
 * tidak boleh berubah menjadi cakupan cabang staf, kalau tidak member lolos laporan retensi/riwayat paket
 * cabang mana pun (dan member tanpa cabang malah terbaca "semua cabang").
 */
describe('member tidak punya cakupan cabang staf', () => {
  const policy = new PolicyService();
  const access = (branchId: string | null) =>
    policy.resolveAccess('member-1', [{ role: 'CUSTOMER', branchId }]);
  const principal = (branchId: string | null) => {
    const a = access(branchId);
    return { capabilities: a.capabilities, branchIds: a.branchIds, capabilityGrants: a.grants, roles: [] };
  };

  it('izin member tetap ada untuk data miliknya sendiri', () => {
    expect(access('gg').capabilities).toEqual(expect.arrayContaining(['package:read', 'ledger:read', 'customer:self']));
  });

  it.each(['gg', null])('cabang pilihan %s tidak memberi grant atau cabang staf', (branchId) => {
    const a = access(branchId);
    expect(a.grants).toEqual([]);
    expect(a.branchIds).toEqual([]);
    expect(a.capabilities).not.toContain('branch:all');
    expect(policy.hasCapability(principal(branchId), 'package:read', 'gg')).toBe(false);
    expect(policy.capabilityBranchScope(principal(branchId), 'ledger:read')).toEqual({ all: false, included: [], excluded: [] });
  });

  it('staf cabang tetap berlingkup cabangnya', () => {
    const a = policy.resolveAccess('admin-1', [{ role: 'ADMIN', branchId: 'gg' }]);
    const p = { capabilities: a.capabilities, branchIds: a.branchIds, capabilityGrants: a.grants, roles: [] };
    expect(a.branchIds).toEqual(['gg']);
    expect(policy.hasCapability(p, 'ledger:read', 'gg')).toBe(true);
    expect(policy.hasCapability(p, 'ledger:read', 'mk')).toBe(false);
  });
});
