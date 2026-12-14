import type { Metadata } from 'next';
import { LabaCabangView } from './laba-cabang-view';

export const metadata: Metadata = {
  title: 'Laba cabang',
};

export default function LabaCabangPage() {
  return <LabaCabangView />;
}
