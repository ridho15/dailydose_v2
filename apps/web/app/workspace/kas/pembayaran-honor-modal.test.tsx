import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StatusHonorBulan } from '@/api-clients/keuangan-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { PembayaranHonorSection } from './pembayaran-honor';

const NOW = new Date('2026-11-30T05:00:00Z').getTime();
const status: StatusHonorBulan = {
  periode: '2026-10',
  siap: true,
  baris: [
    {
      instructorId: 'i1',
      nama: 'Viola',
      honorRp: 1_200_000,
      rekening: null,
      status: 'BELUM',
      pembayaran: null,
      selisihRp: 0,
    },
  ],
  totalHonorRp: 1_200_000,
  totalDibayarRp: 0,
};

describe('Modal catat transfer honor', () => {
  it('Esc menutup modal; saat menyimpan Esc dan klik ulang dikunci (tidak ada pengiriman ganda)', async () => {
    const user = userEvent.setup();
    let selesai: (v: { dibayar: number; totalRp: number }) => void = () => undefined;
    const client = {
      statusPembayaranHonor: vi.fn().mockResolvedValue(status),
      catatPembayaranHonor: vi.fn(() => new Promise<{ dibayar: number; totalRp: number }>((r) => (selesai = r))),
    };
    render(
      <AppFeedbackProvider>
        <PembayaranHonorSection client={client} now={NOW} />
      </AppFeedbackProvider>,
    );
    const tombol = await screen.findByRole('button', { name: 'Catat transfer (1)' });
    await user.click(tombol);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(tombol);
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText(/Bukti transfer/), new File(['x'], 'b.png', { type: 'image/png' }));
    const simpan = within(dialog).getByRole('button', { name: /Simpan dan beri tahu instruktur/ });
    await user.click(simpan);
    await user.click(simpan);
    await user.keyboard('{Escape}');
    // Tunggu melewati animasi keluar modal: dialog yang ditutup sudah hilang dari DOM saat ini.
    await new Promise((r) => setTimeout(r, 800));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Tanggal transfer/)).toBeDisabled();
    expect(client.catatPembayaranHonor).toHaveBeenCalledTimes(1);
    selesai({ dibayar: 1, totalRp: 1_200_000 });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
