import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DaftarLaporan } from '@/api-clients/sosial-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { frontendPages } from '../../lib/frontend-pages';
import { LaporanMemberView } from './laporan-member-view';

const daftar = (o: Partial<DaftarLaporan> = {}): DaftarLaporan => ({
  siap: true,
  terbuka: 1,
  laporan: [
    {
      id: 'l1',
      pelapor: { id: 'a1', nama: 'Ani' },
      dilapor: { id: 'b1', nama: 'Budi' },
      cabang: 'Green Garden',
      alasan: 'Mengirim pesan yang tidak sopan',
      pesanTerakhir: [{ dari: 'DILAPOR', isi: '<b>pesan kasar</b>', waktu: '2026-11-29T01:00:00.000Z' }],
      status: 'OPEN',
      dibuatPada: '2026-11-29T02:00:00.000Z',
      ditangani: null,
    },
  ],
  ...o,
});

describe('Laporan member (staf)', () => {
  it('hanya Manager, Owner, Super Owner di registry halaman', () => {
    const halaman = frontendPages.find((p) => p.href === '/workspace/laporan-member')!;
    expect(halaman.capabilities).toEqual(['member-report:manage']);
  });

  it('menampilkan alasan, pesan terakhir sebagai teks, tautan ke data member; tandai selesai wajib catatan', async () => {
    const user = userEvent.setup();
    const client = { daftar: vi.fn().mockResolvedValue(daftar()), tandaiSelesai: vi.fn().mockResolvedValue({}) };
    render(
      <AppFeedbackProvider>
        <LaporanMemberView client={client} />
      </AppFeedbackProvider>,
    );
    expect(await screen.findByText('Mengirim pesan yang tidak sopan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ani' })).toHaveAttribute('href', '/customers/a1');
    expect(screen.getByRole('link', { name: 'Budi' })).toHaveAttribute('href', '/customers/b1');
    // Isi pesan ditampilkan sebagai teks, bukan HTML.
    expect(screen.getByText('<b>pesan kasar</b>')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Belum ditangani/ })).toHaveTextContent('1');

    await user.click(screen.getByRole('button', { name: 'Tandai selesai' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan dan tandai selesai' }));
    expect(client.tandaiSelesai).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/5 sampai 500 karakter, misalnya/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Catatan tindakan/), 'Member ditegur lewat telepon');
    await user.click(within(dialog).getByRole('button', { name: 'Simpan dan tandai selesai' }));
    expect(client.tandaiSelesai).toHaveBeenCalledWith('l1', 'Member ditegur lewat telepon');
    expect(await screen.findByText('Laporan dari Ani ditandai selesai.')).toBeInTheDocument();
    expect(client.daftar).toHaveBeenCalledTimes(2);
  });

  it('tab Selesai memuat laporan yang sudah ditangani', async () => {
    const user = userEvent.setup();
    const client = {
      daftar: vi.fn(async (s: string) =>
        s === 'HANDLED'
          ? daftar({ terbuka: 0, laporan: [{ ...daftar().laporan[0]!, status: 'HANDLED', ditangani: { oleh: 'Manager GG', pada: '2026-11-30T02:00:00.000Z', catatan: 'Sudah ditegur' } }] })
          : daftar({ terbuka: 0, laporan: [] }),
      ),
      tandaiSelesai: vi.fn(),
    };
    render(
      <AppFeedbackProvider>
        <LaporanMemberView client={client} />
      </AppFeedbackProvider>,
    );
    expect(await screen.findByText('Tidak ada laporan yang menunggu.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Selesai' }));
    expect(await screen.findByText(/Ditangani Manager GG, .*: Sudah ditegur/)).toBeInTheDocument();
  });
});
