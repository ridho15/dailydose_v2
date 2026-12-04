import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrdersFallback, OrdersView } from './orders-view';

export const metadata: Metadata = {
  title: 'Pesanan Saya',
};

export default function OrdersPage() {
  return (
    <Suspense fallback={<OrdersFallback />}>
      <OrdersView />
    </Suspense>
  );
}
