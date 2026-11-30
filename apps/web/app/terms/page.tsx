import type { Metadata } from 'next';
import { TermsView } from './terms-view';

export const metadata: Metadata = {
  title: 'Syarat & Ketentuan Layanan',
  description:
    'Syarat dan Ketentuan akun member, pembelian paket, masa berlaku, perpanjangan, pembatalan, dan penggunaan studio Daily Dose Pilates.',
};

export default function TermsPage() {
  return <TermsView />;
}
