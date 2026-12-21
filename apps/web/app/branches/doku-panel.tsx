'use client';

import { CreditCard } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  browserDokuClient,
  pesanGalatDoku,
  type DokuClient,
  type SetelanDokuCabang,
} from '../api-clients/doku-client';
import { Button } from '../components/actions';
import { useAppFeedback } from '../components/app-feedback';
import { Badge, Panel } from '../components/admin/admin-ui';
import { useBahasa } from '../lib/bahasa';

const inputClass =
  'min-h-[44px] w-full rounded-none border border-dd-line bg-white px-3 text-base text-dd-ink focus-visible:outline-2 focus-visible:outline-offset-2';

/**
 * Akun merchant DOKU cabang ini (satu PT, satu akun). Saat aktif, member bisa membayar dengan QRIS
 * atau Virtual Account dan paketnya aktif otomatis. Hanya Super Owner yang bisa mengubah; Owner melihat.
 */
export function DokuPanel({
  branchId,
  canManage,
  client = browserDokuClient,
}: {
  branchId: string;
  canManage: boolean;
  client?: DokuClient;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [setelan, setSetelan] = useState<SetelanDokuCabang | null>(null);
  const [galatMuat, setGalatMuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [clientId, setClientId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [lingkungan, setLingkungan] = useState<'SANDBOX' | 'PRODUCTION'>('SANDBOX');
  const [aktif, setAktif] = useState(false);
  const [galatForm, setGalatForm] = useState('');

  const isiForm = (data: SetelanDokuCabang) => {
    setSetelan(data);
    setClientId(data.clientId ?? '');
    setSecretKey('');
    setLingkungan(data.lingkungan === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX');
    setAktif(data.aktif);
  };

  const muat = useCallback(async () => {
    setGalatMuat(false);
    try {
      isiForm(await client.setelan(branchId));
    } catch {
      setGalatMuat(true);
    }
  }, [branchId, client]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const urlNotifikasi =
    typeof window === 'undefined' ? '/api/v1/payments/doku/notify' : `${window.location.origin}/api/v1/payments/doku/notify`;

  const simpan = async (event: FormEvent) => {
    event.preventDefault();
    setGalatForm('');
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(clientId.trim())) {
      setGalatForm(t('Client ID wajib diisi: 4 sampai 64 huruf, angka, atau tanda hubung, persis seperti di DOKU Back Office.'));
      return;
    }
    if (!secretKey.trim() && !setelan?.adaSecret) {
      setGalatForm(t('Secret Key wajib diisi untuk penyimpanan pertama.'));
      return;
    }
    const setuju = await feedback.confirm({
      tone: 'warning',
      title: t('Simpan akun DOKU cabang ini?'),
      message:
        aktif && lingkungan === 'PRODUCTION'
          ? t('Pembayaran QRIS dan Virtual Account member cabang ini akan masuk ke akun DOKU dengan Client ID {id}. Pastikan akun ini milik PT cabang ini.', { id: clientId.trim() })
          : t('Setelan disimpan. Member hanya bisa membayar lewat DOKU bila status Aktif dicentang.'),
      confirmLabel: t('Simpan'),
    });
    if (!setuju) return;
    setSibuk(true);
    try {
      isiForm(await client.ubahSetelan(branchId, { clientId: clientId.trim(), secretKey: secretKey.trim(), lingkungan, aktif }));
      feedback.showToast({ tone: 'success', title: t('Akun DOKU disimpan'), message: t('Berlaku langsung untuk pesanan baru di cabang ini.') });
    } catch (cause) {
      setGalatForm(t(pesanGalatDoku(cause)));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <Panel className="p-5" aria-labelledby="doku-judul">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="doku-judul" className="m-0 text-lg font-semibold">
            {t('Pembayaran QRIS dan Virtual Account (DOKU)')}
          </h2>
          <p className="m-0 max-w-prose text-base text-dd-muted">
            {t('Akun DOKU milik PT cabang ini. Member membayar dengan QRIS atau Virtual Account, uangnya masuk ke akun DOKU PT ini, dan paket aktif otomatis tanpa verifikasi admin.')}
          </p>
        </div>
        {setelan?.tersedia && (
          <Badge tone={setelan.aktif ? 'success' : 'neutral'}>
            {setelan.aktif
              ? setelan.lingkungan === 'PRODUCTION'
                ? t('Aktif')
                : t('Aktif (Sandbox)')
              : t('Belum aktif')}
          </Badge>
        )}
      </div>

      <div className="mt-4" aria-live="polite">
        {galatMuat ? (
          <p className="m-0 text-base text-dd-danger" role="alert">
            {t('Setelan DOKU gagal dimuat. Periksa koneksi lalu muat ulang halaman.')}
          </p>
        ) : !setelan ? (
          <p className="m-0 text-base text-dd-muted">{t('Memuat setelan DOKU…')}</p>
        ) : !setelan.tersedia ? (
          <p className="m-0 text-base text-dd-ink" role="status">
            {setelan.alasanTidakTersedia === 'KEY_MISSING'
              ? t('DOKU belum aktif di server: env DOKU_KEY (minimal 32 karakter) belum diisi. Ikuti docs/DEPLOY.md bagian "Pembayaran DOKU".')
              : t('DOKU belum aktif di server: tabel doku_cabang dan doku_transaksi belum dibuat. Jalankan SQL di docs/DEPLOY.md bagian "Pembayaran DOKU".')}
          </p>
        ) : !canManage ? (
          <dl className="m-0 grid gap-2 text-base sm:grid-cols-2">
            <div>
              <dt className="text-dd-muted">{t('Client ID')}</dt>
              <dd className="m-0 break-all font-semibold">{setelan.clientId ?? t('Belum diisi')}</dd>
            </div>
            <div>
              <dt className="text-dd-muted">{t('Lingkungan')}</dt>
              <dd className="m-0 font-semibold">{setelan.lingkungan === 'PRODUCTION' ? t('Produksi') : t('Sandbox (uji coba)')}</dd>
            </div>
          </dl>
        ) : (
          <form className="grid gap-4" onSubmit={(event) => void simpan(event)} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 text-base">
                <span className="font-semibold">{t('Client ID')}</span>
                <input className={inputClass} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} maxLength={64} required />
              </label>
              <label className="grid gap-1 text-base">
                <span className="font-semibold">{t('Secret Key')}</span>
                <input
                  className={inputClass}
                  type="password"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  maxLength={256}
                  placeholder={setelan.adaSecret ? t('Tersimpan. Kosongkan bila tidak diganti.') : ''}
                />
              </label>
              <label className="grid gap-1 text-base">
                <span className="font-semibold">{t('Lingkungan')}</span>
                <select className={inputClass} value={lingkungan} onChange={(e) => setLingkungan(e.target.value === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX')}>
                  <option value="SANDBOX">{t('Sandbox (uji coba)')}</option>
                  <option value="PRODUCTION">{t('Produksi')}</option>
                </select>
              </label>
              <label className="flex min-h-[44px] items-center gap-3 self-end text-base">
                <input type="checkbox" className="size-5" checked={aktif} onChange={(e) => setAktif(e.target.checked)} />
                <span className="font-semibold">{t('Aktif: member bisa bayar lewat DOKU')}</span>
              </label>
            </div>
            <p className="m-0 text-base text-dd-muted">
              {t('Di DOKU Back Office akun PT ini, isi Notification URL dengan:')}{' '}
              <code className="break-all font-semibold text-dd-ink">{urlNotifikasi}</code>
            </p>
            {galatForm && (
              <p className="m-0 text-base text-dd-danger" role="alert">
                {galatForm}
              </p>
            )}
            <div>
              <Button type="submit" size="lg" disabled={sibuk} leadingIcon={<CreditCard className="size-5" aria-hidden="true" />} className="text-base">
                {sibuk ? t('Menyimpan…') : t('Simpan akun DOKU')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}
