'use client';

import { Lock, LockOpen } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../components/actions';
import { useAppFeedback } from '../components/app-feedback';
import { Badge, Panel } from '../components/admin/admin-ui';
import { ApiError, apiFetch } from '../lib/api-client';
import { useBahasa } from '../lib/bahasa';

export interface StatusKunciBatal {
  branchId: string;
  aktif: boolean;
  tersedia: boolean;
}

export interface KunciBatalClient {
  status(branchId: string): Promise<StatusKunciBatal>;
  ubah(branchId: string, aktif: boolean): Promise<StatusKunciBatal>;
}

export const browserKunciBatalClient: KunciBatalClient = {
  status: (branchId) =>
    apiFetch<StatusKunciBatal>(`/branches/${encodeURIComponent(branchId)}/late-cancellation-lock`, {
      label: 'Memuat aturan pembatalan…',
    }),
  ubah: (branchId, aktif) =>
    apiFetch<StatusKunciBatal>(`/branches/${encodeURIComponent(branchId)}/late-cancellation-lock`, {
      method: 'PUT',
      body: JSON.stringify({ aktif }),
      label: 'Menyimpan aturan pembatalan…',
    }),
};

function pesanGagal(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.code === 'LATE_CANCELLATION_LOCK_UNAVAILABLE')
      return 'Tabel kunci_batal_cabang belum dibuat di server. Jalankan SQL di docs/DEPLOY.md bagian "Kunci pembatalan", lalu coba lagi.';
    if (cause.status === 403) return 'Hanya Owner atau Super Owner cabang ini yang bisa mengubah aturan pembatalan.';
  }
  return 'Aturan pembatalan gagal disimpan. Periksa koneksi lalu coba lagi.';
}

/**
 * Sakelar per cabang: kunci pembatalan kurang dari 12 jam sebelum kelas. Saat aktif member dan admin
 * tidak bisa mengajukan batal di bawah 12 jam; kelas tetap berjalan dan sesi member yang tidak datang terpotong.
 */
export function KunciBatalPanel({
  branchId,
  canManage,
  client = browserKunciBatalClient,
}: {
  branchId: string;
  canManage: boolean;
  client?: KunciBatalClient;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [status, setStatus] = useState<StatusKunciBatal | null>(null);
  const [galatMuat, setGalatMuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    setGalatMuat(false);
    try {
      setStatus(await client.status(branchId));
    } catch {
      setGalatMuat(true);
    }
  }, [branchId, client]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const ubah = async (aktif: boolean) => {
    const setuju = await feedback.confirm({
      tone: 'warning',
      title: aktif ? t('Kunci pembatalan kurang dari 12 jam?') : t('Buka lagi pengajuan pembatalan?'),
      message: aktif
        ? t('Member dan admin cabang ini tidak bisa lagi mengajukan batal kurang dari 12 jam sebelum kelas. Kelas tetap berjalan, dan sesi member yang tidak datang terpotong. Pengajuan yang sudah masuk tetap bisa diputus.')
        : t('Member dan admin bisa lagi mengajukan batal kurang dari 12 jam, dan Manager atau Owner yang memutuskan.'),
      confirmLabel: aktif ? t('Kunci pembatalan') : t('Buka pengajuan'),
    });
    if (!setuju) return;
    setSibuk(true);
    try {
      setStatus(await client.ubah(branchId, aktif));
      feedback.showToast({
        tone: 'success',
        title: aktif ? t('Pembatalan kurang dari 12 jam dikunci') : t('Pengajuan pembatalan dibuka lagi'),
        message: aktif
          ? t('Berlaku langsung untuk semua kelas di cabang ini.')
          : t('Member bisa mengajukan batal lagi dari kartu booking.'),
      });
    } catch (cause) {
      feedback.showToast({ tone: 'danger', title: t('Gagal menyimpan'), message: t(pesanGagal(cause)) });
    } finally {
      setSibuk(false);
    }
  };

  return (
    <Panel className="p-5" aria-labelledby="kunci-batal-judul">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="kunci-batal-judul" className="m-0 text-lg font-semibold">
            {t('Pembatalan kurang dari 12 jam')}
          </h2>
          <p className="m-0 max-w-prose text-base text-dd-muted">
            {t('Saat dikunci, member dan admin tidak bisa mengajukan batal kurang dari 12 jam sebelum kelas. Kelas tetap berjalan dan sesi member yang tidak datang terpotong.')}
          </p>
        </div>
        {status?.tersedia && (
          <Badge tone={status.aktif ? 'warning' : 'neutral'}>
            {status.aktif ? t('Dikunci') : t('Bisa diajukan')}
          </Badge>
        )}
      </div>
      <div className="mt-4" aria-live="polite">
        {galatMuat ? (
          <p className="m-0 text-base text-dd-danger" role="alert">
            {t('Aturan pembatalan gagal dimuat. Periksa koneksi lalu muat ulang halaman.')}
          </p>
        ) : !status ? (
          <p className="m-0 text-base text-dd-muted">{t('Memuat aturan pembatalan…')}</p>
        ) : !status.tersedia ? (
          <p className="m-0 text-base text-dd-ink" role="status">
            {t('Fitur ini belum aktif di server: tabel kunci_batal_cabang belum dibuat. Jalankan SQL di docs/DEPLOY.md bagian "Kunci pembatalan".')}
          </p>
        ) : canManage ? (
          <Button
            variant={status.aktif ? 'secondary' : 'primary'}
            size="lg"
            leadingIcon={status.aktif ? <LockOpen className="size-5" aria-hidden="true" /> : <Lock className="size-5" aria-hidden="true" />}
            onClick={() => void ubah(!status.aktif)}
            disabled={sibuk}
            className="text-base"
          >
            {status.aktif ? t('Buka pengajuan pembatalan') : t('Kunci pembatalan kurang dari 12 jam')}
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}
