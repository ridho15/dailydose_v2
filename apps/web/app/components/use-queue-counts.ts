'use client';

import { useEffect, useState } from 'react';
import { browserWorkQueueClient } from '@/api-clients/work-queue-client';
import { useSessionContext } from '../session-context';
import { isCheckinStaffOnlySession } from '../lib/session-audience';

export type QueueCounts = Record<string, number>;

/** Selaras dengan syarat baca `KotakTindakanService.daftar` agar akun baca-saja (mis. Finance cabang) tidak memicu 403. */
const WORK_QUEUE_CAPABILITIES = [
  'payment:decide',
  'purchase:decide',
  'reschedule:decide',
  'booking:late-cancel:decide',
  'ledger:adjust:decide',
  'package:read',
  'class-slot:read',
] as const;

/**
 * Jumlah keputusan yang menunggu pengguna ini (kotak masuk "Perlu tindakan"), untuk badge menu
 * Beranda. `tindakan` adalah totalnya; tiap jenis (TRANSFER, RESCHEDULE, …) juga tersedia.
 * Dipakai sekali di shell dan diteruskan ke sidebar serta navigasi bawah ponsel.
 */
export function useQueueCounts(enabled: boolean): QueueCounts {
  const context = useSessionContext();
  const session = context?.session;
  const activeBranchId = context?.activeBranchId;
  const [counts, setCounts] = useState<QueueCounts>({});
  const bolehAntrean = Boolean(
    session &&
      !isCheckinStaffOnlySession(session) &&
      WORK_QUEUE_CAPABILITIES.some((cap) => session.capabilities?.includes(cap)),
  );

  useEffect(() => {
    if (!enabled || !bolehAntrean || !browserWorkQueueClient.tindakan) return;
    let active = true;
    browserWorkQueueClient
      .tindakan({ branchId: activeBranchId || undefined })
      .then((kotak) => {
        if (!active) return;
        const hasil: QueueCounts = Object.fromEntries(kotak.ringkasan.map((r) => [r.jenis, r.jumlah]));
        hasil.tindakan = kotak.ringkasan.reduce((sum, r) => sum + r.jumlah, 0);
        setCounts(hasil);
      })
      .catch(() => {
        if (active) setCounts({});
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, bolehAntrean, enabled]);

  return enabled && bolehAntrean ? counts : {};
}
