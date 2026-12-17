import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppFeedbackProvider } from '../components/app-feedback';
import { ApiError } from '../lib/api-client';
import { KunciBatalPanel, type KunciBatalClient } from './kunci-batal-panel';

const cabang = 'a1000000-0000-4000-8000-000000000004';

function tampilkan(client: KunciBatalClient, canManage = true) {
  return render(
    <AppFeedbackProvider>
      <KunciBatalPanel branchId={cabang} canManage={canManage} client={client} />
    </AppFeedbackProvider>,
  );
}

describe('Panel kunci pembatalan < 12 jam', () => {
  it('Owner mengunci lewat konfirmasi, lalu status berubah menjadi Dikunci', async () => {
    const user = userEvent.setup();
    const client: KunciBatalClient = {
      status: vi.fn().mockResolvedValue({ branchId: cabang, aktif: false, tersedia: true }),
      ubah: vi.fn().mockResolvedValue({ branchId: cabang, aktif: true, tersedia: true }),
    };
    tampilkan(client);
    expect(await screen.findByText('Bisa diajukan')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Kunci pembatalan kurang dari 12 jam' }));
    const dialog = await screen.findByRole('dialog', { name: 'Kunci pembatalan kurang dari 12 jam?' });
    await user.click(within(dialog).getByRole('button', { name: 'Kunci pembatalan' }));
    await waitFor(() => expect(client.ubah).toHaveBeenCalledWith(cabang, true));
    expect(await screen.findByText('Dikunci')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Buka pengajuan pembatalan' })).toBeVisible();
  });

  it('batal di dialog konfirmasi tidak mengubah apa pun', async () => {
    const user = userEvent.setup();
    const client: KunciBatalClient = {
      status: vi.fn().mockResolvedValue({ branchId: cabang, aktif: false, tersedia: true }),
      ubah: vi.fn(),
    };
    tampilkan(client);
    await user.click(await screen.findByRole('button', { name: 'Kunci pembatalan kurang dari 12 jam' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(client.ubah).not.toHaveBeenCalled();
  });

  it('staf tanpa hak ubah hanya melihat status; tabel belum dibuat diberi penjelasan', async () => {
    const lihat: KunciBatalClient = {
      status: vi.fn().mockResolvedValue({ branchId: cabang, aktif: true, tersedia: true }),
      ubah: vi.fn(),
    };
    const { unmount } = tampilkan(lihat, false);
    expect(await screen.findByText('Dikunci')).toBeVisible();
    expect(screen.queryByRole('button', { name: /pembatalan/ })).not.toBeInTheDocument();
    unmount();

    tampilkan({ status: vi.fn().mockResolvedValue({ branchId: cabang, aktif: false, tersedia: false }), ubah: vi.fn() });
    expect(await screen.findByText(/tabel kunci_batal_cabang belum dibuat/)).toBeVisible();
  });

  it('gagal menyimpan karena tabel belum ada: pesan menyebut penyebab dan solusi', async () => {
    const user = userEvent.setup();
    const client: KunciBatalClient = {
      status: vi.fn().mockResolvedValue({ branchId: cabang, aktif: false, tersedia: true }),
      ubah: vi.fn().mockRejectedValue(new ApiError('x', 503, null, 'LATE_CANCELLATION_LOCK_UNAVAILABLE')),
    };
    tampilkan(client);
    await user.click(await screen.findByRole('button', { name: 'Kunci pembatalan kurang dari 12 jam' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Kunci pembatalan' }));
    expect(await screen.findByText(/Jalankan SQL di docs\/DEPLOY.md bagian "Kunci pembatalan", lalu coba lagi/)).toBeVisible();
    expect(screen.getByText('Bisa diajukan')).toBeVisible();
  });
});
