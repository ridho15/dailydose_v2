import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LabaCabangView, type RincianLaba } from './laba-cabang-view';

vi.mock('../../session-context', () => ({
  useSessionContext: () => ({
    status: 'authenticated',
    activeBranchId: 'untar',
    session: { branches: [{ id: 'untar', name: 'Daily Dose Untar', code: 'DD-UT' }] },
  }),
}));

const rincian: RincianLaba = {
  period: '2026-12',
  cabang: { id: 'untar', name: 'Daily Dose Untar' },
  laba: {
    pendapatanPaketRp: 6_350_000,
    penjualanMinumanRp: 50_000,
    modalSesiRp: 1_680_000,
    pengeluaranRp: 400_000,
    labaRp: 4_320_000,
  },
  cocok: true,
  paket: [
    { packageId: 'p10', nama: 'Reformer 10x', transaksi: 2, sesi: 20, pendapatanRp: 6_000_000, pendapatanPerSesiRp: 300_000, sesiModal: 20, modalRp: 1_600_000 },
  ],
  modal: { metode: 'PAKET_TERJUAL', sesiTerjual: 21, modalTerjualRp: 1_680_000, modalBalikRp: 0, sesiTerpakai: 0, sesiTanpaModal: 0, modalSesiRp: 1_680_000 },
  pengeluaranPerKategori: [{ kategori: 'LISTRIK', jumlah: 1, amountRp: 400_000 }],
  pengeluaran: [{ id: 'c1', tanggal: '2026-12-10', kategori: 'LISTRIK', keterangan: 'Token listrik', amountRp: 400_000 }],
  feeInstruktur: {
    totalRp: 250_000,
    koreksiJamRp: 0,
    kelasTarifBelumDipasang: 0,
    sesi: [{ slotId: 's1', mulai: '2026-12-03T01:00:00.000Z', kelas: 'Reformer', instruktur: 'Instruktur Contoh', jam: 1, feePerJamRp: 250_000, feeRp: 250_000 }],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe('Laba cabang', () => {
  it('memuat cabang sendiri, menampilkan susunan laba dan rinciannya', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => rincian });
    vi.stubGlobal('fetch', fetchMock);
    render(<LabaCabangView />);
    expect(await screen.findByText('Rincian cocok dengan laba')).toBeVisible();
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/branch-profit-detail\?branchId=untar&period=\d{4}-\d{2}/);
    const susunan = screen.getByText('Laba').closest('dl') as HTMLElement;
    expect(within(susunan).getByText(/4\.320\.000/)).toBeVisible();
    expect(within(susunan).getByText(/1\.680\.000/)).toBeVisible();
    expect(screen.getAllByText('Reformer 10x').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Token listrik').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Instruktur Contoh').length).toBeGreaterThan(0);
    // Satu cabang: tidak ada pemilih cabang.
    expect(screen.queryByText('Pilih cabang...')).toBeNull();
  });

  it('rincian tidak cocok diberi peringatan', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ...rincian, cocok: false }) }));
    render(<LabaCabangView />);
    expect(await screen.findByText('Rincian tidak cocok dengan laba. Laporkan ke Super Owner.')).toBeVisible();
  });

  it('403 dijelaskan dengan penyebab dan solusi', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }));
    render(<LabaCabangView />);
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak punya akses ke keuangan cabang ini');
  });

  it('server tidak terjangkau', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    render(<LabaCabangView />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Tidak bisa terhubung ke server');
  });
});
