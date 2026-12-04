'use client';

import { useEffect, useState } from 'react';
import { browserSosialClient } from '../../api-clients/sosial-client';
import { useSessionContext } from '../../session-context';

const JEDA_MS = 15_000;

/**
 * Ajakan berteman masuk + pesan belum dibaca, untuk badge menu "Teman" member. Diperbarui tiap
 * 15 detik selama tab terlihat; galat (mis. fitur belum aktif di server) dianggap 0.
 */
export function useJumlahTeman(): number {
  const context = useSessionContext();
  const isCustomer = Boolean(context?.session?.roles.includes('CUSTOMER'));
  const [jumlah, setJumlah] = useState(0);

  useEffect(() => {
    if (!isCustomer) return;
    let aktif = true;
    const muat = () =>
      browserSosialClient.jumlahBaru().then(
        (r) => aktif && setJumlah(r.ajakan + r.pesan),
        () => aktif && setJumlah(0),
      );
    void muat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void muat();
    }, JEDA_MS);
    return () => {
      aktif = false;
      window.clearInterval(timer);
    };
  }, [isCustomer]);

  return isCustomer ? jumlah : 0;
}
