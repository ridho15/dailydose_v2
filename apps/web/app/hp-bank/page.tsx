import type { Metadata } from 'next';
import { HpBankView } from './hp-bank-view';

export const metadata: Metadata = { title: 'HP Notifikasi Bank', robots: { index: false, follow: false } };

export default function HpBankPage() {
  return <HpBankView />;
}
