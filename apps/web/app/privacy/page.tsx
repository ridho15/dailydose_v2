import type { Metadata } from 'next';
import { PrivacyView } from './privacy-view';

export const metadata: Metadata = {
  title: 'Kebijakan Privasi',
  description:
    'Kebijakan privasi perlindungan data pribadi, dokumen identitas, dan transaksi member Daily Dose Pilates.',
};

export default function PrivacyPage() {
  return <PrivacyView />;
}
