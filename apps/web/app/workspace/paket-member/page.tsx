import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PaketMemberMemuat, PaketMemberView } from './paket-member-view';

export const metadata: Metadata = { title: 'Paket member' };

export default function PaketMemberPage() {
  return (
    <Suspense fallback={<PaketMemberMemuat />}>
      <PaketMemberView />
    </Suspense>
  );
}
