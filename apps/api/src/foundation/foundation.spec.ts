import { ConflictException, ForbiddenException } from '@nestjs/common';
import { BranchContextService } from './branch-context.service';
import { IdempotencyService } from './idempotency.service';

describe('foundation controls', () => {
  it('does not treat a requested branch as authority', () =>
    expect(() =>
      new BranchContextService().requireAuthorizedBranch(
        { userId: 'u', authorizedBranchIds: ['a'] },
        'b',
      ),
    ).toThrow(ForbiddenException));

  // Hash sha256 dari JSON.stringify({ a: 1 }).
  const HASH = '015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862';
  const tersimpan = (over: Record<string, unknown> = {}) => ({
    requestHash: HASH,
    status: 'COMPLETED',
    responseStatus: 201,
    responseBody: JSON.stringify({ body: { ok: true }, headers: { location: '/resource/1' } }),
    expiresAt: new Date(Date.now() + 60_000),
    ...over,
  });
  const siapkan = (klaim: number, baris: unknown[] = []) => {
    const tx = { $executeRaw: jest.fn().mockResolvedValue(klaim), $queryRaw: jest.fn().mockResolvedValue(baris) };
    const prisma = { $transaction: (work: (t: unknown) => unknown) => work(tx) };
    return { tx, service: new IdempotencyService(prisma as never) };
  };

  it('kunci yang sama diulang: balasan tersimpan di database diputar ulang, aksi tidak dijalankan lagi', async () => {
    const { service } = siapkan(0, [tersimpan()]);
    const aksi = jest.fn(async () => ({ status: 500, body: {} }));
    const result = await service.execute(
      { scope: 'test', key: 'replay-db', payload: { a: 1 }, ttlMs: 1000, leaseMs: 100 },
      aksi,
    );
    expect(result).toEqual({ status: 201, body: { ok: true }, headers: { location: '/resource/1' }, replay: true });
    expect(aksi).not.toHaveBeenCalled();
  });

  it('kunci yang sama dengan isi berbeda ditolak', async () => {
    const { service } = siapkan(0, [tersimpan({ requestHash: 'berbeda' })]);
    await expect(
      service.execute(
        { scope: 'test', key: 'beda-isi', payload: { a: 1 }, ttlMs: 1000, leaseMs: 100 },
        async () => ({ status: 200, body: {} }),
      ),
    ).rejects.toThrow('IDEMPOTENCY_PAYLOAD_MISMATCH');
  });

  it('klaim baru: kunci ditulis sebelum aksi dan balasan disimpan di transaksi yang sama', async () => {
    const { tx, service } = siapkan(1);
    const aksi = jest.fn(async () => ({ status: 201, body: { id: 'b-1' } }));
    const result = await service.execute(
      { scope: 'test', key: 'klaim-baru', payload: { a: 1 }, ttlMs: 1000, leaseMs: 100 },
      aksi,
    );
    expect(result).toEqual({ status: 201, body: { id: 'b-1' }, replay: false });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(aksi.mock.invocationCallOrder[0]!);
    expect(tx.$executeRaw.mock.calls[1]!.slice(1)).toEqual(
      expect.arrayContaining([201, JSON.stringify({ body: { id: 'b-1' } })]),
    );
  });

  it('aksi gagal: balasan tidak disimpan sehingga permintaan boleh diulang', async () => {
    const { tx, service } = siapkan(1);
    await expect(
      service.execute(
        { scope: 'test', key: 'aksi-gagal', payload: { a: 1 }, ttlMs: 1000, leaseMs: 100 },
        async () => {
          throw new ConflictException('CLASS_CAPACITY_FULL');
        },
      ),
    ).rejects.toThrow('CLASS_CAPACITY_FULL');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
