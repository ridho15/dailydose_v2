import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StatusHonorBulan } from '@/api-clients/keuangan-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { PembayaranHonorSection, pilihanBulan } from './pembayaran-honor';

const NOW = new Date('2026-12-01T03:00:00Z').getTime();
const status = (o: Partial<StatusHonorBulan> = {}): StatusHonorBulan => ({
  periode: '2026-11',
  siap: true,
  baris: [
    { instructorId: 'i1', nama: 'Viola', honorRp: 1_200_000, rekening: { bankName: 'BCA', akhiran: '7890' }, status: 'BELUM', pembayaran: null, selisihRp: 0 },
    { instructorId: 'i2', nama: 'Budi', honorRp: 800_000, rekening: null, status: 'BELUM', pembayaran: null, selisihRp: 0 },
    {
      instructorId: 'i3',
      nama: 'Sari',
      honorRp: 500_000,
      rekening: null,
      status: 'DIBAYAR',
      pembayaran: { id: 'p3', jumlahRp: 450_000, dibayarPada: '2026-11-30T03:00:00.000Z', batchId: 'b0' },
      selisihRp: 50_000,
    },
  ],
  totalHonorRp: 2_500_000,
  totalDibayarRp: 450_000,
  ...o,
});
const tampil = (client: any) =>
  render(
    <AppFeedbackProvider>
      <PembayaranHonorSection client={client} now={NOW} />
    </AppFeedbackProvider>,
  );

describe('PembayaranHonorSection', () => {
  it('bawaan bulan lalu; yang belum dibayar tercentang, yang sudah dibayar menampilkan nominal, selisih, dan bukti', async () => {
    const client = { statusPembayaranHonor: vi.fn().mockResolvedValue(status()), catatPembayaranHonor: vi.fn() };
    tampil(client);
    expect(await screen.findByText('Viola')).toBeInTheDocument();
    expect(client.statusPembayaranHonor).toHaveBeenCalledWith('2026-11');
    expect(screen.getByRole('checkbox', { name: 'Bayar Viola' })).toBeChecked();
    expect(screen.getByText(/Sudah dibayar Rp 450.000 ·/)).toBeInTheDocument();
    expect(screen.getByText('Sudah dibayar Rp 450.000 dari Rp 2.500.000')).toBeInTheDocument();
    expect(screen.getByText(/Honor berubah \+Rp 50.000/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bukti' })).toHaveAttribute('href', '/api/v1/instructor-payouts/p3/proof');
    expect(screen.getByRole('button', { name: 'Catat transfer (2)' })).toBeEnabled();
  });

  it('bukti wajib; menyimpan instruktur terpilih dengan satu bukti lalu memuat ulang', async () => {
    const user = userEvent.setup();
    const client = {
      statusPembayaranHonor: vi.fn().mockResolvedValue(status()),
      catatPembayaranHonor: vi.fn().mockResolvedValue({ dibayar: 1, totalRp: 1_200_000 }),
    };
    tampil(client);
    await user.click(await screen.findByRole('checkbox', { name: 'Bayar Budi' }));
    await user.click(screen.getByRole('button', { name: 'Catat transfer (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/1 instruktur, total Rp 1.200.000/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Simpan dan beri tahu instruktur' }));
    expect(client.catatPembayaranHonor).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Unggah bukti transfer dulu/)).toBeInTheDocument();

    const berkas = new File(['%PDF-1.4'], 'bukti.pdf', { type: 'application/pdf' });
    await user.upload(within(dialog).getByLabelText(/Bukti transfer/), berkas);
    await user.click(within(dialog).getByRole('button', { name: 'Simpan dan beri tahu instruktur' }));
    expect(client.catatPembayaranHonor).toHaveBeenCalledWith({ period: '2026-11', instructorIds: ['i1'], bukti: berkas });
    expect(await screen.findByText(/1 instruktur tercatat sudah dibayar \(Rp 1.200.000\)/)).toBeInTheDocument();
    expect(client.statusPembayaranHonor).toHaveBeenCalledTimes(2);
  });

  it('tabel belum dibuat: tombol mati dan penjelasan tampil', async () => {
    tampil({ statusPembayaranHonor: vi.fn().mockResolvedValue(status({ siap: false })), catatPembayaranHonor: vi.fn() });
    expect(await screen.findByText(/tabel pembayaran_honor belum dibuat/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Catat transfer/ })).toBeDisabled();
  });

  it('enam bulan terakhir menurut jam Jakarta', () => {
    expect(pilihanBulan(Date.parse('2026-11-30T18:00:00Z'))).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']);
  });
});
