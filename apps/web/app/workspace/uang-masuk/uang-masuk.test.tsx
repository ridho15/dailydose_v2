import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { ApiError } from '../../lib/api-client';
import type { NotifikasiBank, NotifikasiBankClient } from '@/api-clients/notifikasi-bank-client';
import { UangMasukView } from './uang-masuk-view';

const sesi = vi.hoisted(() => ({ roles: ['MANAGER'] as string[], caps: ['payment:review', 'purchase:decide'] as string[] }));
vi.mock('../../session-context', () => ({
  useSessionContext: () => ({
    activeBranchId: 'untar',
    hasCapability: (c: string) => sesi.caps.includes(c),
    session: { roles: sesi.roles, branches: [{ id: 'untar', name: 'Untar' }] },
  }),
}));

const pesanan = (id: string, invoice: string, nama = 'Ayu') => ({
  id,
  invoiceNumber: invoice,
  customerName: nama,
  packageName: 'Reformer 8x',
  totalAmountRp: 1_140_123,
  status: 'PENDING',
  createdAt: '2026-12-10T02:00:00Z',
});
const notif = (o: Partial<NotifikasiBank> = {}): NotifikasiBank => ({
  id: 'n1',
  branchId: 'untar',
  aplikasi: 'myBCA',
  hpNama: 'HP BCA Untar',
  diterimaAt: '2026-12-10T02:30:00Z',
  nominalRp: 1_140_123,
  pengirim: '**NI ****ANI',
  teks: 'Financial Diary: Pemasukan sebesar IDR 1,140,123.00',
  status: 'cocok',
  dicocokkanOleh: 'Otomatis',
  dicocokkanAt: '2026-12-10T02:30:01Z',
  pesanan: pesanan('p1', 'INV-UNTAR-1'),
  kandidat: [],
  ...o,
});

function setup(over: Partial<NotifikasiBankClient> = {}) {
  const client: NotifikasiBankClient = {
    daftar: vi.fn(async (status) =>
      status === 'sudah_dibayar'
        ? { tersedia: true, items: [notif()], jumlah: { sudahDibayar: 1, perluDicek: 1 } }
        : {
            tersedia: true,
            items: [notif({ id: 'n2', status: 'perlu_dicek', pesanan: null, kandidat: [pesanan('p2', 'INV-A'), pesanan('p3', 'INV-B', 'Bunga')] })],
            jumlah: { sudahDibayar: 1, perluDicek: 1 },
          },
    ),
    konfirmasi: vi.fn(async () => ({})),
    pasangkan: vi.fn(async () => ({})),
    bukanPenjualan: vi.fn(async () => ({})),
    bukaLagi: vi.fn(async () => ({})),
    daftarHp: vi.fn(async () => ({ tersedia: true, items: [] })),
    hubungkanHp: vi.fn(),
    cabutHp: vi.fn(async () => ({})),
    ...over,
  };
  render(
    <AppFeedbackProvider>
      <UangMasukView client={client} />
    </AppFeedbackProvider>,
  );
  return client;
}

describe('UangMasukView', () => {
  beforeEach(() => {
    sesi.roles = ['MANAGER'];
    sesi.caps = ['payment:review', 'purchase:decide'];
  });

  it('Sudah dibayar: menampilkan nominal, pesanan, dan Konfirmasi lewat dialog yang mengirim id pesanan', async () => {
    const user = userEvent.setup();
    const client = setup();
    expect(await screen.findByText('INV-UNTAR-1', { exact: false })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Sudah dibayar (1)' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: 'Konfirmasi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/INV-UNTAR-1 atas nama Ayu/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Konfirmasi' }));
    await waitFor(() => expect(client.konfirmasi).toHaveBeenCalledWith('p1'));
    expect(await screen.findByText('Pembayaran dikonfirmasi. Paket member sudah aktif.')).toBeVisible();
  });

  it('Admin melihat daftar tetapi tidak punya tombol Konfirmasi', async () => {
    sesi.roles = ['ADMIN'];
    sesi.caps = ['payment:review'];
    setup();
    expect(await screen.findByText('Konfirmasi dilakukan Manager atau Super Owner.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Konfirmasi' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'HP bank' })).toBeNull();
  });

  it('Perlu dicek: pilih salah satu pesanan bernominal sama lalu Pasangkan; galat server ditampilkan dengan sebab', async () => {
    const user = userEvent.setup();
    const pasangkan = vi.fn(async () => {
      throw new ApiError('x', 422, { details: [{ field: 'purchase', issue: 'AMOUNT_MISMATCH' }] }, 'VALIDATION_ERROR');
    });
    const client = setup({ pasangkan });
    await user.click(await screen.findByRole('tab', { name: 'Perlu dicek (1)' }));
    expect(await screen.findByText('2 pesanan bernominal sama. Pilih yang benar.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Pasangkan' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText(/Bunga · INV-B/));
    await user.click(within(dialog).getByRole('button', { name: 'Pasangkan' }));
    await waitFor(() => expect(client.pasangkan).toHaveBeenCalledWith('n2', 'INV-B'));
    expect(await screen.findByText(/Total pesanan itu berbeda dengan nominal uang masuk/)).toBeVisible();
  });

  it('tabel belum dibuat: peringatan menyebut SQL di docs/DEPLOY.md', async () => {
    setup({ daftar: vi.fn(async () => ({ tersedia: false, items: [], jumlah: { sudahDibayar: 0, perluDicek: 0 } })) });
    expect(await screen.findByText(/docs\/DEPLOY.md bagian "HP Notifikasi Bank"/)).toBeVisible();
  });

  it('Owner: tab HP bank menampilkan jam terakhir aktif dan Cabut lewat konfirmasi', async () => {
    sesi.roles = ['OWNER'];
    const user = userEvent.setup();
    const client = setup({
      daftarHp: vi.fn(async () => ({
        tersedia: true,
        items: [{ id: 'hp1', branchId: 'untar', nama: 'HP BCA Untar', dibuatOlehNama: 'Rina', createdAt: '2026-12-01T02:00:00Z', terakhirAktifAt: null }],
      })),
    });
    await user.click(await screen.findByRole('tab', { name: 'HP bank' }));
    expect(await screen.findByText('HP BCA Untar')).toBeVisible();
    expect(screen.getByText('Terakhir aktif -')).toHaveClass('text-dd-danger');
    await user.click(screen.getByRole('button', { name: 'Cabut' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cabut' }));
    await waitFor(() => expect(client.cabutHp).toHaveBeenCalledWith('hp1'));
  });
});
