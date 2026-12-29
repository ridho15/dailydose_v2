import type { Metadata } from 'next';
import { UangMasukView } from './uang-masuk-view';

export const metadata: Metadata = { title: 'Uang Masuk Bank' };

export default function UangMasukPage() {
  return <UangMasukView />;
}
