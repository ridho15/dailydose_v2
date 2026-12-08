import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CetakLabelView } from './cetak-label-view';

export const metadata: Metadata = { title: 'Cetak label aset' };

export default function CetakLabelPage() {
  return (
    <Suspense fallback={null}>
      <CetakLabelView />
    </Suspense>
  );
}
