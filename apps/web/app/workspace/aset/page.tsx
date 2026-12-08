import type { Metadata } from 'next';
import { AsetView } from './aset-view';

export const metadata: Metadata = { title: 'Aset equipment' };

export default function AsetPage() {
  return <AsetView />;
}
