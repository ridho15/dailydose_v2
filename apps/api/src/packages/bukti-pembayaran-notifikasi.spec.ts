jest.mock('./bukti-aman', () => ({
  ...jest.requireActual('./bukti-aman'),
  idUnggahan: jest.fn(),
  bolehTerimaBukti: () => true,
  pastikanPemilik: jest.fn().mockResolvedValue(undefined),
}));

import { PaymentProofService } from './bukti-pembayaran.service';

/** Finance cabang hanya baca: tugas "Silakan verifikasi" bukti bayar tidak boleh dikirim kepadanya. */
describe('Notifikasi bukti bayar baru', () => {
  it('dikirim ke Admin dan Manager cabang, tidak ke Finance', async () => {
    const db = {
      pembelian: {
        findUnique: jest.fn().mockResolvedValue({ id: 'p1aaaaaaaa', userId: 'member-1', branchId: 'cabang-1' }),
      },
      buktiPembayaran: { upsert: jest.fn().mockResolvedValue({}) },
    };
    const writer = {
      writeForUsersInBranch: jest.fn().mockResolvedValue(undefined),
      writeForUser: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PaymentProofService(
      db as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      undefined,
      writer as never,
    );
    await service.finalize(
      { userId: 'member-1', roles: [], capabilities: [], branchIds: [] } as never,
      '00000000-0000-4000-8000-000000000abc',
      { purchaseId: 'p1aaaaaaaa' },
      'kor-1',
    );
    expect(writer.writeForUsersInBranch).toHaveBeenCalledTimes(1);
    expect(writer.writeForUsersInBranch.mock.calls[0][1]).toMatchObject({
      branchId: 'cabang-1',
      roles: ['ADMIN', 'MANAGER'],
    });
  });
});
