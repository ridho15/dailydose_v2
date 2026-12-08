'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { asetFailure, browserAsetClient, formatRupiah, type Aset, type AsetClient, type IzinAset } from '@/api-clients/aset-client';
import { Button } from '../../../components/actions';
import { DestructiveDialog } from '../../../components/app-feedback';
import { Feedback, Skeleton, StatusBadge } from '../../../ui';
import { bahasaAktif, localeIntl, useBahasa } from '../../../lib/bahasa';
import { useSessionContext } from '../../../session-context';
import { FormAset } from '../form-aset';
import { LabelAset } from '../label-aset';
import { labelKondisi, NADA_KONDISI } from '../aset-view';

const tanggal = (iso: string | null, waktu = false) =>
  iso
    ? new Date(waktu ? iso : `${iso}T00:00:00+07:00`).toLocaleDateString(localeIntl(bahasaAktif()), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      })
    : '-';

/** Halaman yang terbuka saat QR di label aset dipindai. */
export function DetailAsetView({ id, client = browserAsetClient }: { id: string; client?: AsetClient }) {
  const { t } = useBahasa();
  const router = useRouter();
  const ctx = useSessionContext();
  const [data, setData] = useState<{ aset: Aset; izin: IzinAset } | null>(null);
  const [galat, setGalat] = useState('');
  const [info, setInfo] = useState('');
  const [ubah, setUbah] = useState(false);
  const [hapus, setHapus] = useState(false);
  const [sibukHapus, setSibukHapus] = useState(false);
  const [galatHapus, setGalatHapus] = useState('');

  const muat = useCallback(async () => {
    try {
      setData(await client.detail(id));
      setGalat('');
    } catch (error) {
      setGalat(asetFailure(error, 'Aset belum dapat dimuat. Muat ulang halaman.'));
    }
  }, [client, id]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const konfirmasiHapus = async () => {
    if (!data || sibukHapus) return;
    setSibukHapus(true);
    setGalatHapus('');
    try {
      await client.hapus(data.aset.id);
      router.push('/workspace/aset');
    } catch (error) {
      setGalatHapus(asetFailure(error, 'Aset belum terhapus. Coba lagi.'));
      setSibukHapus(false);
    }
  };

  const kembali = (
    <Link href="/workspace/aset" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-dd-forest">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t('Semua aset')}
    </Link>
  );

  if (galat && !data)
    return (
      <section className="flex flex-col gap-4">
        {kembali}
        <Feedback kind="error">{galat}</Feedback>
      </section>
    );
  if (!data) return <Skeleton label={t('Memuat aset')} />;

  const { aset, izin } = data;
  const baris: Array<[string, string]> = [
    [t('Nomor aset'), aset.kode],
    [t('Nama equipment'), aset.nama],
    [t('Merek'), aset.merek ?? '-'],
    [t('Model / seri'), aset.model ?? '-'],
    [t('Cabang'), aset.cabang],
    [t('Lokasi'), aset.lokasi ?? '-'],
    [t('Tanggal beli'), tanggal(aset.tanggalBeli)],
    [t('Dicatat oleh'), `${aset.dibuatOleh}, ${tanggal(aset.dibuatPada, true)}`],
  ];
  if (aset.hargaRp !== undefined) baris.push([t('Harga'), aset.hargaRp === null ? t('Belum diisi') : formatRupiah(aset.hargaRp)]);

  return (
    <section aria-labelledby="detail-aset-title" className="flex flex-col gap-5">
      {kembali}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 font-mono text-sm font-semibold tracking-wide text-dd-muted">{aset.kode}</p>
          <h1 id="detail-aset-title" className="m-0 mt-1 break-words text-[24px] font-semibold tracking-[-0.02em] text-dd-ink">
            {aset.label}
          </h1>
          <div className="mt-2">
            <StatusBadge tone={NADA_KONDISI[aset.kondisi]}>{t(labelKondisi(aset.kondisi))}</StatusBadge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => router.push(`/workspace/aset/label?ids=${encodeURIComponent(aset.id)}`)}>
            <Printer className="size-4" aria-hidden="true" />
            {t('Cetak label')}
          </Button>
          {(izin.kelola || izin.harga) && (
            <Button variant="ghost" onClick={() => setUbah(true)}>
              {izin.kelola ? t('Ubah') : t('Isi harga')}
            </Button>
          )}
          {izin.kelola && (
            <Button
              variant="ghost"
              onClick={() => {
                setGalatHapus('');
                setHapus(true);
              }}
            >
              {t('Hapus')}
            </Button>
          )}
        </div>
      </header>

      {info && (
        <Feedback kind="status" onDismiss={() => setInfo('')}>
          {info}
        </Feedback>
      )}
      {galat && (
        <Feedback kind="error" onDismiss={() => setGalat('')}>
          {galat}
        </Feedback>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
        <dl className="m-0 rounded-dd-lg border border-dd-line bg-white px-4">
          {baris.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4 border-b border-dd-line/70 py-3 text-sm last:border-b-0">
              <dt className="text-dd-muted">{k}</dt>
              <dd className="m-0 break-words text-right text-dd-ink">{v}</dd>
            </div>
          ))}
          {aset.catatan && (
            <div className="py-3 text-sm">
              <dt className="text-dd-muted">{t('Catatan')}</dt>
              <dd className="m-0 mt-1 whitespace-pre-wrap text-dd-ink">{aset.catatan}</dd>
            </div>
          )}
        </dl>
        <div>
          <p className="m-0 mb-2 text-sm text-dd-muted">{t('Pratinjau label (50 x 30 mm)')}</p>
          <LabelAset aset={aset} />
        </div>
      </div>

      <FormAset
        open={ubah}
        aset={aset}
        izin={izin}
        cabang={(ctx?.session?.branches ?? []).map((b) => ({ id: b.id, name: b.name }))}
        cabangAwal={aset.branchId}
        client={client}
        onClose={() => setUbah(false)}
        onSaved={(baru) => {
          setUbah(false);
          setData({ aset: baru, izin });
          setInfo(t('Aset {kode} diperbarui.', { kode: baru.kode }));
        }}
      />

      <DestructiveDialog
        open={hapus}
        busy={sibukHapus}
        onClose={() => !sibukHapus && setHapus(false)}
        title={t('Hapus aset {kode}?', { kode: aset.kode })}
        impact="Aset hilang dari daftar dan labelnya tidak bisa dibuka lagi. Nomor aset tidak dipakai ulang. Tercatat di audit log."
        scope={aset.label}
      >
        {galatHapus && (
          <Feedback kind="error" onDismiss={() => setGalatHapus('')}>
            {galatHapus}
          </Feedback>
        )}
        <div className="mt-4 flex justify-end gap-3">
          <Button variant="ghost" disabled={sibukHapus} onClick={() => setHapus(false)}>
            {t('Batal')}
          </Button>
          <Button variant="danger" loading={sibukHapus} loadingLabel={t('Menghapus…')} onClick={() => void konfirmasiHapus()}>
            {t('Hapus aset')}
          </Button>
        </div>
      </DestructiveDialog>
    </section>
  );
}
