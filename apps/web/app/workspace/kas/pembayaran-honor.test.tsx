import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StatusHonorBulan } from '@/api-clients/keuangan-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { ApiError } from '../../lib/api-client';
import { galatTanggalTransfer, PembayaranHonorSection, pilihanBulan } from './pembayaran-honor';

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
    // Tanggal transfer bawaan hari ini menurut WIB (1 Des 03.00 UTC = 1 Des WIB).
    expect(within(dialog).getByLabelText(/Tanggal transfer/)).toHaveValue('2026-12-01');
    expect(client.catatPembayaranHonor).toHaveBeenCalledWith({
      period: '2026-11',
      instructorIds: ['i1'],
      bukti: berkas,
      tanggalTransfer: '2026-12-01',
    });
    expect(await screen.findByText(/1 instruktur tercatat sudah dibayar \(Rp 1.200.000\)/)).toBeInTheDocument();
    expect(client.statusPembayaranHonor).toHaveBeenCalledTimes(2);
  });

  it('tanggal transfer wajib, tidak boleh setelah hari ini atau sebelum bulan honor; tanggal sah dikirim', async () => {
    const user = userEvent.setup();
    const client = {
      statusPembayaranHonor: vi.fn().mockResolvedValue(status()),
      catatPembayaranHonor: vi.fn().mockResolvedValue({ dibayar: 2, totalRp: 2_000_000 }),
    };
    tampil(client);
    await user.click(await screen.findByRole('button', { name: 'Catat transfer (2)' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText(/Tanggal transfer/);
    expect(input).toHaveAttribute('min', '2026-11-01');
    expect(input).toHaveAttribute('max', '2026-12-01');
    expect(input).toBeRequired();
    await user.upload(within(dialog).getByLabelText(/Bukti transfer/), new File(['x'], 'b.png', { type: 'image/png' }));
    const simpan = within(dialog).getByRole('button', { name: 'Simpan dan beri tahu instruktur' });
    for (const [nilai, pesan] of [
      ['2026-12-02', /tidak boleh setelah hari ini/],
      ['2026-10-31', /tidak boleh sebelum 1 November 2026/],
      ['', /Isi tanggal transfer/],
    ] as const) {
      await user.clear(input);
      if (nilai) await user.type(input, nilai);
      await user.click(simpan);
      expect(within(dialog).getByText(pesan)).toBeInTheDocument();
    }
    expect(client.catatPembayaranHonor).not.toHaveBeenCalled();
    await user.type(input, '2026-11-30');
    await user.click(simpan);
    expect(client.catatPembayaranHonor).toHaveBeenCalledTimes(1);
    expect(client.catatPembayaranHonor.mock.calls[0]![0]).toMatchObject({ tanggalTransfer: '2026-11-30' });
  });

  it('galat server tampil dengan sebab dan solusi (422 tanggal, 409 tanpa cabang, 401, 500)', async () => {
    const user = userEvent.setup();
    const gagal = [
      new ApiError('x', 422, { error: { code: 'VALIDATION_ERROR' }, issues: [{ field: 'tanggalTransfer', issue: 'FUTURE' }] }),
      new ApiError('x', 409, { error: { code: 'PAYOUT_REJECTED' }, issues: [{ field: 'i1', issue: 'NO_BRANCH' }] }),
      new ApiError('x', 401, null),
      new ApiError('x', 500, null),
    ];
    const client = {
      statusPembayaranHonor: vi.fn().mockResolvedValue(status()),
      catatPembayaranHonor: vi.fn(async () => {
        throw gagal.shift();
      }),
    };
    tampil(client);
    await user.click(await screen.findByRole('button', { name: 'Catat transfer (2)' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText(/Bukti transfer/), new File(['x'], 'b.png', { type: 'image/png' }));
    const simpan = within(dialog).getByRole('button', { name: 'Simpan dan beri tahu instruktur' });
    for (const pesan of [/Tanggal transfer tidak boleh setelah hari ini/, /tidak punya cabang/, /Sesi Anda berakhir/, /Server sedang bermasalah/]) {
      await user.click(simpan);
      expect(await within(dialog).findByText(pesan)).toBeInTheDocument();
      // Satu pesan galat saja (tidak menumpuk).
      expect(within(dialog).getAllByRole('alert')).toHaveLength(1);
    }
  });

  it('peringatan transfer lama tanpa rincian cabang', async () => {
    tampil({ statusPembayaranHonor: vi.fn().mockResolvedValue(status({ tanpaRincian: 2 })), catatPembayaranHonor: vi.fn() });
    expect(await screen.findByText(/2 transfer bulan ini dicatat sebelum ada rincian per cabang/)).toBeInTheDocument();
  });

  it('aturan tanggal transfer', () => {
    expect(galatTanggalTransfer('2026-11-30', '2026-11', '2026-12-01')).toBe('');
    expect(galatTanggalTransfer('2026-12-01', '2026-11', '2026-12-01')).toBe('');
    expect(galatTanggalTransfer('2026-12-02', '2026-11', '2026-12-01')).toMatch(/setelah hari ini/);
    expect(galatTanggalTransfer('2026-10-31', '2026-11', '2026-12-01')).toMatch(/sebelum 1 November 2026/);
  });

  it('tabel belum dibuat: tombol mati dan penjelasan tampil', async () => {
    tampil({ statusPembayaranHonor: vi.fn().mockResolvedValue(status({ siap: false })), catatPembayaranHonor: vi.fn() });
    expect(await screen.findByText(/pembayaran_honor_cabang belum\s+dibuat/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Catat transfer/ })).toBeDisabled();
  });

  it('enam bulan terakhir menurut jam Jakarta', () => {
    expect(pilihanBulan(Date.parse('2026-11-30T18:00:00Z'))).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']);
  });
});
