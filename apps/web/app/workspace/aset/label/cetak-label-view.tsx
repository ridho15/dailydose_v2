'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { asetFailure, browserAsetClient, type AsetClient } from '@/api-clients/aset-client';
import { Button } from '../../../components/actions';
import { Feedback, Skeleton } from '../../../ui';
import { useBahasa } from '../../../lib/bahasa';
import { LabelAset } from '../label-aset';

/**
 * Lembar cetak stiker aset. Satu label per halaman 50 x 30 mm supaya pas dengan printer stiker;
 * di printer biasa, pilih ukuran kertas sesuai stiker atau "Simpan sebagai PDF".
 */
const CSS_CETAK = `
@media print {
  @page { size: 50mm 30mm; margin: 0; }
  body * { visibility: hidden !important; }
  .area-cetak-aset, .area-cetak-aset * { visibility: visible !important; }
  .area-cetak-aset { position: absolute; left: 0; top: 0; display: block !important; gap: 0 !important; }
  .area-cetak-aset > li { break-after: page; page-break-after: always; }
  .area-cetak-aset > li:last-child { break-after: auto; page-break-after: auto; }
}
`;

export function CetakLabelView({ client = browserAsetClient }: { client?: AsetClient }) {
  const { t } = useBahasa();
  const params = useSearchParams();
  const ids = (params.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const kunci = ids.join(',');
  const [items, setItems] = useState<Array<{ id: string; kode: string; label: string }> | null>(null);
  const [galat, setGalat] = useState('');

  useEffect(() => {
    if (!kunci) {
      setItems([]);
      return;
    }
    let batal = false;
    client
      .label(kunci.split(','))
      .then((hasil) => !batal && setItems(hasil.items))
      .catch((error) => !batal && setGalat(asetFailure(error, 'Label belum dapat disiapkan. Muat ulang halaman.')));
    return () => {
      batal = true;
    };
  }, [client, kunci]);

  return (
    <section aria-labelledby="cetak-label-title" className="flex flex-col gap-5">
      <style>{CSS_CETAK}</style>
      <Link href="/workspace/aset" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-dd-forest">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('Semua aset')}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="cetak-label-title" className="m-0 text-[24px] font-semibold tracking-[-0.02em] text-dd-ink">
            {t('Cetak label aset')}
          </h1>
          <p className="m-0 mt-1 max-w-[68ch] text-[15px] text-dd-muted">
            {t('Ukuran stiker 50 x 30 mm, satu label per halaman. Di jendela cetak, pilih printer stiker atau "Simpan sebagai PDF", lalu atur skala 100%.')}
          </p>
        </div>
        {items && items.length > 0 && (
          <Button onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden="true" />
            {t('Cetak {n} label', { n: items.length })}
          </Button>
        )}
      </header>

      {galat ? (
        <Feedback kind="error">{galat}</Feedback>
      ) : !items ? (
        <Skeleton label={t('Menyiapkan label')} />
      ) : items.length === 0 ? (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
          {t('Belum ada aset yang dipilih. Kembali ke daftar aset, centang aset, lalu klik "Cetak label".')}
        </p>
      ) : (
        <ul className="area-cetak-aset m-0 flex list-none flex-wrap gap-4 p-0">
          {items.map((a) => (
            <li key={a.id}>
              <LabelAset aset={a} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
