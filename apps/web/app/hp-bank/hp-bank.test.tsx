import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotifikasiBankClient } from '@/api-clients/notifikasi-bank-client';
import { HpBankView, type JembatanHpBank, type StatusHp } from './hp-bank-view';

const sesi = vi.hoisted(() => ({ ada: true, roles: ['OWNER'] as string[] }));
vi.mock('../session-context', () => ({
  useSessionContext: () => ({
    activeBranchId: 'untar',
    hasCapability: () => true,
    logout: vi.fn(),
    session: sesi.ada ? { roles: sesi.roles, branches: [{ id: 'untar', name: 'Untar' }] } : null,
  }),
}));

const status = (o: Partial<StatusHp> = {}): StatusHp => ({
  linked: false,
  access: true,
  connectedAt: Date.parse('2026-12-10T02:00:00Z'),
  seenAt: 0,
  sentAt: 0,
  lastCode: 0,
  queue: 0,
  ...o,
});

function jembatan(s: StatusHp, simpan = true): JembatanHpBank {
  return {
    setBankToken: vi.fn(() => simpan),
    openNotificationAccess: vi.fn(),
    openStockAppInfo: vi.fn(),
    bankStatus: vi.fn(() => JSON.stringify(s)),
  };
}

const client = (): NotifikasiBankClient =>
  ({
    hubungkanHp: vi.fn(async () => ({ id: 'hp1', branchId: 'untar', nama: 'HP bank Untar', token: 'tok'.repeat(15), packages: ['com.bca.mybca.omni.android', 'com.bca'] })),
  }) as unknown as NotifikasiBankClient;

describe('HpBankView', () => {
  beforeEach(() => {
    sesi.ada = true;
    sesi.roles = ['OWNER'];
  });

  it('Owner menghubungkan HP: token diserahkan ke aplikasi bersama alamat penerima dan daftar aplikasi bank, tidak ditampilkan', async () => {
    const user = userEvent.setup();
    const j = jembatan(status());
    const c = client();
    render(<HpBankView client={c} jembatan={j} />);
    await user.click(await screen.findByRole('button', { name: 'Hubungkan HP ini' }));
    await waitFor(() => expect(c.hubungkanHp).toHaveBeenCalledWith('untar', 'HP bank Untar'));
    expect(j.setBankToken).toHaveBeenCalledWith('tok'.repeat(15), `${window.location.origin}/api/v1/bank-notifications/ingest`, 'com.bca.mybca.omni.android,com.bca');
    expect(await screen.findByText(/HP terhubung ke Untar/)).toBeVisible();
    expect(document.body.textContent).not.toContain('tok'.repeat(15));
  });

  it('aplikasi menolak menyimpan: pesan menyebut sebab dan langkah', async () => {
    const user = userEvent.setup();
    render(<HpBankView client={client()} jembatan={jembatan(status(), false)} />);
    await user.click(await screen.findByRole('button', { name: 'Hubungkan HP ini' }));
    expect(await screen.findByText(/Aplikasi menolak menyimpan sambungan/)).toBeVisible();
  });

  it('tiga baris status: pembaca, terakhir terbaca, terakhir terkirim dengan jawaban server; tanpa nominal', async () => {
    render(<HpBankView client={client()} jembatan={jembatan(status({ linked: true, seenAt: Date.parse('2026-12-10T03:00:00Z'), sentAt: Date.parse('2026-12-10T03:00:02Z'), lastCode: 401 }))} />);
    expect(await screen.findByText('Pembaca notifikasi aktif')).toBeVisible();
    expect(screen.getByText(/Notifikasi bank terakhir terbaca:/)).not.toHaveTextContent('belum ada');
    expect(screen.getByText(/HP dicabut atau belum terhubung/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Hubungkan HP ini' })).toBeNull();
  });

  it('izin belum diberikan dan tombol pembuka setelan memanggil aplikasi', async () => {
    const user = userEvent.setup();
    const j = jembatan(status({ access: false, connectedAt: 0 }));
    render(<HpBankView client={client()} jembatan={j} />);
    expect(await screen.findByText('Izin akses notifikasi belum diberikan')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Buka izin notifikasi' }));
    await user.click(screen.getByRole('button', { name: 'Saklar abu-abu? Buka info aplikasi' }));
    expect(j.openNotificationAccess).toHaveBeenCalled();
    expect(j.openStockAppInfo).toHaveBeenCalled();
  });

  it('belum masuk: tombol Masuk kembali ke halaman ini; Admin tidak bisa menghubungkan', async () => {
    sesi.ada = false;
    const { unmount } = render(<HpBankView client={client()} jembatan={jembatan(status())} />);
    expect(await screen.findByRole('link', { name: 'Masuk' })).toHaveAttribute('href', '/sign-in?returnTo=/hp-bank');
    unmount();
    sesi.ada = true;
    sesi.roles = ['ADMIN'];
    render(<HpBankView client={client()} jembatan={jembatan(status())} />);
    expect(await screen.findByText(/Akun ini tidak bisa menghubungkan HP/)).toBeVisible();
  });

  it('dibuka di browser biasa: penjelasan, tanpa tombol aplikasi', () => {
    render(<HpBankView client={client()} />);
    expect(screen.getByText(/Halaman ini dibuka dari aplikasi Daily Dose HP Bank/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Buka izin notifikasi' })).toBeNull();
  });
});
