import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import type { Aset, AsetClient, IzinAset } from '@/api-clients/aset-client';
import { frontendPages, menuStaf } from '../../lib/frontend-pages';
import { AsetView } from './aset-view';
import { bacaRupiah } from './form-aset';
import { DetailAsetView } from './[id]/detail-aset-view';
import { CetakLabelView } from './label/cetak-label-view';

const push = vi.fn();
let kueri = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => kueri,
}));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,QR') } }));
vi.mock('../../session-context', () => ({
  useSessionContext: () => ({
    activeBranchId: 'gg',
    hasCapability: () => false,
    session: {
      branches: [
        { id: 'gg', name: 'Green Garden' },
        { id: 'bsd', name: 'BSD' },
      ],
    },
  }),
}));

const pecFly: Aset = {
  id: 'a1',
  kode: '47393',
  nama: 'Pec Fly (Rear/Delt)',
  merek: 'DHZ',
  model: 'U2007C',
  label: 'Pec Fly (Rear/Delt) DHZ U2007C',
  branchId: 'gg',
  cabang: 'Green Garden',
  lokasi: 'Lantai 2',
  kondisi: 'BAIK',
  tanggalBeli: null,
  catatan: null,
  dibuatOleh: 'Admin GG',
  dibuatPada: '2026-12-08T01:00:00.000Z',
};

const IZIN_ADMIN: IzinAset = { tambah: true, harga: false, kelola: false };
const IZIN_OWNER: IzinAset = { tambah: true, harga: true, kelola: true };
const IZIN_FINANCE: IzinAset = { tambah: false, harga: true, kelola: false };

function klien(izin: IzinAset, aset: Aset = pecFly, over: Partial<AsetClient> = {}): AsetClient {
  return {
    daftar: vi.fn().mockResolvedValue({
      items: [aset],
      nextCursor: null,
      ringkasan: izin.harga ? { jumlah: 1, totalHargaRp: 35_000_000, tanpaHarga: 0 } : { jumlah: 1 },
      izin,
    }),
    detail: vi.fn().mockResolvedValue({ aset, izin }),
    label: vi.fn().mockResolvedValue({ items: [{ id: aset.id, kode: aset.kode, label: aset.label }] }),
    tambah: vi.fn(async (isian) => ({ ...aset, id: 'a2', kode: isian.kode ?? '47394', nama: String(isian.nama) })),
    ubah: vi.fn(async (_id, isian) => ({ ...aset, ...isian, hargaRp: isian.hargaRp ?? aset.hargaRp })),
    hapus: vi.fn().mockResolvedValue({ ok: true }),
    ...over,
  };
}

beforeEach(() => {
  push.mockReset();
  kueri = new URLSearchParams();
});

describe('Aset equipment', () => {
  it('terdaftar di menu untuk peran yang memegang asset:read', () => {
    const halaman = frontendPages.find((p) => p.href === '/workspace/aset')!;
    expect(halaman.capabilities).toEqual(['asset:read']);
    expect([...halaman.roleRelevance!].sort()).toEqual(['ADMIN', 'FINANCE', 'MANAGER', 'OWNER', 'SUPER_OWNER']);
    expect(menuStaf({ roles: ['OWNER'], capabilities: ['asset:read'] })?.utama.map((m) => m.href)).toContain('/workspace/aset');
  });

  it('admin: bisa tambah, tidak melihat harga, tidak ada tombol ubah atau hapus', async () => {
    const user = userEvent.setup();
    const client = klien(IZIN_ADMIN);
    render(<AsetView client={client} />);
    expect(await screen.findByText('Pec Fly (Rear/Delt) DHZ U2007C')).toBeVisible();
    expect(screen.queryByText('Total nilai aset')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ubah' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Isi harga' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Tambah equipment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tambah equipment' });
    expect(within(dialog).queryByLabelText('Harga (Rp)')).toBeNull();
    await user.type(within(dialog).getByLabelText('Nama equipment', { exact: false }), 'Reformer');
    await user.type(within(dialog).getByLabelText('Merek'), 'Balanced Body');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan aset' }));
    await waitFor(() => expect(client.tambah).toHaveBeenCalledTimes(1));
    const kirim = vi.mocked(client.tambah).mock.calls[0]![0];
    expect(kirim).toMatchObject({ branchId: 'gg', nama: 'Reformer', merek: 'Balanced Body', kondisi: 'BAIK' });
    expect(kirim).not.toHaveProperty('hargaRp');
    expect(kirim).not.toHaveProperty('kode');
    expect(await screen.findByText('Aset 47394 tersimpan', { exact: false })).toBeVisible();
  });

  it('owner: melihat harga dan total, menghapus lewat konfirmasi', async () => {
    const user = userEvent.setup();
    const client = klien(IZIN_OWNER, { ...pecFly, hargaRp: 35_000_000 });
    render(<AsetView client={client} />);
    expect(await screen.findByText('Total nilai aset')).toBeVisible();
    expect(screen.getAllByText('Rp35.000.000', { exact: false }).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('button', { name: 'Hapus' }));
    const dialog = await screen.findByRole('dialog', { name: 'Hapus aset 47393?' });
    await user.click(within(dialog).getByRole('button', { name: 'Hapus aset' }));
    await waitFor(() => expect(client.hapus).toHaveBeenCalledWith('a1'));
    expect(await screen.findByText('Aset 47393 dihapus', { exact: false })).toBeVisible();
  });

  it('finance: hanya mengisi harga, format rupiah dengan titik diterima', async () => {
    const user = userEvent.setup();
    const client = klien(IZIN_FINANCE, { ...pecFly, hargaRp: null });
    render(<AsetView client={client} />);
    expect(await screen.findByText('Harga belum diisi', { exact: false })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Tambah equipment' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Isi harga' }));
    const dialog = await screen.findByRole('dialog', { name: 'Isi harga aset 47393' });
    expect(within(dialog).queryByLabelText('Nama equipment', { exact: false })).toBeNull();
    await user.type(within(dialog).getByLabelText('Harga (Rp)', { exact: false }), '35.500.000');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }));
    await waitFor(() => expect(client.ubah).toHaveBeenCalledWith('a1', { hargaRp: 35_500_000 }));
  });

  it('galat server ditampilkan dengan sebab dan langkah perbaikan', async () => {
    const tolak = new ApiError('x', 409, { error: { code: 'ASSET_CODE_TAKEN', message: 'x' } });
    const user = userEvent.setup();
    const client = klien(IZIN_ADMIN, pecFly, { tambah: vi.fn().mockRejectedValue(tolak) });
    render(<AsetView client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Tambah equipment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tambah equipment' });
    await user.type(within(dialog).getByLabelText('Nama equipment', { exact: false }), 'Reformer');
    await user.type(within(dialog).getByLabelText('Nomor aset', { exact: false }), '47393');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan aset' }));
    expect(await within(dialog).findByText('Nomor aset ini sudah dipakai aset lain', { exact: false })).toBeVisible();
  });

  it('centang beberapa aset lalu cetak label membuka halaman label dengan id terpilih', async () => {
    const user = userEvent.setup();
    render(<AsetView client={klien(IZIN_ADMIN)} />);
    await user.click(await screen.findByLabelText('Pilih aset 47393 untuk cetak label'));
    await user.click(screen.getByRole('button', { name: 'Cetak label' }));
    expect(push).toHaveBeenCalledWith('/workspace/aset/label?ids=a1');
  });

  it('halaman label: nomor, nama, dan QR berisi tautan detail aset', async () => {
    kueri = new URLSearchParams('ids=a1');
    const client = klien(IZIN_ADMIN);
    render(<CetakLabelView client={client} />);
    const label = await screen.findByTestId('label-aset');
    expect(within(label).getByText('47393')).toBeVisible();
    expect(within(label).getByText('Pec Fly (Rear/Delt) DHZ U2007C')).toBeVisible();
    expect(client.label).toHaveBeenCalledWith(['a1']);
    const qrcode = (await import('qrcode')).default;
    await waitFor(() =>
      expect(qrcode.toDataURL).toHaveBeenCalledWith(`${window.location.origin}/workspace/aset/a1`, expect.anything()),
    );
    expect(screen.getByRole('button', { name: 'Cetak 1 label' })).toBeVisible();
  });

  it('halaman detail (hasil pindai QR): aset cabang lain dijawab pesan jelas', async () => {
    const tidakAda = new ApiError('x', 404, { error: { code: 'RESOURCE_NOT_FOUND', message: 'x' } });
    render(<DetailAsetView id="zz" client={klien(IZIN_ADMIN, pecFly, { detail: vi.fn().mockRejectedValue(tidakAda) })} />);
    expect(await screen.findByText('Aset tidak ditemukan, sudah dihapus, atau milik cabang lain', { exact: false })).toBeVisible();
  });

  it('bacaRupiah menerima titik ribuan dan menolak angka minus atau desimal', () => {
    expect(bacaRupiah('35.000.000')).toBe(35_000_000);
    expect(bacaRupiah('Rp 1.500')).toBe(1500);
    expect(bacaRupiah('')).toBeNull();
    expect(bacaRupiah('-5')).toBeNaN();
    expect(bacaRupiah('12,5')).toBeNaN();
  });
});
