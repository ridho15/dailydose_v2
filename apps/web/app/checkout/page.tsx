import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutFallback, CheckoutView } from './checkout-view';

export const metadata: Metadata = {
  title: 'Checkout Pesanan',
};

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={<CheckoutFallback />}
    >
      <CheckoutView />
    </Suspense>
  );
}
