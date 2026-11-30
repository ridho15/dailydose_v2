'use client';

import { useEffect } from 'react';
import { completeNavigation, startNavigation } from './components/app-loading';
import { useBahasa } from './lib/bahasa';

export default function Loading() {
  const { t } = useBahasa();
  useEffect(() => {
    startNavigation(t('Memuat halaman…'));
    return () => completeNavigation();
    // Label hanya dipasang saat navigasi dimulai.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span className="sr-only" role="status">
      {t('Memuat halaman…')}
    </span>
  );
}
