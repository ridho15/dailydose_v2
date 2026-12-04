import type { Metadata } from 'next';
import { Suspense } from 'react';
import { HelpLoadingFallback, HelpView } from './help-view';

export const metadata: Metadata = {
  title: 'Pusat Bantuan & Panduan Terpusat',
  description:
    'Panduan resmi penggunaan aplikasi Daily Dose Pilates untuk Pelanggan/Member, Admin Meja Depan, dan Super Owner. Mencakup alur pemesanan, presensi QR, verifikasi pembayaran, angka batas sistem, dan kontak eskalasi cabang.',
};

export default function HelpPage() {
  return (
    <Suspense fallback={<HelpLoadingFallback />}>
      <HelpView />
    </Suspense>
  );
}
