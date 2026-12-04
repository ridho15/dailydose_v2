'use client';
import { useEffect } from 'react';
import { useSessionContext } from '../session-context';
import { useTrackedRouter } from '../components/app-loading';
import { useBahasa } from '../lib/bahasa';
export function LegacyPurchaseRedirect() {
  const context = useSessionContext();
  const router = useTrackedRouter();
  const { t } = useBahasa();
  useEffect(() => {
    if (context?.status !== 'authenticated') return;
    router.replace(
      context.hasCapability('payment:review', 'purchase:review')
        ? '/workspace/payments'
        : '/orders',
    );
  }, [context, router]);
  return (
    <section
      className="mx-auto w-full max-w-xl space-y-3 rounded-dd-lg border border-dd-line bg-dd-surface p-6"
      role="status"
    >
      {t('Mengarahkan ke halaman pesanan…')}
    </section>
  );
}
