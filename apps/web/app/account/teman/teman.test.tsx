import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { Percakapan, RingkasanSosial, SosialClient } from '@/api-clients/sosial-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { TemanView } from './teman-view';
import { ChatView } from './[id]/chat-view';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/account/teman' }));

const ani = { id: 'a1', nama: 'Ani Lestari', inisial: 'AL', tahunBergabung: 2025 };
const budi = { id: 'b1', nama: 'Budi Santoso', inisial: 'BS', tahunBergabung: 2026 };
const citra = { id: 'c1', nama: 'Citra', inisial: 'C', tahunBergabung: 2024 };
const kelas = { nama: 'Reformer', mulai: '2026-11-28T01:00:00.000Z' };

const ringkasan = (o: Partial<RingkasanSosial> = {}): RingkasanSosial => ({
  siap: true,
  tampil: true,
  kelasTerhadiri: 2,
  sekelas: [
    { ...ani, hubungan: 'BELUM', ajakanId: null, kelasTerakhir: kelas },
    { ...budi, hubungan: 'AJAKAN_MASUK', ajakanId: 'aj1', kelasTerakhir: kelas },
    { ...citra, hubungan: 'TEMAN', ajakanId: null, kelasTerakhir: kelas },
  ],
  ajakanMasuk: [{ id: 'aj1', dari: budi, dikirimPada: '2026-11-29T01:00:00.000Z' }],
  ajakanTerkirim: [],
  teman: [{ ...citra, pesanTerakhir: { isi: 'Sampai besok', dariSaya: false, dikirimPada: '2026-11-29T01:00:00.000Z' }, belumDibaca: 2 }],
  diblokir: [],
  belumDibaca: 2,
  ...o,
});

function klien(o: Partial<SosialClient> = {}): SosialClient {
  return {
    ringkasan: vi.fn().mockResolvedValue(ringkasan()),
    jumlahBaru: vi.fn(),
    aturTampil: vi.fn().mockResolvedValue({ tampil: false }),
    ajak: vi.fn().mockResolvedValue({ id: 'x', status: 'PENDING' }),
    terima: vi.fn().mockResolvedValue({}),
    tolak: vi.fn().mockResolvedValue({}),
    batal: vi.fn().mockResolvedValue({}),
    hapusTeman: vi.fn().mockResolvedValue({}),
    blokir: vi.fn().mockResolvedValue({}),
    bukaBlokir: vi.fn().mockResolvedValue({}),
    laporkan: vi.fn().mockResolvedValue({}),
    percakapan: vi.fn(),
    kirimPesan: vi.fn(),
    ...o,
  };
}

const tampilkan = (node: React.ReactNode) => render(<AppFeedbackProvider>{node}</AppFeedbackProvider>);

describe('Halaman Teman', () => {
  it('tab Sekelas: switch sungguhan, tombol sesuai hubungan, hanya nama/inisial/tahun', async () => {
    const user = userEvent.setup();
    const client = klien();
    tampilkan(<TemanView client={client} tabAwal="sekelas" />);
    const daftar = await screen.findByRole('list', { name: 'Member sekelas' });
    const sw = screen.getByRole('switch', { name: /Tampilkan saya ke member lain/ });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(within(daftar).getByText(/Reformer, .* · bergabung 2025/)).toBeInTheDocument();
    expect(within(daftar).getByRole('button', { name: /Ajak berteman/ })).toBeInTheDocument();
    expect(within(daftar).getByRole('button', { name: 'Terima ajakan' })).toBeInTheDocument();
    expect(within(daftar).getByRole('link', { name: 'Kirim pesan' })).toHaveAttribute('href', '/account/teman/c1');

    await user.click(within(daftar).getByRole('button', { name: /Ajak berteman/ }));
    expect(client.ajak).toHaveBeenCalledWith('a1');
    expect(await screen.findByText('Ajakan terkirim ke Ani Lestari.')).toBeInTheDocument();
    await user.click(sw);
    expect(client.aturTampil).toHaveBeenCalledWith(false);
  });

  it('keadaan kosong menjelaskan sebabnya: switch mati, belum ada kelas, belum ada member lain', async () => {
    const { unmount } = tampilkan(<TemanView client={klien({ ringkasan: vi.fn().mockResolvedValue(ringkasan({ tampil: false, sekelas: [] })) })} tabAwal="sekelas" />);
    expect(await screen.findByText(/Nyalakan .*Tampilkan saya ke member lain.* untuk melihat/)).toBeInTheDocument();
    unmount();
    const k2 = tampilkan(<TemanView client={klien({ ringkasan: vi.fn().mockResolvedValue(ringkasan({ kelasTerhadiri: 0, sekelas: [] })) })} tabAwal="sekelas" />);
    expect(await screen.findByText(/Belum ada kelas yang Anda hadiri dalam 7 hari terakhir/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Buka QR check-in/ })).toHaveAttribute('href', '/account');
    k2.unmount();
    tampilkan(<TemanView client={klien({ ringkasan: vi.fn().mockResolvedValue(ringkasan({ sekelas: [] })) })} tabAwal="sekelas" />);
    expect(await screen.findByText(/Belum ada member lain dari kelas Anda/)).toBeInTheDocument();
  });

  it('tab Ajakan dan Teman: terima, angka belum dibaca, panah kiri/kanan pindah tab', async () => {
    const user = userEvent.setup();
    const client = klien();
    tampilkan(<TemanView client={client} tabAwal="ajakan" />);
    const tabAjakan = await screen.findByRole('tab', { name: /Ajakan/ });
    expect(tabAjakan).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('Ajakan untuk Anda');
    await user.click(screen.getByRole('button', { name: 'Terima' }));
    expect(client.terima).toHaveBeenCalledWith('aj1');
    expect(await screen.findByText('Anda sekarang berteman dengan Budi Santoso.')).toBeInTheDocument();

    tabAjakan.focus();
    await user.keyboard('{ArrowRight}');
    const tabTeman = screen.getByRole('tab', { name: /Teman/ });
    expect(tabTeman).toHaveFocus();
    expect(tabTeman).toHaveAttribute('aria-selected', 'true');
    const baris = screen.getByRole('link', { name: /Citra/ });
    expect(baris).toHaveAttribute('href', '/account/teman/c1');
    expect(within(baris).getByLabelText('2 pesan belum dibaca')).toBeInTheDocument();
  });

  it('galat server tampil dengan sebab dan solusi', async () => {
    const user = userEvent.setup();
    const client = klien({ ajak: vi.fn().mockRejectedValue(new ApiError('x', 422, { error: { code: 'FRIEND_NOT_CLASSMATE' } })) });
    tampilkan(<TemanView client={client} tabAwal="sekelas" />);
    await user.click(await screen.findByRole('button', { name: /Ajak berteman/ }));
    expect(await screen.findByText(/hanya bisa ke member yang check-in di kelas yang sama .* 7 hari terakhir/)).toBeInTheDocument();
  });

  it('fitur belum aktif di server', async () => {
    tampilkan(<TemanView client={klien({ ringkasan: vi.fn().mockResolvedValue(ringkasan({ siap: false })) })} tabAwal="sekelas" />);
    expect(await screen.findByText(/Fitur teman belum aktif/)).toBeInTheDocument();
  });
});

describe('Chat', () => {
  const percakapan = (o: Partial<Percakapan> = {}): Percakapan => ({
    lawan: citra,
    bisaKirim: true,
    pesan: [
      { id: 'p1', dariSaya: false, isi: 'Halo!', dikirimPada: '2026-11-29T01:00:00.000Z', dibacaPada: '2026-11-29T01:01:00.000Z' },
      { id: 'p2', dariSaya: true, isi: 'Halo juga', dikirimPada: '2026-11-29T01:02:00.000Z', dibacaPada: '2026-11-29T01:03:00.000Z' },
    ],
    ...o,
  });

  it('Enter mengirim, Shift+Enter baris baru; "Dibaca" di bawah pesan terakhir milik sendiri', async () => {
    const user = userEvent.setup();
    const client = klien({
      percakapan: vi.fn().mockResolvedValue(percakapan()),
      kirimPesan: vi.fn().mockResolvedValue({ id: 'p3', dariSaya: true, isi: 'Baris 1\nBaris 2', dikirimPada: '2026-11-29T02:00:00.000Z', dibacaPada: null }),
    });
    tampilkan(<ChatView lawanId="c1" client={client} />);
    expect(await screen.findByRole('heading', { name: 'Citra' })).toBeInTheDocument();
    expect(screen.getByText(/· Dibaca/)).toBeInTheDocument();
    const kotak = screen.getByLabelText('Tulis pesan untuk Citra');
    await user.type(kotak, 'Baris 1{Shift>}{Enter}{/Shift}Baris 2');
    expect(kotak).toHaveValue('Baris 1\nBaris 2');
    await user.keyboard('{Enter}');
    expect(client.kirimPesan).toHaveBeenCalledWith('c1', 'Baris 1\nBaris 2');
    expect(await screen.findByText(/Baris 1/)).toBeInTheDocument();
    expect(kotak).toHaveValue('');
    // "Dibaca" pindah: pesan terakhir milik sendiri (p3) belum dibaca.
    expect(screen.queryByText(/· Dibaca/)).toBeNull();
  });

  it('menu: Escape menutup dan fokus kembali; laporkan wajib alasan lalu kembali ke daftar teman', async () => {
    const user = userEvent.setup();
    const client = klien({ percakapan: vi.fn().mockResolvedValue(percakapan()) });
    tampilkan(<ChatView lawanId="c1" client={client} />);
    const tombol = await screen.findByRole('button', { name: 'Pilihan percakapan' });
    await user.click(tombol);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(tombol).toHaveFocus();

    await user.click(tombol);
    await user.click(screen.getByRole('menuitem', { name: 'Laporkan ke manajemen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Kirim laporan' }));
    expect(client.laporkan).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/5 sampai 500 karakter/, { selector: 'p, span, div' })).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Apa yang terjadi/), 'Pesan tidak sopan berulang');
    await user.click(within(dialog).getByRole('button', { name: 'Kirim laporan' }));
    expect(client.laporkan).toHaveBeenCalledWith('c1', 'Pesan tidak sopan berulang');
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith('/account/teman?tab=teman'));
  });

  it('bukan teman lagi: riwayat tampil, kolom ketik diganti penjelasan', async () => {
    tampilkan(<ChatView lawanId="c1" client={klien({ percakapan: vi.fn().mockResolvedValue(percakapan({ bisaKirim: false })) })} />);
    expect(await screen.findByText('Halo!')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Tulis pesan/)).toBeNull();
    expect(screen.getByText(/Kalian tidak lagi berteman/)).toBeInTheDocument();
  });
});
