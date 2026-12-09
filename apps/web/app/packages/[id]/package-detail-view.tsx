'use client';

import Link from 'next/link';
import { Check, Clock3, MapPin } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  publicDetailClient,
  publicDetailFailure,
  type PublicPackageDetail,
} from '@/api-clients/public-detail-client';
import {
  AudienceAction,
  DetailFailure,
  DetailFactLedger,
  DetailHero,
  DetailLoading,
  PublicDetailFrame,
  RelatedSchedules,
  publicSecondaryButton,
} from '../../components/public/public-detail-shared';
import { PackagePrice } from '../../components/public/package-price';
import { formatRupiah } from '../../lib/formatters';
import { localeIntl, useBahasa } from '../../lib/bahasa';

export function PackageDetailView({
  id,
  initialData = null,
}: {
  id: string;
  initialData?: PublicPackageDetail | null;
}) {
  const { t, bahasa } = useBahasa();
  const [item, setItem] = useState<PublicPackageDetail | null>(initialData);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    if (initialData && attempt === 0) return;
    setFailure('');
    publicDetailClient
      .package(id)
      .then((value) => active && setItem(value))
      .catch((error) => active && setFailure(publicDetailFailure(error)));
    return () => {
      active = false;
    };
  }, [attempt, id, initialData]);

  return (
    <PublicDetailFrame
      // i18n-abaikan: label breadcrumb, fakta, dan DetailLoading diterjemahkan di public-detail-shared
      breadcrumb={[{ label: 'Paket', href: '/packages' }, { label: item?.name ?? 'Detail' }]}
    >
      {!item && !failure && <DetailLoading label="paket" /* i18n-abaikan: diterjemahkan di DetailLoading */ />}
      {failure && (
        <DetailFailure
          message={failure}
          listHref="/packages"
          onRetry={() => setAttempt((value) => value + 1)}
        />
      )}
      {item && (
        <>
          <DetailHero
            eyebrow={`${item.classType?.name ?? 'Pilates'} · ${item.branch?.publicProfile?.area ?? item.branch?.name ?? ''}`}
            title={item.name}
            summary={item.publicProfile?.summary ?? ''}
            imageKey={item.branch?.publicProfile?.heroImageKey ?? ''}
            facts={
              <DetailFactLedger
                items={
                  item.perpanjanganMasaAktif
                    ? [
                        { label: 'Harga', value: formatRupiah(item.effectivePriceRp) },
                        { label: 'Jenis', value: t('Perpanjangan masa aktif') },
                        { label: 'Tambahan', value: t('{n} hari', { n: item.extensionDays ?? 30 }) },
                      ]
                    : [
                        { label: 'Harga', value: formatRupiah(item.effectivePriceRp) },
                        { label: 'Per sesi', value: formatRupiah(item.pricePerSessionRp ?? 0) },
                        { label: 'Jumlah', value: t('{n} sesi', { n: item.sessionCount }) },
                        { label: 'Berlaku', value: t('{n} hari', { n: item.durationDays ?? '–' }) },
                      ]
                }
              />
            }
            actions={
              <>
                <AudienceAction kind="package" id={item.id} branchId={item.branch?.id} />
                <Link
                  className={publicSecondaryButton}
                  href={`/locations/${item.branch?.publicProfile?.slug ?? ''}`}
                >
                  <MapPin className="size-4" />{' '}{t('Detail studio')}
                </Link>
              </>
            }
          />
          {item.instructors?.length ? (
            <section className="ed-wrap pt-8" aria-label={t('Khusus instruktur')}>
              <div className="border border-ed-line bg-ed-tint p-5">
                <p className="ed-eyebrow text-ed-green">{t('Khusus instruktur')}</p>
                <p className="mt-1 text-sm text-ed-ink">
                  {t('Paket ini hanya bisa dipakai di kelas yang diajar {nama}.', { nama: item.instructors.join(', ') })}
                </p>
              </div>
            </section>
          ) : null}
          {!item.perpanjanganMasaAktif && (item.maksTeman ?? 0) > 0 ? (
            <section className="ed-wrap pt-8" aria-label={t('Bawa teman')}>
              <div className="border border-ed-line bg-ed-tint p-5">
                <p className="ed-eyebrow text-ed-green">{t('Bawa teman')}</p>
                <p className="mt-1 text-sm text-ed-ink">
                  {t('Bisa mengajak hingga {n} teman per kelas. Setiap kursi teman memakai 1 sesi paket Anda.', {
                    n: item.maksTeman ?? 0,
                  })}
                </p>
              </div>
            </section>
          ) : null}
          {item.promotion && (
            <section className="ed-wrap pt-8" aria-label={t('Promo paket aktif')}>
              <div className="flex flex-col gap-4 rounded-none border border-ed-line bg-ed-tint p-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="ed-eyebrow text-ed-green">
                    {item.promotion.label}
                  </p>
                  <p className="mt-1 text-sm text-ed-muted">
                    {t('Promo berlaku sampai {tanggal}.', {
                      tanggal: new Intl.DateTimeFormat(localeIntl(bahasa), { dateStyle: 'long' }).format(
                        new Date(item.promotion.activeUntil),
                      ),
                    })}
                  </p>
                </div>
                <PackagePrice
                  priceRp={item.priceRp}
                  effectivePriceRp={item.effectivePriceRp}
                  promotion={item.promotion}
                  sessionCount={item.sessionCount}
                />
              </div>
            </section>
          )}
          <section className="ed-wrap grid gap-8 py-10 lg:grid-cols-[1fr_0.78fr]">
            <div className="grid gap-8">
              <article>
                <p className="ed-eyebrow text-ed-green">
                  {t('Tentang paket')}
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-ed-ink sm:text-3xl">
                  {t('Ritme latihan yang lebih konsisten')}
                </h2>
                <p className="mt-4 text-base leading-relaxed text-ed-muted">{item.publicProfile.description}</p>
                <ul className="mt-6 grid list-none gap-3 p-0 sm:grid-cols-2">
                  {(Array.isArray(item.publicProfile?.highlights) ? item.publicProfile.highlights : []).map(
                    (highlight) => (
                      <li
                        className="flex items-start gap-3 rounded-none border border-ed-line bg-white p-4 text-sm font-medium text-ed-ink"
                        key={highlight}
                      >
                        <Check className="mt-0.5 size-4 shrink-0 text-ed-green" />
                        {highlight}
                      </li>
                    ),
                  )}
                </ul>
              </article>
              <article>
                <h2 className="text-2xl font-bold tracking-tight text-ed-ink">{t('Jadwal terkait')}</h2>
                <div className="mt-4">
                  <RelatedSchedules
                    items={item.schedules.map((schedule) => ({ ...schedule, branch: item.branch }))}
                  />
                </div>
              </article>
            </div>
            <aside className="grid content-start gap-5">
              <div className="rounded-none border border-ed-line bg-white p-6 shadow-none">
                <Clock3 className="size-5 text-ed-green" />
                <h2 className="mt-3 text-lg font-bold text-ed-ink">{t('Cara menggunakan')}</h2>
                <p className="mt-3 text-sm leading-relaxed text-ed-muted">
                  {item.publicProfile?.usageGuidance ?? ''}
                </p>
              </div>
              <div className="rounded-none border border-ed-line bg-ed-tint/60 p-6 shadow-none">
                <h2 className="text-lg font-bold text-ed-ink">{t('Ketentuan paket')}</h2>
                <ul className="mt-4 grid gap-3 pl-5 text-sm leading-relaxed text-ed-muted">
                  {(Array.isArray(item.publicProfile?.terms) ? item.publicProfile.terms : []).map((term) => (
                    <li key={term}>{term}</li>
                  ))}
                </ul>
              </div>
            </aside>
          </section>
        </>
      )}
    </PublicDetailFrame>
  );
}
