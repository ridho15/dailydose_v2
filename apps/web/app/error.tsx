'use client';
import { Button } from './components/actions';
import { useBahasa } from './lib/bahasa';

export default function ErrorView({ reset }: { reset: () => void }) {
  const { t } = useBahasa();
  return (
    <section className="mx-auto w-full max-w-xl space-y-3 rounded-dd-lg border border-dd-line bg-dd-surface p-6">
      <h1 className="text-xl font-semibold text-dd-ink">{t('Tidak dapat memuat halaman')}</h1>
      <p className="text-sm leading-6 text-dd-muted">
        {t('Coba kembali. Gunakan ID korelasi dari respons ketika menghubungi dukungan.')}
      </p>
      <Button onClick={reset}>{t('Coba lagi')}</Button>
    </section>
  );
}
