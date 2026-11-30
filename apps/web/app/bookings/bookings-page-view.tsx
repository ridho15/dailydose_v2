'use client';

import { useEffect } from 'react';
import { useTrackedRouter } from '../components/app-loading';
import { useSessionContext } from '../session-context';
import { isCustomerOnlySession } from '../lib/session-audience';
import { CustomerBookingsView } from './customer-bookings-view';
import { Skeleton } from '../ui';
import { useBahasa } from '../lib/bahasa';

export function BookingsPageView() {
  const context = useSessionContext();
  const router = useTrackedRouter();
  const { t } = useBahasa();
  const session = context?.session;
  const customerOnly = isCustomerOnlySession(session);
  useEffect(() => {
    if (context?.status === 'authenticated' && session && !customerOnly)
      router.replace('/workspace/bookings');
  }, [context?.status, customerOnly, router, session]);
  if (!customerOnly) return <Skeleton label={t('Membuka manajemen booking')} />;
  return <CustomerBookingsView />;
}
