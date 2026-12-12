import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicPackageDetail } from '@/api-clients/public-detail-client';
import { PackageDetailView } from './package-detail-view';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/packages/pkg-1',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('../../session-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../session-context')>()),
  useSessionContext: () => ({ status: 'unauthenticated', session: null }),
}));

function makeDetail(over: Partial<PublicPackageDetail> = {}): PublicPackageDetail {
  return {
    id: 'pkg-1',
    name: 'Double Trouble Deal',
    priceRp: 1_200_000,
    effectivePriceRp: 1_200_000,
    pricePerSessionRp: 300_000,
    sessionCount: 4,
    durationDays: 30,
    effectiveFrom: '2026-07-01T00:00:00.000Z',
    effectiveUntil: null,
    promotion: null,
    perpanjanganMasaAktif: false,
    extensionDays: null,
    maksTeman: 0,
    instructors: [],
    branch: {
      id: 'br-1',
      code: 'GG',
      name: 'Green Garden',
      timezone: 'Asia/Jakarta',
      publicProfile: {
        slug: 'gg',
        area: 'Jakarta Barat',
        city: 'Jakarta',
        address: 'Jl. Panjang',
        description: '',
        openingHours: [],
        amenities: [],
        heroImageKey: '',
        galleryImageKeys: [],
      },
    },
    classType: { id: 'ct-1', code: 'REFORMER', name: 'Reformer' },
    publicProfile: {
      summary: '4 Sesi Pilates - Berlaku 30 Hari',
      description: 'Paket latihan',
      highlights: ['Akses instruktur bersertifikat'],
      usageGuidance: 'Booking lewat aplikasi.',
      terms: ['Paket tidak dapat diuangkan kembali.'],
    },
    schedules: [],
    ...over,
  };
}

describe('PackageDetailView (info bawa teman)', () => {
  it('menampilkan informasi bawa teman ketika maksTeman > 0', () => {
    render(<PackageDetailView id="pkg-1" initialData={makeDetail({ maksTeman: 2 })} />);
    expect(screen.getByRole('region', { name: 'Bawa teman' })).toBeVisible();
    expect(
      screen.getByText('Bisa mengajak hingga 2 teman per kelas. Setiap kursi teman memakai 1 sesi paket Anda.'),
    ).toBeVisible();
  });

  it('tidak menampilkan informasi bawa teman ketika maksTeman = 0 atau paket perpanjangan', () => {
    const { rerender } = render(<PackageDetailView id="pkg-1" initialData={makeDetail({ maksTeman: 0 })} />);
    expect(screen.queryByRole('region', { name: 'Bawa teman' })).toBeNull();

    rerender(
      <PackageDetailView
        id="pkg-1"
        initialData={makeDetail({ perpanjanganMasaAktif: true, sessionCount: 0, maksTeman: 2 })}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Bawa teman' })).toBeNull();
  });
});
