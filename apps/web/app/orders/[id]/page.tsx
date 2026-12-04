import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrderDetailFallback, OrderDetailView } from './order-detail-view';

export const metadata: Metadata = {
  title: 'Detail Pesanan',
};

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<OrderDetailFallback />}>
      <OrderDetailView id={(await params).id} />
    </Suspense>
  );
}
