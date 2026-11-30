import { PolicyService } from '../identity/policy.service';
import { inisial, SosialMemberService } from './sosial-member.service';

const member = { sessionId: 's', userId: 'u1', capabilities: ['customer:self'], branchIds: [], roles: [{ role: 'CUSTOMER', branchId: null }] } as never;
const manager = { sessionId: 's', userId: 'm1', capabilities: ['member-report:manage'], branchIds: ['gg'], roles: [{ role: 'MANAGER', branchId: 'gg' }] } as never;

describe('SosialMemberService tanpa tabel', () => {
  // Server yang belum menjalankan SQL DEPLOY.md: model Prisma ada di klien tetapi tabelnya belum.
  const service = new SosialMemberService({ user: { findMany: jest.fn() } } as never, new PolicyService());

  it('ringkasan kosong dengan siap = false, aksi ditolak 503, laporan staf kosong', async () => {
    expect(await service.ringkasan(member)).toMatchObject({ siap: false, sekelas: [], teman: [], belumDibaca: 0 });
    expect(await service.jumlahBaru(member)).toEqual({ ajakan: 0, pesan: 0 });
    await expect(service.aturTampil(member, { tampil: true })).rejects.toMatchObject({ response: 'SOCIAL_UNAVAILABLE', status: 503 });
    await expect(service.kirimPesan(member, '00000000-0000-4000-8000-000000000001', { isi: 'hai' })).rejects.toMatchObject({ status: 503 });
    expect(await service.daftarLaporan(manager)).toEqual({ siap: false, terbuka: 0, laporan: [] });
  });

  it('rute member hanya untuk pelanggan; laporan hanya untuk member-report:manage', async () => {
    await expect(service.ringkasan(manager)).rejects.toMatchObject({ response: 'FORBIDDEN' });
    await expect(service.daftarLaporan(member)).rejects.toMatchObject({ response: 'FORBIDDEN' });
  });

  it('inisial dari nama depan dan belakang', () => {
    expect(inisial('Ani Putri Lestari')).toBe('AL');
    expect(inisial('citra')).toBe('C');
    expect(inisial('  ')).toBe('?');
  });
});
