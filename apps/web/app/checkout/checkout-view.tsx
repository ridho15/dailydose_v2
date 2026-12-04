'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CustomerPaymentFlow } from '../components/customer/customer-payment-flow';
import { AlertBanner, useAppFeedback } from '../components/app-feedback';
import { useTrackedRouter } from '../components/app-loading';
import { Button, ButtonLink, StickyActionBar } from '../components/actions';
import { CheckboxInput, SearchSelect, TextInput } from '../components/forms';
import { ringkasanPembelian } from '../lib/syarat-ketentuan';
import { PackagePrice } from '../components/public/package-price';
import {
  browserOrderClient,
  orderError,
  orderErrorDetails,
  type CheckoutOptions,
  type CustomerOrder,
  type ExtensionTarget,
} from '@/api-clients/order-client';
import { Skeleton } from '../ui';
import { formatRupiah } from '../lib/formatters';
import { useSessionContext } from '../session-context';
import { localeIntl, useBahasa, type Bahasa, type Terjemah } from '../lib/bahasa';

/** Fallback Suspense halaman checkout (dirender dari server component). */
export function CheckoutFallback() {
  const { t } = useBahasa();
  return (
    <div className="mx-auto w-full max-w-xl space-y-3 rounded-dd-lg border border-dd-line bg-dd-surface p-6">
      {t('Menyiapkan checkout…')}
    </div>
  );
}

/** Poin ringkasan pembelian dari `ringkasanPembelian`; jumlah hari dijadikan variabel supaya bisa diterjemahkan. */
function terjemahPoin(t: Terjemah, poin: string) {
  const hari = /(\d+) hari/.exec(poin);
  return hari ? t(poin.replace(hari[0], '{n} hari'), { n: hari[1]! }) : t(poin);
}

export function CheckoutView() {
  const { t, bahasa } = useBahasa();
  const params = useSearchParams();
  const router = useTrackedRouter();
  const feedback = useAppFeedback();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  const packageId = params.get('package') || params.get('packageId') || '';
  const branchId = params.get('branch') || params.get('branchId');
  const requestedClassTypeId = params.get('classType') || params.get('classTypeId') || '';
  const slot = params.get('slot') || params.get('slotId');
  const orderId = params.get('order') || params.get('orderId');
  const [options, setOptions] = useState<CheckoutOptions | null>(null);
  const [selectedClassTypeId, setSelectedClassTypeId] = useState('');
  // Persetujuan Syarat & Ketentuan pembelian; dikirim ke server dan dicatat per pesanan.
  const [setujuSyarat, setSetujuSyarat] = useState(false);
  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherError, setVoucherError] = useState('');
  const [voucherPreview, setVoucherPreview] = useState<{
    code: string;
    packagePromotionDiscountRp: number;
    discountRp: number;
    priceAfterDiscountRp: number;
    discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT';
    discountValue?: number;
  } | null>(null);
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [targetId, setTargetId] = useState('');
  /** Paket member yang akan diperpanjang, dikirim dari tombol "Perpanjang masa aktif" di Paket Saya. */
  const requestedTargetId = params.get('target') || '';

  const effectiveBranchId = branchId?.trim() || options?.package.branchId || '';

  useEffect(() => {
    setLoading(true);
    setError('');
    setErrorCode('');
    setVoucherError('');
    const request = orderId
      ? browserOrderClient.detail(orderId).then((value) => setOrder(value))
      : packageId
        ? browserOrderClient.checkout(packageId, branchId).then((value) => {
            setOptions(value);
            // Paket perpanjangan: bila hanya satu paket yang bisa diperpanjang, langsung terpilih.
            const eligible = (value.extension?.targets ?? []).filter((item) => item.extensionsLeft > 0);
            const diminta = eligible.find((item) => item.customerPackageId === requestedTargetId);
            setTargetId(diminta ? diminta.customerPackageId : eligible.length === 1 ? eligible[0]!.customerPackageId : '');

            const requestedIsValid = value.package.classTypes.some(
              (item) => item.id === requestedClassTypeId,
            );

            setSelectedClassTypeId(
              requestedIsValid
                ? requestedClassTypeId
                : value.package.classTypes.length === 1
                  ? value.package.classTypes[0]!.id
                  : '',
            );
          })
        : Promise.reject(new Error('RESOURCE_NOT_FOUND'));
    request
      .catch((cause) => {
        const details = orderErrorDetails(cause);
        setError(details.message);
        setErrorCode(details.code);
      })
      .finally(() => setLoading(false));
  }, [branchId, orderId, packageId, requestedClassTypeId, requestedTargetId]);

  if (loading)
    return (
      <section className="rounded-none border border-ed-line bg-white p-6 shadow-none">
        <Skeleton label={t('Menyiapkan checkout')} />
      </section>
    );

  if (order) {
    return (
      <main className="space-y-6 pt-2" aria-labelledby="checkout-title">
        <header>
          <p className="text-[13px] font-bold text-ed-green">
            {t('Checkout aman')}
          </p>
          <h1 id="checkout-title" className="font-serif mt-2 text-2xl font-normal tracking-tight text-ed-ink sm:text-3xl">
            {t('Selesaikan pembayaran')}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ed-muted">
            {t('Gunakan nominal yang ditampilkan agar transfer dapat dicocokkan, lalu unggah bukti pada halaman ini.')}
          </p>
        </header>
        <CustomerPaymentFlow order={order} onUpdated={setOrder} />
      </main>
    );
  }

  if (!packageId || !options) {
    const isAuthError =
      errorCode === 'UNAUTHORIZED' ||
      errorCode === 'HTTP_401' ||
      error?.toLowerCase().includes('sesi') ||
      error?.toLowerCase().includes('unauthorized') ||
      error?.toLowerCase().includes('401') ||
      sessionContext?.status === 'unauthenticated';

    const checkoutDestination = packageId
      ? `/checkout?package=${packageId}${branchId ? `&branch=${branchId}` : ''}${requestedClassTypeId ? `&classType=${requestedClassTypeId}` : ''}${slot ? `&slot=${encodeURIComponent(slot)}` : ''}`
      : '/packages';
    const returnTo = encodeURIComponent(checkoutDestination);

    if (isAuthError && packageId) {
      return (
        <section className="rounded-none border border-ui bg-white p-8 shadow-none max-w-xl mx-auto text-center space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-none border border-ed-line bg-ed-tint text-ed-forest">
            <ShieldCheck className="size-6" />
          </div>
          <p className="text-[13px] font-bold text-ed-green">
            {t('Pembelian Paket Sesi')}
          </p>
          <h1 className="font-serif text-2xl font-normal tracking-tight text-ed-ink sm:text-3xl">
            {t('Masuk untuk Melanjutkan Pembelian')}
          </h1>
          <p className="text-[17px] leading-relaxed text-ed-muted">
            {t('Untuk mengaitkan paket sesi Pilates dengan akun Anda dan memproses pembayaran secara aman, silakan masuk atau buat akun baru terlebih dahulu.')}
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
            <ButtonLink href={`/sign-in?returnTo=${returnTo}`} className="w-full sm:w-auto min-h-[44px]">
              {t('Masuk ke Akun')}
            </ButtonLink>
            <ButtonLink variant="secondary" href={`/register?returnTo=${returnTo}`} className="w-full sm:w-auto min-h-[44px] border-ui">
              {t('Daftar Akun Baru')}
            </ButtonLink>
          </div>
        </section>
      );
    }

    const isVerificationRequired =
      errorCode === 'CUSTOMER_VERIFICATION_REQUIRED' ||
      errorCode === 'IDENTITY_VERIFICATION_REQUIRED' ||
      (sessionContext?.status === 'authenticated' &&
        session?.identityVerificationStatus &&
        session?.identityVerificationStatus !== 'APPROVED');

    if (isVerificationRequired) {
      const isPending =
        session?.identityVerificationStatus === 'PENDING' ||
        error?.toLowerCase().includes('sedang diperiksa') ||
        error?.toLowerCase().includes('sedang berlangsung');

      return (
        <section className="rounded-none border border-ui bg-white p-8 shadow-none max-w-xl mx-auto text-center space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-none border border-amber-800/20 bg-amber-50 text-amber-900">
            <ShieldCheck className="size-6" />
          </div>
          <p className="text-[13px] font-bold text-amber-900">
            {t('Verifikasi Identitas')}
          </p>
          <h1 className="font-serif text-2xl font-normal tracking-tight text-ed-ink sm:text-3xl">
            {isPending ? t('Verifikasi identitas sedang diproses') : t('Pembelian paket belum bisa diproses')}
          </h1>
          <p className="text-[17px] leading-relaxed text-ed-muted">
            {isPending
              ? t('Data kamu sedang diperiksa tim studio. Kami kabari lewat WhatsApp kalau sudah selesai.')
              : t('Identitas kamu belum diverifikasi. Isi data verifikasi dulu, sekitar 2 menit.')}
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
            <ButtonLink href={`/account/verification?returnTo=${returnTo}`} className="w-full sm:w-auto min-h-[44px]">
              {isPending ? t('Lihat status verifikasi') : t('Isi data verifikasi')}
            </ButtonLink>
            <ButtonLink variant="secondary" href="/packages" className="w-full sm:w-auto min-h-[44px] border-ui">
              {t('Kembali ke paket')}
            </ButtonLink>
          </div>
        </section>
      );
    }

    return (
      <section className="rounded-none border border-ui bg-white p-6 shadow-none">
        <p className="text-[13px] font-bold text-ed-green">{t('Checkout')}</p>
        <h1 className="font-serif mt-2 text-2xl font-normal tracking-tight text-ed-ink">{t('Paket belum tersedia')}</h1>
        <p className="mt-2 text-[17px] leading-relaxed text-ed-muted">
          {t('Checkout harus dimulai dari paket dan studio yang sesuai.')}
        </p>
        {error && (
          <div className="mt-5">
            <AlertBanner
              tone="danger"
              title={t('Checkout belum dapat dimuat')}
              message={t(error)}
              onDismiss={() => {
                setError('');
                setErrorCode('');
              }}
            />
          </div>
        )}
        <ButtonLink className="mt-5 min-h-[44px]" href="/packages">
          {t('Lihat paket')}
        </ButtonLink>
      </section>
    );
  }

  const extension = options.extension ?? null;
  const readyToSubmit = (extension ? Boolean(targetId) : Boolean(selectedClassTypeId)) && setujuSyarat;

  return (
    <main className="space-y-6 pt-2" aria-labelledby="checkout-title">
      <header>
        <Link
          href={`/packages?branch=${encodeURIComponent(options.package.branchId)}`}
          className="inline-flex items-center gap-2 text-sm font-semibold text-ed-forest hover:text-ed-green no-underline min-h-[44px]"
        >
          <ArrowLeft className="size-4" />
          {t('Kembali ke paket')}
        </Link>
        <p className="mt-5 text-[13px] font-bold text-ed-green">
          {t('Checkout aman')}
        </p>
        <h1 id="checkout-title" className="font-serif mt-2 text-2xl font-normal tracking-tight text-ed-ink sm:text-3xl">
          {t('Ringkasan pembelian')}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ed-muted">
          {t('Periksa paket dan studio sebelum membuat pesanan. Nominal transfer terverifikasi akan ditampilkan setelah pesanan berhasil dibuat.')}
        </p>
      </header>

      {error && (
        <AlertBanner
          tone="danger"
          title={
            errorCode === 'CUSTOMER_VERIFICATION_REQUIRED' ||
            errorCode === 'IDENTITY_VERIFICATION_REQUIRED'
              ? t('Pembelian paket belum bisa diproses')
              : t('Pesanan belum berhasil dibuat')
          }
          message={
            errorCode === 'CUSTOMER_VERIFICATION_REQUIRED' ||
            errorCode === 'IDENTITY_VERIFICATION_REQUIRED'
              ? t('Identitas kamu belum diverifikasi. Isi data verifikasi dulu, sekitar 2 menit.')
              : t(error)
          }
          onDismiss={() => {
            setError('');
            setErrorCode('');
          }}
          action={
            errorCode === 'CUSTOMER_VERIFICATION_REQUIRED' ||
            errorCode === 'IDENTITY_VERIFICATION_REQUIRED'
              ? {
                  label: t('Isi data verifikasi'),
                  onSelect: () => {
                    const checkoutDestination = `/checkout?package=${packageId}${branchId ? `&branch=${branchId}` : ''}${selectedClassTypeId ? `&classType=${selectedClassTypeId}` : ''}${slot ? `&slot=${encodeURIComponent(slot)}` : ''}`;
                    window.location.assign(
                      `/account/verification?returnTo=${encodeURIComponent(checkoutDestination)}`,
                    );
                  },
                }
              : undefined
          }
        />
      )}


      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,.85fr)]">
        <section className="rounded-none border border-ed-line bg-white p-5 shadow-none sm:p-6">
          <p className="text-[13px] font-bold text-ed-green">
            {t('Paket dipilih')}
          </p>
          <h2 className="font-serif mt-3 text-2xl font-normal tracking-tight text-ed-ink">{options.package.name}</h2>
          <p className="mt-1 text-sm text-ed-muted">
            {options.package.classTypes.find((item) => item.id === selectedClassTypeId)?.name ??
              t('Pilih jenis kelas')}{' '}
            · {options.package.isMultiBranch ? t('Semua Cabang (Multi-Branch)') : options.package.branchName}
          </p>

          {options.package.classTypes.length > 1 && (
            <div className="mt-5 max-w-md">
              <SearchSelect
                label={t('Jenis kelas')}
                description={t('Pilih satu jenis kelas yang akan digunakan untuk paket ini.')}
                value={selectedClassTypeId}
                placeholder={t('Pilih jenis kelas')}
                options={options.package.classTypes.map((item) => ({
                  id: item.id,
                  label: item.name,
                }))}
                onChange={(value) => {
                  setSelectedClassTypeId(value);
                  setVoucherPreview(null);
                  setVoucherError('');
                }}
              />
            </div>
          )}
          <dl className="mt-6 grid gap-3 sm:grid-cols-3">
            {extension ? (
              <>
                <div className="rounded-none border border-ed-line/70 bg-ed-tint/40 p-4">
                  <dt className="text-[13px] font-medium text-ed-muted">{t('Jenis paket')}</dt>
                  <dd className="mt-1 font-serif text-lg text-ed-ink">{t('Perpanjangan masa aktif')}</dd>
                </div>
                <div className="rounded-none border border-ed-line/70 bg-ed-tint/40 p-4">
                  <dt className="text-[13px] font-medium text-ed-muted">{t('Tambahan masa aktif')}</dt>
                  <dd className="mt-1 font-serif text-lg text-ed-ink">{t('{n} hari', { n: extension.days })}</dd>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-none border border-ed-line/70 bg-ed-tint/40 p-4">
                  <dt className="text-[13px] font-medium text-ed-muted">{t('Jumlah sesi')}</dt>
                  <dd className="mt-1 font-serif text-lg text-ed-ink">{t('{n} sesi', { n: options.package.sessionCount })}</dd>
                </div>
                <div className="rounded-none border border-ed-line/70 bg-ed-tint/40 p-4">
                  <dt className="text-[13px] font-medium text-ed-muted">{t('Masa berlaku')}</dt>
                  <dd className="mt-1 font-serif text-lg text-ed-ink">{t('{n} hari', { n: options.package.durationDays })}</dd>
                </div>
              </>
            )}
            <div className="rounded-none border border-ed-line/70 bg-ed-tint/40 p-4">
              <dt className="text-[13px] font-medium text-ed-muted">{t('Harga paket')}</dt>
              <dd className="mt-2">
                <PackagePrice
                  priceRp={options.package.priceRp}
                  effectivePriceRp={options.package.effectivePriceRp}
                  promotion={options.package.promotion}
                  compact
                />
              </dd>
            </div>
          </dl>
        </section>

        <aside className="rounded-none border border-ed-line bg-ed-tint/60 p-5 sm:p-6">
          <ShieldCheck className="size-7 text-ed-forest" />
          <h2 className="font-serif mt-3 text-lg font-normal tracking-tight text-ed-ink">{t('Transfer manual terverifikasi')}</h2>
          <ul className="mt-4 space-y-3 text-sm leading-relaxed text-ed-muted">
            <li className="flex gap-2">
              <Check className="mt-1 size-4 shrink-0 text-ed-green" />
              {t('Rekening tujuan disimpan sebagai snapshot pesanan.')}
            </li>
            <li className="flex gap-2">
              <Check className="mt-1 size-4 shrink-0 text-ed-green" />
              {t('Tiga digit terakhir pada nominal digunakan sebagai identifikasi transfer.')}
            </li>
            <li className="flex gap-2">
              <Check className="mt-1 size-4 shrink-0 text-ed-green" />
              {t('Bukti pembayaran diperiksa privat oleh Finance.')}
            </li>
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-ed-muted">
            {t('Jangan transfer sebelum pesanan berhasil dibuat dan nominal pembayaran sudah muncul.')}
          </p>
        </aside>
      </div>

      {extension && (
        <ExtensionTargetPicker
          days={extension.days}
          maxPerPackage={extension.maxPerPackage}
          targets={extension.targets}
          value={targetId}
          onChange={setTargetId}
        />
      )}

      <section className="rounded-none border border-ed-line bg-white p-5 shadow-none sm:p-6">
        <h2 className="font-serif text-lg font-normal tracking-tight text-ed-ink">{t('Punya voucher?')}</h2>
        <p className="mt-1 text-sm text-ed-muted">
          {t('Masukkan kode voucher sebelum membuat pesanan. Diskon dihitung otomatis oleh sistem.')}
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextInput
            label={t('Kode voucher')}
            value={voucherCode}
            onChange={(event) => {
              setVoucherCode(event.target.value.toUpperCase());
              setVoucherPreview(null);
              setVoucherError('');
            }}
            placeholder={t('Contoh: WELCOME10')}
            wrapperClassName="sm:flex-1"
          />
          <Button
            type="button"
            variant="secondary"
            disabled={
              voucherBusy ||
              !effectiveBranchId ||
              (!extension && !selectedClassTypeId) ||
              voucherCode.trim().length < 3
            }
            loading={voucherBusy}
            onClick={async () => {
              setVoucherBusy(true);
              setVoucherError('');
              try {
                if (!effectiveBranchId) {
                  setVoucherPreview(null);
                  setVoucherError(t('Cabang checkout tidak valid.'));
                  return;
                }

                const result = await browserOrderClient.previewVoucher(
                  packageId,
                  effectiveBranchId,
                  selectedClassTypeId,
                  voucherCode,
                );
                setVoucherPreview(result);
                feedback.showToast({
                  tone: 'success',
                  title: t('Voucher berhasil diterapkan'),
                  message: t('Hemat {nominal} untuk pesanan Anda.', { nominal: formatRupiah(result.discountRp) }),
                });
              } catch (cause) {
                setVoucherPreview(null);
                const message = t(orderError(cause));
                setVoucherError(message);
                feedback.showToast({
                  tone: 'danger',
                  title: t('Voucher tidak dapat digunakan'),
                  message,
                });
              } finally {
                setVoucherBusy(false);
              }
            }}
          >
            {t('Terapkan voucher')}
          </Button>
        </div>
        {voucherError && (
          <div className="mt-3">
            <AlertBanner
              tone="danger"
              title={t('Voucher tidak dapat digunakan')}
              message={voucherError}
              onDismiss={() => setVoucherError('')}
            />
          </div>
        )}
        {voucherPreview && (
          <dl className="mt-4 grid gap-2 rounded-none border border-ed-line bg-ed-tint/40 p-4 text-sm sm:grid-cols-4">
            {voucherPreview.packagePromotionDiscountRp > 0 && (
              <div>
                <dt className="text-xs text-ed-muted">{t('Promo paket')}</dt>
                <dd className="font-semibold text-ed-forest">
                  -{formatRupiah(voucherPreview.packagePromotionDiscountRp)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-ed-muted">{t('Voucher')}</dt>
              <dd className="font-semibold text-ed-ink">{voucherPreview.code}</dd>
            </div>
            <div>
              <dt className="text-xs text-ed-muted">{t('Diskon')}</dt>
              <dd className="font-semibold text-ed-forest">
                -{formatRupiah(voucherPreview.discountRp)}
                {voucherPreview.discountType === 'PERCENTAGE' && voucherPreview.discountValue ? (
                  <span className="ml-1 text-xs font-bold text-amber-800">
                    ({voucherPreview.discountValue}%)
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ed-muted">{t('Total setelah diskon')}</dt>
              <dd className="font-semibold text-ed-ink">
                {formatRupiah(voucherPreview.priceAfterDiscountRp)}
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section aria-labelledby="syarat-pembelian" className="space-y-3 border border-ed-line bg-white p-4 sm:p-5">
        <h2 id="syarat-pembelian" className="m-0 text-base font-semibold text-ed-ink">
          {t('Sebelum membayar')}
        </h2>
        <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ed-muted">
          {ringkasanPembelian({
            masaBerlakuHari: options.package.durationDays,
            perpanjangan: Boolean(extension),
            hariPerpanjangan: extension?.days,
          }).map((poin) => (
            <li key={poin}>{terjemahPoin(t, poin)}</li>
          ))}
        </ul>
        <CheckboxInput
          label={
            <>
              {t('Saya telah membaca dan menyetujui')}{' '}
              <a href="/terms" target="_blank" rel="noreferrer" className="font-semibold text-ed-green underline">
                {t('Syarat & Ketentuan')}
              </a>
              {t(', termasuk paket hangus saat masa berlaku habis dan perpanjangan maksimal 3 kali.')}
            </>
          }
          checked={setujuSyarat}
          disabled={submitting}
          onChange={(e) => setSetujuSyarat(e.target.checked)}
        />
      </section>

      <StickyActionBar
        description={
          <p>{t('Pesanan memiliki batas pembayaran {jam} jam.', { jam: options.paymentAccount.paymentWindowHours })}</p>
        }
        className="border-ed-line/70"
      >
        <Button
          type="button"
          size="lg"
          fullWidth
          disabled={!readyToSubmit}
          loading={submitting}
          loadingLabel={t('Membuat pesanan…')}
          trailingIcon={<ArrowRight className="size-4" aria-hidden="true" />}
          className="sm:min-w-80"
          onClick={async () => {
            // Membuat pesanan tidak memindahkan uang, jadi tanpa dialog konfirmasi: tombol ini langsung
            // membuka rekening, nominal, dan kolom unggah bukti di layar yang sama.
            if (submitting) return;
            setSubmitting(true);
            setError('');
            try {
              const created = await browserOrderClient.create(
                packageId,
                slot,
                effectiveBranchId,
                selectedClassTypeId,
                voucherPreview?.code,
                options.package,
                extension ? targetId : undefined,
                setujuSyarat,
              );
              setOrder(created);
              router.replace(`/checkout?order=${encodeURIComponent(created.id)}`);
              feedback.showToast({
                tone: 'success',
                title: t('Pesanan berhasil dibuat'),
                message: t('Silakan transfer sesuai nominal yang ditampilkan.'),
              });
            } catch (cause) {
              const details = orderErrorDetails(cause);
              setError(details.message);
              setErrorCode(details.code);
              feedback.showToast({
                tone: 'danger',
                title: t('Pesanan belum berhasil dibuat'),
                message: t(details.message),
              });
            } finally {
              setSubmitting(false);
            }
          }}
        >
          {t('Buat pesanan')}
        </Button>
      </StickyActionBar>
    </main>
  );
}

function tanggalWib(value: string, bahasa: Bahasa) {
  return new Intl.DateTimeFormat(localeIntl(bahasa), { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(
    new Date(value),
  );
}

/** Pilihan paket aktif milik member yang akan diperpanjang (paket perpanjangan masa aktif). */
function ExtensionTargetPicker({
  days,
  maxPerPackage,
  targets,
  value,
  onChange,
}: {
  days: number;
  maxPerPackage: number;
  targets: ExtensionTarget[];
  value: string;
  onChange(value: string): void;
}) {
  const { t, bahasa } = useBahasa();
  const tanggal = (value: string) => tanggalWib(value, bahasa);
  return (
    <section className="rounded-none border border-ed-line bg-white p-5 shadow-none sm:p-6">
      <fieldset>
        <legend className="font-serif text-lg font-normal tracking-tight text-ed-ink">
          {t('Paket yang diperpanjang')}
        </legend>
        <p className="mt-1 text-sm text-ed-muted">
          {t('Masa aktif bertambah {hari} hari dari tanggal berakhir saat ini, setelah pembayaran disetujui. Satu paket bisa diperpanjang paling banyak {maks} kali.', { hari: days, maks: maxPerPackage })}
        </p>
        {targets.length === 0 ? (
          <div className="mt-4">
            <AlertBanner
              tone="warning"
              title={t('Belum ada paket yang bisa diperpanjang')}
              message={t('Perpanjangan tersedia untuk paket aktif maupun paket kedaluwarsa yang masih memiliki sisa sesi (maksimal 3 kali per paket). Jika semua sesi habis atau paket dibekukan, silakan beli paket baru.')}
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-2">
            {targets.map((item) => {
              const full = item.extensionsLeft <= 0;
              return (
                <label
                  key={item.customerPackageId}
                  className={`flex min-h-[44px] items-start gap-3 rounded-none border p-4 text-sm ${
                    value === item.customerPackageId ? 'border-ed-forest bg-ed-tint/40' : 'border-ed-line'
                  } ${full ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name="extensionTarget"
                    value={item.customerPackageId}
                    checked={value === item.customerPackageId}
                    disabled={full}
                    onChange={() => onChange(item.customerPackageId)}
                    className="mt-0.5 size-4 shrink-0 accent-ed-forest"
                  />
                  <span className="grid gap-0.5">
                    <span className="font-semibold text-ed-ink">{item.packageName}</span>
                    <span className="text-ed-muted">
                      {item.kedaluwarsa
                        ? full
                          ? t('Sisa {n} sesi · sudah berakhir {tanggal}', { n: item.remainingSessions, tanggal: tanggal(item.validUntil) })
                          : t('Sisa {n} sesi · sudah berakhir {tanggal}. Aktif lagi sampai {baru} bila dibayar hari ini (dihitung dari hari pembayaran disetujui)', { n: item.remainingSessions, tanggal: tanggal(item.validUntil), baru: tanggal(item.validUntilAfterExtension) })
                        : full
                          ? t('Sisa {n} sesi · berlaku sampai {tanggal}', { n: item.remainingSessions, tanggal: tanggal(item.validUntil) })
                          : t('Sisa {n} sesi · berlaku sampai {tanggal}, menjadi {baru}', { n: item.remainingSessions, tanggal: tanggal(item.validUntil), baru: tanggal(item.validUntilAfterExtension) })}
                    </span>
                    <span className="text-xs text-ed-muted">
                      {full
                        ? item.extensionsPending > 0
                          ? t('Sudah {n} kali diperpanjang dan ada pesanan perpanjangan yang menunggu pembayaran.', { n: item.extensionsUsed })
                          : t('Sudah diperpanjang {maks} kali, batas maksimal.', { maks: maxPerPackage })
                        : t('Sudah diperpanjang {n} dari {maks} kali.', { n: item.extensionsUsed, maks: maxPerPackage })}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
    </section>
  );
}
