import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppFeedbackProvider } from '../components/app-feedback';
import { PackagesManagementView } from './packages-management-view';
import { browserPackagePromotionClient, promotionFailure } from '@/api-clients/package-promotion-client';
import { browserMasterClient } from '@/api-clients/master-client';

const mockDeletability = vi.fn();
const mockRemove = vi.fn();
vi.mock('../api-clients/lifecycle-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api-clients/lifecycle-client')>();
  return {
    ...actual,
    lifecycleClient: {
      deletability: (...args: unknown[]) => mockDeletability(...args),
      remove: (...args: unknown[]) => mockRemove(...args),
      archive: vi.fn(),
    },
  };
});

const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/workspace/packages',
}));

vi.mock('../components/app-loading', () => ({
  useTrackedRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  foregroundFetch: vi.fn(),
}));

vi.mock('../session-context', () => ({
  useSessionContext: () => ({
    status: 'authenticated',
    activeBranchId: 'branch-1',
    hasCapability: (cap: string) => true,
    session: {
      branches: [
        { id: 'branch-1', name: 'Studio Kebon Jeruk' },
        { id: 'branch-2', name: 'Studio Gading Serpong' },
      ],
    },
  }),
}));

    vi.mock('@/api-clients/package-promotion-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api-clients/package-promotion-client')>()),
  browserPackagePromotionClient: {
    packages: vi.fn(),
    createPackage: vi.fn(),
    updatePackage: vi.fn(),
    revisePackage: vi.fn(),
    transitionPackage: vi.fn(),
    maksTemanKandidat: vi.fn(),
    simpanMaksTemanMassal: vi.fn(),
  },
  promotionFailure: vi.fn((_, fallback) => Promise.resolve(fallback)),
}));

const mockInstrukturList = vi.fn();
vi.mock('../instructors/instructor-client', () => ({
  instructorClient: { list: (...args: unknown[]) => mockInstrukturList(...args) },
}));

vi.mock('@/api-clients/master-client', () => ({
  browserMasterClient: {
    listClassTypes: vi.fn(),
  },
}));

describe('PackagesManagementView duplicate feature', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (browserPackagePromotionClient.packages as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      items: [
        {
          id: 'pkg-1',
          name: '10x Group Reformer',
          businessKey: 'PKG-10X-GROUP',
          sessionCount: 10,
          durationDays: 60,
          priceRp: 1500000,
          effectiveState: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          effectiveUntil: '2026-12-31',
          isMultiBranch: true,
          branchScopes: [],
          classTypeScopes: [{ classTypeId: 'ct-reformer', active: true }],
        },
      ],
      summary: { ACTIVE: 1 },
      page: { hasMore: false, nextCursor: null },
    });
    (browserMasterClient.listClassTypes as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue([
      {
        id: 'ct-reformer',
        name: 'Group Reformer',
        branchScopes: [
          { branchId: 'branch-1', active: true },
          { branchId: 'branch-2', active: true },
        ],
      },
    ]);
  });

  it('renders Duplikasi button and opens create form with pre-filled duplicate template', async () => {
    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );

    expect((await screen.findAllByText('10x Group Reformer'))[0]).toBeInTheDocument();

    const actionMenu = screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!;
    await user.click(actionMenu);

    const duplicateBtn = (await screen.findAllByRole('menuitem', { name: /Duplikasi/i }))[0]!;
    await user.click(duplicateBtn);

    expect(await screen.findByRole('heading', { name: 'Duplikasi paket' })).toBeInTheDocument();
    expect(screen.getByText(/Mode Duplikasi/i)).toBeInTheDocument();

    const nameInput = screen.getByLabelText('Nama paket') as HTMLInputElement;
    expect(nameInput.value).toBe('10x Group Reformer (Salinan)');

    const keyInput = screen.getByLabelText('Business key') as HTMLInputElement;
    expect(keyInput.value).toBe('PKG-10X-GROUP-copy');

    const sessionsInput = screen.getByLabelText('Jumlah sesi') as HTMLInputElement;
    expect(sessionsInput.value).toBe('10');

    const durationInput = screen.getByLabelText('Masa berlaku (hari)') as HTMLInputElement;
    expect(durationInput.value).toBe('60');

    const priceInput = screen.getByLabelText('Harga normal') as HTMLInputElement;
    expect(priceInput.value).toBe('1500000');

    const reasonInput = screen.getByLabelText(/^Alasan/) as HTMLInputElement;
    expect(reasonInput.value).toBe('Duplikasi dari paket 10x Group Reformer');
  });

  it('renders Edit button and opens EditPackageModal, submitting updates successfully', async () => {
    (browserPackagePromotionClient.updatePackage as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      id: 'pkg-1',
      name: '10x Group Reformer Updated',
      version: 1,
    });

    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );

    expect((await screen.findAllByText('10x Group Reformer'))[0]).toBeInTheDocument();

    const actionMenu = screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!;
    await user.click(actionMenu);

    const editBtn = (await screen.findAllByRole('menuitem', { name: /Edit/i }))[0]!;
    await user.click(editBtn);

    expect(await screen.findByRole('heading', { name: 'Ubah Paket: 10x Group Reformer' })).toBeInTheDocument();

    const nameInput = screen.getByLabelText('Nama paket') as HTMLInputElement;
    expect(nameInput.value).toBe('10x Group Reformer');

    const priceInput = screen.getByLabelText('Harga normal') as HTMLInputElement;
    expect(priceInput.value).toBe('1500000');

    const reasonInput = screen.getByLabelText('Alasan perubahan (Audit Log)') as HTMLInputElement;
    await user.type(reasonInput, 'Pembaruan nama paket kuartal 2');

    const submitBtn = screen.getByRole('button', { name: 'Simpan perubahan' });
    await user.click(submitBtn);

    // Confirm dialog button is the last one in DOM
    const confirmBtns = await screen.findAllByRole('button', { name: 'Simpan perubahan' });
    await user.click(confirmBtns[confirmBtns.length - 1]!);

    await waitFor(() => {
      expect(browserPackagePromotionClient.updatePackage).toHaveBeenCalledWith(
        'pkg-1',
        expect.objectContaining({
          name: '10x Group Reformer',
          reason: 'Pembaruan nama paket kuartal 2',
        }),
      );
    });
  });

  it('mengatur maksimal teman per kelas: isi 2 supaya pemilik paket bisa datang bertiga', async () => {
    (browserPackagePromotionClient.updatePackage as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      id: 'pkg-1',
      version: 1,
    });
    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );
    expect((await screen.findAllByText('10x Group Reformer'))[0]).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!);
    await user.click((await screen.findAllByRole('menuitem', { name: /Edit/i }))[0]!);
    const teman = (await screen.findByLabelText('Maksimal teman per kelas')) as HTMLInputElement;
    expect(teman.value).toBe('0');
    await user.clear(teman);
    await user.type(teman, '2');
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Paket bisa bertiga');
    await user.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    const konfirmasi = await screen.findAllByRole('button', { name: 'Simpan perubahan' });
    await user.click(konfirmasi[konfirmasi.length - 1]!);
    await waitFor(() =>
      expect(browserPackagePromotionClient.updatePackage).toHaveBeenCalledWith(
        'pkg-1',
        expect.objectContaining({ maksTeman: 2 }),
      ),
    );
  });

  it('paket khusus instruktur: memilih instruktur lewat pencarian lalu mengirim allowedInstructorIds', async () => {
    (browserPackagePromotionClient.updatePackage as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      id: 'pkg-1',
      version: 1,
    });
    mockInstrukturList.mockResolvedValue({
      items: [
        { id: 'ins-rina', displayName: 'Rina Instruktur', status: 'ACTIVE', assignments: [{ id: 'a1', branch: { id: 'b1', code: 'KJ', name: 'Kebon Jeruk' } }] },
        { id: 'ins-lama', displayName: 'Instruktur Nonaktif', status: 'INACTIVE', assignments: [] },
      ],
      summary: { total: 2 },
      page: { hasMore: false, nextCursor: null },
    });
    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );
    expect((await screen.findAllByText('10x Group Reformer'))[0]).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!);
    await user.click((await screen.findAllByRole('menuitem', { name: /Edit/i }))[0]!);
    await user.click(await screen.findByRole('combobox', { name: 'Khusus instruktur' }));
    await user.type(screen.getByRole('combobox', { name: 'Khusus instruktur' }), 'Rina');
    await user.click(await screen.findByRole('option', { name: /Rina Instruktur/ }));
    expect(screen.queryByRole('option', { name: /Instruktur Nonaktif/ })).not.toBeInTheDocument();
    expect(mockInstrukturList).toHaveBeenCalledWith(expect.objectContaining({ q: 'Rina' }));
    expect(screen.getByText('Paket ini hanya bisa dipakai di kelas yang diajar instruktur terpilih.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Paket khusus Rina');
    await user.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    const konfirmasi = await screen.findAllByRole('button', { name: 'Simpan perubahan' });
    await user.click(konfirmasi[konfirmasi.length - 1]!);
    await waitFor(() =>
      expect(browserPackagePromotionClient.updatePackage).toHaveBeenCalledWith(
        'pkg-1',
        expect.objectContaining({ allowedInstructorIds: ['ins-rina'] }),
      ),
    );
  });

  it('paket khusus instruktur: tampil di daftar paket dan dapat dikosongkan menjadi semua instruktur', async () => {
    (browserPackagePromotionClient.packages as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      items: [
        {
          id: 'pkg-1',
          name: '10x Group Reformer',
          businessKey: 'PKG-10X-GROUP',
          sessionCount: 10,
          durationDays: 60,
          priceRp: 1500000,
          effectiveState: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          effectiveUntil: '2026-12-31',
          isMultiBranch: true,
          branchScopes: [],
          classTypeScopes: [{ classTypeId: 'ct-reformer', active: true }],
          allowedInstructors: [{ id: 'ins-rina', displayName: 'Rina Instruktur' }],
        },
      ],
      summary: { ACTIVE: 1 },
      page: { hasMore: false, nextCursor: null },
    });
    (browserPackagePromotionClient.updatePackage as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      id: 'pkg-1',
      version: 1,
    });
    mockInstrukturList.mockResolvedValue({ items: [], summary: { total: 0 }, page: { hasMore: false, nextCursor: null } });

    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );

    expect(await screen.findByText('Hanya kelas Rina Instruktur')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!);
    await user.click((await screen.findAllByRole('menuitem', { name: /Edit/i }))[0]!);
    await user.click(await screen.findByRole('button', { name: 'Hapus Rina Instruktur' }));
    expect(screen.getByText('Kosongkan bila paket bisa dipakai di kelas instruktur mana pun.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Buka untuk semua instruktur');
    await user.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    const konfirmasi = await screen.findAllByRole('button', { name: 'Simpan perubahan' });
    await user.click(konfirmasi[konfirmasi.length - 1]!);
    await waitFor(() =>
      expect(browserPackagePromotionClient.updatePackage).toHaveBeenCalledWith(
        'pkg-1',
        expect.objectContaining({ allowedInstructorIds: [] }),
      ),
    );
  });

  const openPackageMenu = async (itemName: RegExp) => {
    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );
    expect((await screen.findAllByText('10x Group Reformer'))[0]).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Pilihan tindakan untuk 10x Group Reformer/i })[0]!);
    await user.click((await screen.findAllByRole('menuitem', { name: itemName }))[0]!);
    return user;
  };

  it('deletes a clean package only with a reason, after the server confirms nothing depends on it', async () => {
    mockDeletability.mockResolvedValue({ kind: 'package', id: 'pkg-1', deletable: true, blockers: [] });
    mockRemove.mockResolvedValue({ id: 'pkg-1', deleted: true });
    const user = await openPackageMenu(/Hapus/i);
    expect(await screen.findByRole('heading', { name: 'Hapus paket permanen?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus permanen' })).toBeDisabled();
    await user.type(screen.getByLabelText(/^Alasan/), 'Salah input paket');
    await user.click(screen.getByRole('button', { name: 'Hapus permanen' }));
    await waitFor(() => expect(mockRemove).toHaveBeenCalledWith('package', 'pkg-1', 'Salah input paket'));
  });

  it('explains what blocks deleting a package that has purchases', async () => {
    mockDeletability.mockResolvedValue({
      kind: 'package',
      id: 'pkg-1',
      deletable: false,
      blockers: [{ kind: 'pembelian', label: 'pembelian', count: 4 }],
    });
    await openPackageMenu(/Hapus/i);
    expect(await screen.findByText('Paket belum dapat dihapus')).toBeInTheDocument();
    expect(screen.getByText('Pembelian')).toBeInTheDocument();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('deactivates a package with a typed reason and no invented default', async () => {
    (browserPackagePromotionClient.transitionPackage as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({});
    const user = await openPackageMenu(/^Nonaktifkan$/);
    await user.type(await screen.findByLabelText(/^Alasan/), 'Paket tidak dijual lagi');
    await user.click(screen.getByRole('button', { name: 'Nonaktifkan' }));
    await waitFor(() =>
      expect(browserPackagePromotionClient.transitionPackage).toHaveBeenCalledWith(
        'pkg-1',
        'deactivate',
        undefined, // fixture tanpa versi
        'Paket tidak dijual lagi',
      ),
    );
  });
  it('generates a business key automatically when clicking Generate Otomatis button', async () => {
    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );
    await user.click(await screen.findByRole('button', { name: /Buat paket/i }));
    const generateBtn = await screen.findByRole('button', { name: /Generate Otomatis/i });
    expect(generateBtn).toBeInTheDocument();
    await user.click(generateBtn);
    const input = screen.getByPlaceholderText('Contoh: PKG-10X-GROUP') as HTMLInputElement;
    expect(input.value).toMatch(/^PKG-[A-Z0-9]+-[A-Z0-9]{4}$/);
  });

  it('surfaces real API error via promotionFailure and renders LIVE effectiveState as Aktif', async () => {
    (browserPackagePromotionClient.packages as unknown as { mockResolvedValue(v: unknown): void }).mockResolvedValue({
      items: [
        {
          id: 'pkg-live',
          name: '11.11 TRIO PASS',
          businessKey: 'PKG-NOV26-8Q0F',
          sessionCount: 12,
          durationDays: 30,
          priceRp: 1139981,
          status: 'ACTIVE',
          effectiveState: 'LIVE',
          effectiveFrom: '2026-11-10',
          effectiveUntil: null,
          isMultiBranch: true,
          branchScopes: [],
          classTypeScopes: [],
        },
      ],
      summary: { ACTIVE: 1 },
      page: { hasMore: false, nextCursor: null },
    });
    (browserPackagePromotionClient.updatePackage as unknown as { mockRejectedValueOnce(v: unknown): void }).mockRejectedValueOnce(
      new Error('api error'),
    );
    (promotionFailure as unknown as { mockResolvedValueOnce(v: unknown): void }).mockResolvedValueOnce(
      'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.',
    );

    const user = userEvent.setup();
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );

    expect((await screen.findAllByText('11.11 TRIO PASS'))[0]).toBeInTheDocument();
    expect(screen.getAllByText('Aktif').length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getAllByRole('button', { name: /Pilihan tindakan untuk 11.11 TRIO PASS/i })[0]!);
    await user.click((await screen.findAllByRole('menuitem', { name: /Edit/i }))[0]!);
    expect(await screen.findByRole('heading', { name: 'Ubah Paket: 11.11 TRIO PASS' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Uji error asli dari API');
    await user.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    const confirmBtns = await screen.findAllByRole('button', { name: 'Simpan perubahan' });
    await user.click(confirmBtns[confirmBtns.length - 1]!);

    expect(await screen.findByText('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.')).toBeInTheDocument();
    expect(promotionFailure).toHaveBeenCalled();
  });
});

describe('Edit massal maksimal teman per kelas', () => {
  const trio = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `trio-${n}`,
    name: `TRIO PASS ${n}`,
    businessKey: `TRIO-${n}`,
    sessionCount: 10,
    durationDays: 60,
    priceRp: 1_500_000,
    effectiveState: 'LIVE',
    status: 'ACTIVE',
    effectiveFrom: '2026-01-01',
    effectiveUntil: null,
    isMultiBranch: true,
    isShareable: true,
    maksTeman: 1,
    bawaTeman: true,
    branchScopes: [],
    classTypeScopes: [],
    ...extra,
  });
  const kandidat = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `trio-${n}`,
    name: `TRIO PASS ${n}`,
    businessKey: `TRIO-${n}`,
    status: 'ACTIVE',
    effectiveState: 'LIVE',
    effectiveUntil: null,
    maksTeman: 1,
    perpanjanganMasaAktif: false,
    ...extra,
  });
  const client = browserPackagePromotionClient as unknown as Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vi.restoreAllMocks();
    // Halaman pertama 2 paket, total hasil filter 3 paket (satu di halaman berikutnya).
    client.packages!.mockResolvedValue({
      items: [trio(1), trio(2)],
      summary: { ACTIVE: 2, INACTIVE: 1 },
      page: { hasMore: true, nextCursor: 'trio-2' },
    });
    client.maksTemanKandidat!.mockResolvedValue({
      items: [kandidat(1), kandidat(2), kandidat(3, { status: 'INACTIVE', effectiveState: 'INACTIVE', maksTeman: 0 })],
    });
    (browserMasterClient.listClassTypes as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  });

  const render3 = () =>
    render(
      <AppFeedbackProvider>
        <PackagesManagementView />
      </AppFeedbackProvider>,
    );

  it('memilih semua hasil filter lintas halaman, mengisi 2, dan menyimpan dalam satu aksi', async () => {
    client.simpanMaksTemanMassal!.mockResolvedValue({
      batchId: 'b1',
      maksTeman: 2,
      updated: [1, 2, 3].map((n) => ({ id: `trio-${n}`, name: `TRIO PASS ${n}`, sebelum: 1, sesudah: 2 })),
    });
    const user = userEvent.setup();
    render3();
    await user.click((await screen.findAllByLabelText('Pilih semua paket di halaman ini'))[0]!);
    await user.click(screen.getByRole('button', { name: 'Pilih semua hasil filter (3 paket)' }));
    expect(await screen.findByText('3 paket dipilih')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ubah maksimal teman (3 paket)' }));

    const angka = await screen.findByLabelText('Maksimal teman per kelas');
    await user.type(angka, '2');
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'TRIO PASS bisa bertiga');
    // Ringkasan nilai lama → nilai baru dan peringatan paket tidak aktif.
    expect(screen.getByText('TRIO PASS 3').closest('li')).toHaveTextContent('Tidak bawa teman → 2 teman');
    expect(screen.getByText(/1 paket berstatus Tidak aktif atau Berakhir ikut diubah/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Simpan untuk 3 paket' }));
    await waitFor(() =>
      expect(client.simpanMaksTemanMassal).toHaveBeenCalledWith({
        packageIds: ['trio-1', 'trio-2', 'trio-3'],
        maksTeman: 2,
        reason: 'TRIO PASS bisa bertiga',
      }),
    );
    // Daftar dimuat ulang supaya badge "Bawa 2 teman" langsung tampil.
    await waitFor(() => expect(client.packages).toHaveBeenCalledTimes(2));
  });

  it('menolak angka di luar 0 sampai 5: tombol simpan tidak aktif', async () => {
    const user = userEvent.setup();
    render3();
    await user.click((await screen.findAllByLabelText('Pilih TRIO PASS 1'))[0]!);
    await user.click(screen.getByRole('button', { name: 'Ubah maksimal teman (1 paket)' }));
    await user.type(await screen.findByLabelText('Maksimal teman per kelas'), '6');
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Coba enam');
    expect(screen.getByText('Isi angka bulat 0 sampai 5.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan untuk 1 paket' })).toBeDisabled();
  });

  it('bila server membatalkan semuanya, menyebut paket yang gagal beserta alasannya', async () => {
    const { ApiError } = await import('../lib/api-client');
    client.simpanMaksTemanMassal!.mockRejectedValue(
      new ApiError('x', 422, { error: { code: 'BULK_UPDATE_FAILED', details: [{ field: 'trio-2', issue: 'NOT_FOUND' }] } }, 'BULK_UPDATE_FAILED'),
    );
    const user = userEvent.setup();
    render3();
    await user.click((await screen.findAllByLabelText('Pilih semua paket di halaman ini'))[0]!);
    await user.click(screen.getByRole('button', { name: 'Ubah maksimal teman (2 paket)' }));
    await user.type(await screen.findByLabelText('Maksimal teman per kelas'), '2');
    await user.type(screen.getByLabelText('Alasan perubahan (Audit Log)'), 'Bertiga');
    await user.click(screen.getByRole('button', { name: 'Simpan untuk 2 paket' }));
    const gagal = await screen.findByRole('list', { name: 'Paket yang gagal' });
    expect(gagal).toHaveTextContent('TRIO PASS 2: Paket tidak ditemukan');
    expect(screen.getByText(/Tidak ada paket yang diubah/)).toBeInTheDocument();
  });
});

