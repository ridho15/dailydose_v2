import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LedgerBalance } from '@/api-clients/ledger-client';
import type { CustomerOrder } from '@/api-clients/order-client';
import { CustomerPackagesView, sejak } from './packages-view';

// Cabang utama member menentukan katalog paket perpanjangan yang dimuat.
vi.mock('../../session-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../session-context')>()),
  useSessionContext: () => ({ session: { branches: [{ id: 'branch-1', name: 'Untar' }], preferredBranch: { id: 'branch-1' } } }),
}));

const paket = (over: Partial<LedgerBalance> = {}): LedgerBalance =>
  ({
    id: 'cp-1',
    branchId: 'branch-1',
    status: 'ACTIVE',
    activationDate: new Date('2026-01-01'),
    expiryAt: new Date('2099-12-01'),
    ledgerBalance: 10,
    reserved: 0,
    available: 10,
    packageName: 'Paket 1',
    branchName: 'Untar',
    ...over,
  }) as LedgerBalance;

const pesanan = (over: Partial<CustomerOrder> = {}): CustomerOrder =>
  ({
    id: 'ord-1',
    branchId: 'branch-1',
    branchName: 'Untar',
    packageName: 'FLASH SALE 10.10',
    payableAmountRp: 850221,
    status: 'PENDING',
    submittedAt: new Date(Date.now() - 4 * 3_600_000),
    decidedAt: null,
    expiresAt: null,
    paymentProofId: 'proof-1',
    activation: null,
    ...over,
  }) as CustomerOrder;

function setup({
  items = [] as LedgerBalance[],
  orders = [] as CustomerOrder[],
  ledgerList,
}: {
  items?: LedgerBalance[];
  orders?: CustomerOrder[];
  ledgerList?: ReturnType<typeof vi.fn>;
} = {}) {
  const ledger = {
    list:
      ledgerList ??
      vi.fn().mockResolvedValue({
        items,
        summary: { packageCount: items.length, ledgerBalance: 0, reserved: 0, available: 0 },
        nextCursor: null,
      }),
  };
  const orderClient = { list: vi.fn().mockResolvedValue({ items: orders, nextCursor: null }) };
  const bookings = { list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) };
  render(
    <CustomerPackagesView
      ledger={ledger as never}
      orders={orderClient as never}
      bookings={bookings as never}
    />,
  );
  return { ledger, orderClient, bookings };
}

describe('Paket Saya (satu tampilan)', () => {
  it('keeps the add-package action and shows the empty state', async () => {
    setup();
    const add = screen.getByRole('link', { name: 'Tambah paket' });
    expect(add).toHaveAttribute('href', '/packages');
    expect(await screen.findByText('Belum ada paket aktif')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Lihat paket' })).toHaveAttribute('href', '/packages');
  });

  it('shows an order under review on the same page with its stage and elapsed time', async () => {
    setup({ orders: [pesanan()] });
    const section = await screen.findByRole('region', { name: 'Pesanan sedang diproses' });
    expect(within(section).getByText('FLASH SALE 10.10')).toBeVisible();
    expect(within(section).getByText('Sedang diperiksa')).toBeVisible();
    expect(within(section).getByText(/Bukti transfer terkirim 4 jam lalu/)).toBeVisible();
    expect(within(section).getByText('Diperiksa studio').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(within(section).getByRole('link', { name: 'Detail pesanan' })).toHaveAttribute(
      'href',
      '/orders/ord-1?returnTo=%2Faccount%2Fpackages',
    );
    expect(screen.getByText('Paket muncul di sini setelah pesanan di atas disetujui.')).toBeVisible();
  });

  it('asks for a new proof when the order needs action, and hides finished orders from the top', async () => {
    setup({
      orders: [
        pesanan({ id: 'ord-2', status: 'ACTION_REQUIRED', packageName: 'Paket Ganti Bukti' }),
        pesanan({ id: 'ord-3', status: 'APPROVED', packageName: 'Paket Lama' }),
      ],
    });
    expect(await screen.findByRole('link', { name: 'Ganti bukti transfer' })).toBeVisible();
    expect(screen.queryByText('Paket Lama')).not.toBeInTheDocument();
    expect(screen.getByText('Riwayat paket dan pesanan')).toBeVisible();
  });

  it('lists active packages with remaining sessions and moves expired ones into history as hangus', async () => {
    setup({
      items: [
        paket({ id: 'a', packageName: 'Paket Reformer Aktif', available: 8 }),
        paket({ id: 'b', packageName: 'Paket Mat Kedaluwarsa', available: 2, expiryAt: new Date('2025-01-01') }),
      ],
    });
    const aktif = await screen.findByRole('region', { name: 'Paket aktif' });
    expect(within(aktif).getByText('Paket Reformer Aktif')).toBeVisible();
    expect(within(aktif).getByText('8')).toBeVisible();
    expect(within(aktif).getByRole('link', { name: 'Booking kelas' })).toHaveAttribute(
      'href',
      '/classes?branch=branch-1#schedule',
    );
    expect(within(aktif).queryByText('Paket Mat Kedaluwarsa')).not.toBeInTheDocument();
    expect(screen.getByText('8 sesi tersisa dari 1 paket aktif.')).toBeVisible();

    await userEvent.click(screen.getByText('Riwayat paket dan pesanan'));
    expect(screen.getByText('Paket Mat Kedaluwarsa')).toBeVisible();
    expect(screen.getByText(/2 sesi hangus/)).toBeVisible();
  });

  it('loads every page of packages instead of paginating', async () => {
    const ledgerList = vi.fn((_branch?: string, cursor?: string) =>
      Promise.resolve({
        items: cursor
          ? [paket({ id: 'p21', packageName: 'Paket 21' })]
          : Array.from({ length: 20 }, (_, i) => paket({ id: `p${i + 1}`, packageName: `Paket ${i + 1}` })),
        summary: { packageCount: 21, ledgerBalance: 0, reserved: 0, available: 0 },
        nextCursor: cursor ? null : 'page-2',
      }),
    );
    setup({ ledgerList });
    expect(await screen.findByText('Paket 21')).toBeVisible();
    expect(screen.getByText('Paket 1')).toBeVisible();
    expect(ledgerList).toHaveBeenCalledTimes(2);
  });
});

describe('sejak', () => {
  it('describes elapsed time in plain Indonesian', () => {
    const now = Date.parse('2026-11-02T10:00:00Z');
    expect(sejak('2026-11-02T09:59:30Z', now)).toBe('baru saja');
    expect(sejak('2026-11-02T09:35:00Z', now)).toBe('25 menit lalu');
    expect(sejak('2026-11-02T06:00:00Z', now)).toBe('4 jam lalu');
    expect(sejak('2026-10-31T10:00:00Z', now)).toBe('2 hari lalu');
  });
});

describe('Paket Saya: paket berakhir yang masih bersisa sesi', () => {
  it('menawarkan Aktifkan lagi dengan harga dan lama perpanjangan, menuju checkout dengan paket itu terpilih', async () => {
    const katalog = {
      list: vi.fn().mockResolvedValue({
        items: [{ id: 'pkg-ext', branchId: 'branch-1', priceRp: 150_000, validityDays: 30, perpanjanganMasaAktif: true }],
      }),
    };
    const ledger = {
      list: vi.fn().mockResolvedValue({
        items: [paket({ id: 'cp-lama', packageName: 'Reformer 8', expiryAt: new Date('2026-11-01'), status: 'EXPIRED', ledgerBalance: 3, available: 3 })],
        summary: { packageCount: 1, ledgerBalance: 3, reserved: 0, available: 3 },
        nextCursor: null,
      }),
    };
    render(
      <CustomerPackagesView
        ledger={ledger as never}
        orders={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        bookings={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        katalog={katalog as never}
        now={new Date('2026-11-26T05:00:00Z').getTime()}
      />,
    );
    const bagian = await screen.findByRole('region', { name: 'Paket berakhir, sesi masih ada' });
    expect(within(bagian).getByText(/Rp150\.000 untuk 30 hari/)).toBeVisible();
    expect(within(bagian).getByText(/Maksimal 3 kali/)).toBeVisible();
    expect(within(bagian).getByRole('link', { name: 'Aktifkan lagi' })).toHaveAttribute(
      'href',
      '/checkout?package=pkg-ext&branch=branch-1&target=cp-lama',
    );
  });

  it('paket hasil migrasi V1 yang sudah berakhir tidak ditawarkan Aktifkan lagi (sisa sesinya diverifikasi admin)', async () => {
    const katalog = {
      list: vi.fn().mockResolvedValue({
        items: [{ id: 'pkg-ext', branchId: 'branch-1', priceRp: 150_000, validityDays: 30, perpanjanganMasaAktif: true }],
      }),
    };
    const ledger = {
      list: vi.fn().mockResolvedValue({
        items: [paket({ id: '50000000-0000-4000-8000-000000017176', packageName: 'Independence Day 5 + 2', expiryAt: new Date('2026-09-18'), status: 'EXPIRED', ledgerBalance: 7, available: 7 })],
        summary: { packageCount: 1, ledgerBalance: 7, reserved: 0, available: 7 },
        nextCursor: null,
      }),
    };
    render(
      <CustomerPackagesView
        ledger={ledger as never}
        orders={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        bookings={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        katalog={katalog as never}
        now={new Date('2026-11-29T05:00:00Z').getTime()}
      />,
    );
    // Tunggu daftar paket dan katalog perpanjangan selesai dimuat sebelum memeriksa bagian yang tidak boleh ada.
    expect((await screen.findAllByText('Independence Day 5 + 2')).length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(katalog.list).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'Paket berakhir, sesi masih ada' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Aktifkan lagi' })).toBeNull();
  });

  it('paket aktif > 14 hari di cabang lain tetap menawarkan Perpanjang masa aktif', async () => {
    const katalog = {
      list: vi.fn((branchId: string) =>
        Promise.resolve({
          items:
            branchId === 'branch-2'
              ? [{ id: 'pkg-ext-2', branchId: 'branch-2', priceRp: 150_000, validityDays: 30, perpanjanganMasaAktif: true }]
              : [],
        }),
      ),
    };
    const ledger = {
      list: vi.fn().mockResolvedValue({
        items: [paket({ id: 'cp-aktif-lama', branchId: 'branch-2', branchName: 'PIK 2', packageName: 'Reformer 10', expiryAt: new Date('2027-02-01'), available: 5 })],
        summary: { packageCount: 1, ledgerBalance: 5, reserved: 0, available: 5 },
        nextCursor: null,
      }),
    };
    render(
      <CustomerPackagesView
        ledger={ledger as never}
        orders={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        bookings={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as never}
        katalog={katalog as never}
        now={new Date('2026-11-26T05:00:00Z').getTime()}
      />,
    );
    const aktif = await screen.findByRole('region', { name: 'Paket aktif' });
    expect(await within(aktif).findByRole('link', { name: 'Perpanjang masa aktif' })).toHaveAttribute(
      'href',
      '/checkout?package=pkg-ext-2&branch=branch-2&target=cp-aktif-lama',
    );
  });

  it('menampilkan informasi maksTeman pada kartu paket member hanya ketika paket boleh bawa teman', async () => {
    setup({
      items: [
        paket({ id: 'cp-teman', packageName: 'Double Trouble Deal', maksTeman: 2 }),
        paket({ id: 'cp-biasa', packageName: 'Paket Solo 4', maksTeman: 0 }),
      ],
    });
    const aktif = await screen.findByRole('region', { name: 'Paket aktif' });
    expect(within(aktif).getByText('Bisa bawa hingga 2 teman per kelas')).toBeVisible();
    expect(within(aktif).queryByText(/Bisa bawa hingga 0 teman/)).toBeNull();
    expect(within(aktif).getAllByText(/Bisa bawa hingga/).length).toBe(1);
  });
});
