import type { Metadata } from 'next';
import { TemanView } from './teman-view';

export const metadata: Metadata = {
  title: 'Teman',
};

export default function TemanPage() {
  return <TemanView />;
}
