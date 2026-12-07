import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PantauChatClient } from '@/api-clients/sosial-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { frontendPages, menuStaf } from '../../lib/frontend-pages';
import { PantauChatView } from './pantau-chat-view';

const ani = { id: 'a1', nama: 'Ani' };
const budi = { id: 'b1', nama: 'Budi' };

function klien(over: Partial<PantauChatClient> = {}): PantauChatClient {
  return {
    percakapan: vi.fn().mockResolvedValue({
      siap: true,
      items: [
        {
          a: ani,
          b: budi,
          jumlahPesan: 2,
          pesanTerakhir: { dariId: 'b1', isi: '<b>sampai jumpa</b>', dikirimPada: '2026-12-05T03:00:00.000Z' },
          pertemanan: 'BERTEMAN',
          diblokirOleh: [],
        },
      ],
      nextCursor: null,
    }),
    pertemanan: vi.fn().mockResolvedValue({
      siap: true,
      items: [
        { id: 'p1', pengajak: ani, diajak: budi, status: 'MENUNGGU', diajakPada: '2026-12-04T03:00:00.000Z', dijawabPada: null },
      ],
      nextCursor: null,
    }),
    isi: vi.fn().mockResolvedValue({
      a: ani,
      b: budi,
      pesan: [
        { id: 'm1', dariId: 'a1', isi: 'Halo Budi', dikirimPada: '2026-12-05T02:00:00.000Z', dibacaPada: '2026-12-05T02:01:00.000Z' },
        { id: 'm2', dariId: 'b1', isi: '<b>sampai jumpa</b>', dikirimPada: '2026-12-05T03:00:00.000Z', dibacaPada: null },
      ],
      nextCursor: null,
    }),
    ...over,
  };
}

const tanpaCari = vi.fn().mockResolvedValue({ items: [] });

describe('Pantau chat member (Super Owner)', () => {
  it('di registry halaman hanya untuk izin member-chat:monitor', () => {
    const halaman = frontendPages.find((p) => p.href === '/workspace/pantau-chat')!;
    expect(halaman.capabilities).toEqual(['member-chat:monitor']);
    expect(halaman.roleRelevance).toEqual(['SUPER_OWNER']);
  });

  it('menampilkan percakapan, membuka isi chat sebagai teks, dan tab pertemanan', async () => {
    const user = userEvent.setup();
    const client = klien();
    render(
      <AppFeedbackProvider>
        <PantauChatView client={client} cariMember={tanpaCari} />
      </AppFeedbackProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Semua percakapan' }));
    expect(await screen.findByText('2 pesan · terakhir', { exact: false })).toBeVisible();
    expect(client.percakapan).toHaveBeenLastCalledWith({ memberId: undefined, cursor: undefined, aktif: false });
    expect(screen.getByText('Berteman')).toBeVisible();
    expect(screen.getAllByText('<b>sampai jumpa</b>')[0]).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Baca chat' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chat Ani dan Budi' });
    expect(await within(dialog).findByText('Halo Budi')).toBeVisible();
    expect(within(dialog).getByText('<b>sampai jumpa</b>')).toBeVisible();
    expect(client.isi).toHaveBeenCalledWith('a1', 'b1', undefined);
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Pertemanan' }));
    expect(await screen.findByText('Ajakan menunggu')).toBeVisible();
    expect(client.pertemanan).toHaveBeenCalledWith({ memberId: undefined, cursor: undefined });
  });

  it('memuat halaman berikutnya dengan kursor dari server', async () => {
    const user = userEvent.setup();
    const percakapan = vi
      .fn()
      .mockResolvedValueOnce({ siap: true, items: [{ a: ani, b: budi, jumlahPesan: 1, pesanTerakhir: null, pertemanan: 'TIDAK_BERTEMAN', diblokirOleh: ['Ani'] }], nextCursor: 'k2' })
      .mockResolvedValueOnce({ siap: true, items: [{ a: budi, b: { id: 'c1', nama: 'Citra' }, jumlahPesan: 4, pesanTerakhir: null, pertemanan: 'BERTEMAN', diblokirOleh: [] }], nextCursor: null });
    render(<PantauChatView client={klien({ percakapan })} cariMember={tanpaCari} />);
    expect(await screen.findByText('Diblokir oleh Ani')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Muat lebih banyak' }));
    expect(await screen.findByText('Citra')).toBeVisible();
    expect(percakapan).toHaveBeenLastCalledWith({ memberId: undefined, cursor: 'k2', aktif: true });
    expect(screen.queryByRole('button', { name: 'Muat lebih banyak' })).not.toBeInTheDocument();
  });

  it('tabel belum dibuat: keterangan jelas, bukan daftar kosong', async () => {
    render(
      <PantauChatView
        client={klien({ percakapan: vi.fn().mockResolvedValue({ siap: false, items: [], nextCursor: null }) })}
        cariMember={tanpaCari}
      />,
    );
    expect(await screen.findByText(/Fitur teman member belum aktif di server/)).toBeVisible();
  });

  it('satu klik: halaman langsung membuka chat aktif 24 jam dengan isi pesan terbaru', async () => {
    const percakapan = vi.fn().mockResolvedValue({
      siap: true,
      items: [
        {
          a: ani,
          b: budi,
          jumlahPesan: 3,
          pesanTerakhir: { dariId: 'b1', isi: 'oke sampai besok', dikirimPada: '2026-12-07T03:00:00.000Z' },
          pesanTerbaru: [
            { id: 'm1', dariId: 'a1', isi: 'besok kelas jam 7?', dikirimPada: '2026-12-07T02:00:00.000Z' },
            { id: 'm2', dariId: 'b1', isi: 'oke sampai besok', dikirimPada: '2026-12-07T03:00:00.000Z' },
          ],
          pertemanan: 'BERTEMAN',
          diblokirOleh: [],
        },
      ],
      nextCursor: null,
    });
    render(<PantauChatView client={klien({ percakapan })} cariMember={tanpaCari} />);
    expect(await screen.findByText('besok kelas jam 7?')).toBeVisible();
    expect(screen.getByText('oke sampai besok')).toBeVisible();
    expect(screen.getByText('3 pesan dalam 24 jam', { exact: false })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Aktif 24 jam' })).toHaveAttribute('aria-pressed', 'true');
    expect(percakapan).toHaveBeenCalledWith({ memberId: undefined, cursor: undefined, aktif: true });
  });

  it('menu utama Super Owner memuat Chat member', () => {
    const menu = menuStaf({ roles: ['SUPER_OWNER'], capabilities: ['member-chat:monitor'] });
    expect(menu?.utama.map((m) => m.href)).toContain('/workspace/pantau-chat');
    expect(menuStaf({ roles: ['OWNER'], capabilities: ['member-report:manage'] })?.utama.map((m) => m.href) ?? []).not.toContain('/workspace/pantau-chat');
  });
});
