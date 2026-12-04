'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Sparkles,
  Timer,
  User,
  Users,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  bookingFailure,
  browserBookingClient,
  type Booking,
  type BookingClient,
  type CustomerBookingOptions,
} from '@/api-clients/booking-client';
import { AlertBanner, useAppFeedback } from '../../components/app-feedback';
import { Button, ButtonLink } from '../../components/actions';
import { EmptyState, Skeleton, StatusBadge } from '../../ui';
import { tandaiBerandaSegar } from '@/lib/beranda-segar';
import { localeIntl, useBahasa } from '../../lib/bahasa';

/** Mengisi `{kunci}` di teks terjemahan dengan elemen (mis. teks tebal) tanpa memecah kalimat. */
function sisipkan(teks: string, isi: Record<string, ReactNode>) {
  return teks.split(/(\{\w+\})/).map((bagian, i) => {
    const kunci = /^\{(\w+)\}$/.exec(bagian)?.[1];
    return <Fragment key={i}>{kunci && kunci in isi ? isi[kunci] : bagian}</Fragment>;
  });
}

const dateTime = (value: Date, timezone: string, locale = 'id-ID') =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(value);

const eligibilityCopy = {
  IDENTITY_VERIFICATION_REQUIRED: {
    title: 'Verifikasi identitas diperlukan',
    description: 'Ambil foto selfie dulu sebelum memesan kelas. Tidak perlu KTP.',
  },
  MATCHING_PACKAGE_REQUIRED: {
    title: 'Paket yang sesuai diperlukan',
    description: 'Anda belum memiliki paket aktif untuk studio dan tipe kelas ini.',
  },
  INSUFFICIENT_AVAILABLE_SESSION: {
    title: 'Saldo sesi belum mencukupi',
    description:
      'Paket yang sesuai tersedia, tetapi seluruh saldonya sudah terpakai atau direservasi.',
  },
  SLOT_FULL: {
    title: 'Kelas sudah penuh',
    description: 'Kapasitas kelas ini tidak lagi tersedia. Pilih jadwal lain untuk melanjutkan.',
  },
  SLOT_UNAVAILABLE: {
    title: 'Kelas tidak tersedia',
    description: 'Status kelas berubah dan booking tidak dapat dilanjutkan.',
  },
  BOOKING_CUTOFF_PASSED: {
    title: 'Waktu booking sudah ditutup',
    description: 'Hubungi studio jika Anda memerlukan bantuan untuk jadwal ini.',
  },
  ALREADY_BOOKED: {
    title: 'Anda sudah terdaftar di kelas ini',
    description:
      'Booking kedua di kelas yang sama hanya bisa dengan paket yang boleh membawa teman.',
  },
} as const;

const createIntent = () => ({ signature: '', key: crypto.randomUUID() });

function ClassSessionDetailCard({
  slot,
  eligibility,
  durationMinutes,
}: {
  slot: CustomerBookingOptions['slot'];
  eligibility: CustomerBookingOptions['eligibility'];
  durationMinutes: number;
}) {
  const { t, bahasa } = useBahasa();
  const locale = localeIntl(bahasa);
  const roomName = slot.room?.name || slot.studio?.name || t('Studio Utama');
  // Label mengikuti jenis kelas yang dipesan, bukan nama alat yang tidak ada di datanya.
  const modalityLabel =
    {
      GROUP: 'Kelas grup',
      PRIVATE: 'Kelas private',
      DUET: 'Kelas duet',
      SEMI_PRIVATE: 'Kelas semi private',
    }[slot.classType.modality ?? ''] ?? 'Kelas Pilates';

  return (
    <section className="rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6 space-y-5">
      {/* Top Header: Modality + Badges */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-dd-success-soft px-2.5 py-0.5 text-xs font-semibold text-dd-forest border border-dd-success/30">
              {t(modalityLabel)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-dd-surface-muted px-2.5 py-0.5 text-xs font-medium text-dd-muted">
              <Building2 className="size-3 text-dd-muted" />
              {roomName}
            </span>
          </div>
          <h2 className="mt-2.5 text-2xl font-semibold sm:text-3xl text-dd-ink">
            {slot.classType.name}
          </h2>
          <p className="mt-1 text-sm text-dd-muted flex items-center gap-1.5">
            <MapPin className="size-4 shrink-0 text-dd-forest" />
            <span className="font-medium text-dd-ink">{slot.branch.name}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {slot.available <= 0 ? (
            <StatusBadge tone="danger">{t('Penuh')}</StatusBadge>
          ) : slot.available <= 2 ? (
            <StatusBadge tone="warning">{t('Sisa {n} Kuota', { n: slot.available })}</StatusBadge>
          ) : (
            <StatusBadge tone="success">{t('{n} Kuota Tersedia', { n: slot.available })}</StatusBadge>
          )}
        </div>
      </div>

      {/* Grid of Key Session Metrics */}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Waktu & Tanggal */}
        <div className="rounded-dd-lg bg-dd-surface-muted p-4">
          <dt className="flex items-center gap-1.5 text-xs text-dd-muted">
            <Clock className="size-3.5 text-dd-forest" />
            {t('Waktu Sesi')}
          </dt>
          <dd className="mt-1 font-semibold text-dd-ink text-sm sm:text-base">
            {new Intl.DateTimeFormat(locale, {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: slot.timezone,
            }).format(slot.startAt)}{' '}
            –{' '}
            {new Intl.DateTimeFormat(locale, {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: slot.timezone,
            }).format(slot.endAt)}{' '}
            WIB
          </dd>
          <p className="mt-1 text-xs text-dd-muted">
            {new Intl.DateTimeFormat(locale, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: slot.timezone,
            }).format(slot.startAt)}
          </p>
        </div>

        {/* Durasi */}
        <div className="rounded-dd-lg bg-dd-surface-muted p-4">
          <dt className="flex items-center gap-1.5 text-xs text-dd-muted">
            <Timer className="size-3.5 text-dd-forest" />
            {t('Durasi Latihan')}
          </dt>
          <dd className="mt-1 font-semibold text-dd-ink text-sm sm:text-base">{t('{n} menit', { n: durationMinutes })}</dd>
          <p className="mt-1 text-xs text-dd-muted">{t('Sesi terpandu')}</p>
        </div>

        {/* Instruktur */}
        <div className="rounded-dd-lg bg-dd-surface-muted p-4">
          <dt className="flex items-center gap-1.5 text-xs text-dd-muted">
            <User className="size-3.5 text-dd-forest" />
            {t('Instruktur')}
          </dt>
          <dd className="mt-1 font-semibold text-dd-ink text-sm sm:text-base truncate">
            {slot.instructor?.displayName ?? t('Tim Daily Dose')}
          </dd>
          <p className="mt-1 text-xs text-dd-muted">{t('Instruktur Bersertifikat')}</p>
        </div>

        {/* Kapasitas & Kuota */}
        <div className="rounded-dd-lg bg-dd-surface-muted p-4">
          <dt className="flex items-center gap-1.5 text-xs text-dd-muted">
            <Users className="size-3.5 text-dd-forest" />
            {t('Kapasitas Kelas')}
          </dt>
          <dd className="mt-1 font-semibold text-dd-ink text-sm sm:text-base">
            {t('{n} dari {kapasitas} slot', { n: slot.available, kapasitas: slot.capacity })}
          </dd>
          <p className="mt-1 text-xs text-dd-muted">
            {slot.bookedCount > 0 ? t('{n} peserta terdaftar', { n: slot.bookedCount }) : t('Belum ada reservasi')}
          </p>
        </div>
      </dl>

      {/* Alamat Lengkap & Batas Cutoff */}
      <div className="grid gap-3 pt-1 sm:grid-cols-2 text-xs">
        {slot.branch.address && (
          <div className="flex items-start gap-2 rounded-dd-lg border border-dd-line/60 bg-white p-3 text-dd-muted">
            <MapPin className="size-4 shrink-0 text-dd-forest mt-0.5" />
            <div>
              <strong className="block text-dd-ink font-semibold">{t('Alamat Studio:')}</strong>
              <span>{slot.branch.address}</span>
            </div>
          </div>
        )}
        <div className="flex items-start gap-2 rounded-dd-lg border border-dd-line/60 bg-white p-3 text-dd-muted">
          <Clock className="size-4 shrink-0 text-dd-forest mt-0.5" />
          <div>
            <strong className="block text-dd-ink font-semibold">{t('Batas Reservasi:')}</strong>
            <span>
              {t('Ditutup {waktu} WIB', {
                waktu: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: slot.timezone,
                }).format(eligibility.cutoffAt),
              })}
            </span>
          </div>
        </div>
      </div>

      {/* Deskripsi Kelas jika ada */}
      {slot.classType.description && (
        <div className="rounded-dd-lg bg-dd-surface-muted/60 p-3.5 text-xs text-dd-muted leading-relaxed flex items-start gap-2 border border-dd-line/40">
          <Info className="size-4 shrink-0 text-dd-forest mt-0.5" />
          <span>{slot.classType.description}</span>
        </div>
      )}
    </section>
  );
}

export function CustomerBookingFlow({ client = browserBookingClient }: { client?: BookingClient }) {
  const { t, bahasa } = useBahasa();
  const router = useRouter();
  const feedback = useAppFeedback();
  const [options, setOptions] = useState<CustomerBookingOptions | null>(null);
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [step, setStep] = useState<'select' | 'review'>('select');
  const [status, setStatus] = useState<'loading' | 'ready' | 'submitting' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const intent = useRef(createIntent());
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    const slot = new URLSearchParams(window.location.search).get('slot');
    if (!slot) {
      router.replace('/classes');
      return;
    }
    client
      .options(slot)
      .then((result) => {
        setOptions(result);
        setSelectedPackageId(result.packages[0]?.id ?? '');
        setStatus('ready');
      })
      .catch(async (error) => {
        setMessage(await bookingFailure(error));
        setStatus('error');
      });
  }, [client]);

  if (status === 'loading') {
    return (
      <section className="rounded-dd-xl border border-dd-line bg-white p-6">
        <Skeleton label={t('Menyiapkan rincian booking…')} />
      </section>
    );
  }

  if (!options) {
    return (
      <section className="rounded-dd-xl border border-dd-line bg-white p-6">
        <EmptyState
          title={status === 'error' ? t('Jadwal kelas tidak dapat dibuka') : t('Pilih jadwal kelas terlebih dahulu')}
          description={
            message ? t(message) : t('Silakan buka halaman jadwal kelas dan pilih sesi latihan yang ingin Anda ikuti.')
          }
        />
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/classes#schedule" leadingIcon={<ArrowLeft className="size-4" />}>
            {t('Kembali ke jadwal')}
          </ButtonLink>
          {status === 'error' && (
            <ButtonLink variant="secondary" href="/contact">
              {t('Hubungi studio')}
            </ButtonLink>
          )}
        </div>
      </section>
    );
  }

  const { slot } = options;
  const selectedPackage = options.packages.find(({ id }) => id === selectedPackageId);
  const purchaseUrl = `/packages?branch=${encodeURIComponent(slot.branchId)}&classType=${encodeURIComponent(slot.classTypeId)}&slot=${encodeURIComponent(slot.id)}`;
  const eligibility = options.eligibility;
  const eligibilityMessage = eligibility.reasonCode
    ? eligibilityCopy[eligibility.reasonCode]
    : null;

  const durationMinutes = Math.max(
    15,
    Math.round((slot.endAt.getTime() - slot.startAt.getTime()) / 60_000),
  );

  const cleanPhone = slot.branch?.supportWhatsappE164?.replace(/[^0-9]/g, '');
  // i18n-abaikan: pesan WhatsApp untuk admin studio tetap berbahasa Indonesia.
  const waText = encodeURIComponent(
    `Halo ${slot.branch.name}, saya ingin menanyakan sesi ${slot.classType.name} pada ${dateTime(slot.startAt, slot.timezone)}.`,
  );
  const whatsappUrl = cleanPhone ? `https://wa.me/${cleanPhone}?text=${waText}` : null;

  return (
    <main className="space-y-6 pt-2" aria-labelledby="customer-booking-title">
      {/* Header */}
      <header>
        <Link
          href="/classes#schedule"
          className="inline-flex items-center gap-2 text-sm font-semibold text-dd-forest no-underline hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t('Kembali ke jadwal')}
        </Link>
        <p className="mt-5 text-[13px] font-bold text-dd-forest">
          {t('Booking kelas')}
        </p>
        <h1 id="customer-booking-title" className="mt-2 text-2xl font-semibold sm:text-3xl">
          {t('Konfirmasi reservasi kelas')}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-dd-muted">
          {t('Pilih paket aktif yang sesuai untuk mengonfirmasi sesi latihan Anda. Satu kuota sesi akan direservasi setelah konfirmasi berhasil.')}
        </p>
      </header>

      {message && (
        <AlertBanner
          tone="danger"
          title={t('Booking belum dapat diproses')}
          message={t(message)}
          onDismiss={() => setMessage('')}
        />
      )}

      {/* Step Tracker (Identical to Checkout) - shown when booking not done and eligible */}
      {!booking && eligibility.canBook && (
        <ol
          aria-label={t('Tahapan booking')}
          className="grid grid-cols-2 gap-2 rounded-dd-xl border border-dd-line bg-white p-3"
        >
          {[
            { key: 'select', label: '1. Pilih paket' },
            { key: 'review', label: '2. Review & Konfirmasi' },
          ].map(({ key, label }, index) => {
            const isActive = step === key;
            const isDone = step === 'review' && key === 'select';
            return (
              <li
                key={label}
                aria-current={isActive ? 'step' : undefined}
                className={`flex items-center gap-2 rounded-dd-lg px-3 py-2 text-xs font-semibold sm:text-sm ${
                  isActive
                    ? 'bg-dd-forest text-white'
                    : isDone
                      ? 'bg-dd-success-soft text-dd-success'
                      : 'text-dd-muted'
                }`}
              >
                <span className="grid size-6 place-items-center rounded-full border border-current text-[11px]">
                  {isDone ? <Check className="size-3.5 stroke-[2.5]" /> : index + 1}
                </span>
                {t(label)}
              </li>
            );
          })}
        </ol>
      )}

      {/* Booking Result (Success View) */}
      {booking ? (
        <section
          className="rounded-dd-xl border border-dd-success/30 bg-dd-success-soft p-6"
          aria-live="polite"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-8 text-dd-success shrink-0" aria-hidden="true" />
            <div>
              <p className="text-[13px] font-bold text-dd-success">
                {t('Booking berhasil')}
              </p>
              <h2 className="text-2xl font-semibold text-dd-ink">{slot.classType.name}</h2>
            </div>
          </div>

          <p className="mt-3 text-sm leading-6 text-dd-muted">
            {sisipkan(t('Sesi latihan Anda pada {waktu} di {cabang} telah terkonfirmasi.'), {
              waktu: <strong>{dateTime(slot.startAt, slot.timezone, localeIntl(bahasa))}</strong>,
              cabang: <strong>{slot.branch.name}</strong>,
            })}
          </p>

          <dl className="mt-5 grid gap-3 rounded-dd-lg bg-white/80 p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-dd-muted">{t('ID Referensi')}</dt>
              <dd className="mt-1 font-mono font-semibold text-dd-ink">•{booking.id.slice(-8)}</dd>
            </div>
            <div>
              <dt className="text-xs text-dd-muted">{t('Paket Digunakan')}</dt>
              <dd className="mt-1 font-semibold text-dd-ink truncate">{selectedPackage?.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-dd-muted">{t('Sisa Sesi Tersedia')}</dt>
              <dd className="mt-1 font-semibold text-dd-success">
                {t('{n} sesi', { n: selectedPackage?.projectedAvailable ?? 0 })}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonLink
              href={`/bookings/${encodeURIComponent(booking.id)}`}
              leadingIcon={<QrCode className="size-4" />}
            >
              {t('Lihat tiket & QR check-in')}
            </ButtonLink>
            <ButtonLink variant="secondary" href="/classes#schedule">
              {t('Kembali ke jadwal')}
            </ButtonLink>
          </div>
        </section>
      ) : !eligibility.canBook && eligibilityMessage ? (
        /* Ineligible State with Full Session Detail Card */
        <div className="space-y-6">
          <ClassSessionDetailCard
            slot={slot}
            eligibility={eligibility}
            durationMinutes={durationMinutes}
          />

          <section className="rounded-dd-xl border border-dd-warning/30 bg-dd-warning-soft/40 p-6 space-y-4">
            <AlertBanner
              tone="warning"
              title={t(eligibilityMessage.title)}
              message={t(eligibilityMessage.description)}
            />

            <div className="rounded-dd-lg bg-white/90 p-4 border border-dd-warning/30 text-xs sm:text-sm text-dd-muted leading-relaxed">
              {eligibility.reasonCode === 'MATCHING_PACKAGE_REQUIRED' && (
                <p>
                  {sisipkan(
                    t('Untuk mengikuti sesi {kelas} di {cabang}, Anda memerlukan paket aktif yang berlaku untuk cabang dan jenis kelas ini. Silakan beli paket yang sesuai melalui tautan di bawah, atau hubungi tim studio kami jika Anda memiliki pertanyaan.'),
                    { kelas: <strong>{slot.classType.name}</strong>, cabang: <strong>{slot.branch.name}</strong> },
                  )}
                </p>
              )}
              {eligibility.reasonCode === 'INSUFFICIENT_AVAILABLE_SESSION' && (
                <p>
                  {t('Seluruh saldo kuota sesi pada paket Anda telah direservasi atau terpakai. Anda dapat membeli paket tambahan untuk melanjutkan booking sesi ini.')}
                </p>
              )}
              {eligibility.reasonCode === 'IDENTITY_VERIFICATION_REQUIRED' && (
                <p>
                  {t('Sesuai kebijakan keselamatan Daily Dose Pilates, akun Anda perlu menyelesaikan verifikasi identitas terlebih dahulu sebelum melakukan reservasi mandiri.')}
                </p>
              )}
              {eligibility.reasonCode === 'SLOT_FULL' && (
                <p>
                  {t('Seluruh kapasitas ({n} slot) pada jadwal ini sudah terisi penuh. Silakan pilih jadwal sesi lain yang masih memiliki kuota tersedia.', { n: slot.capacity })}
                </p>
              )}
              {eligibility.reasonCode === 'ALREADY_BOOKED' && (
                <p>
                  {t('Satu akun satu kursi per kelas. Untuk mengajak teman, gunakan paket yang boleh membawa teman (misalnya Double Trouble Deal), atau hubungi studio.')}
                </p>
              )}
              {eligibility.reasonCode === 'BOOKING_CUTOFF_PASSED' && (
                <p>
                  {t('Batas waktu booking mandiri untuk jadwal ini telah ditutup. Silakan hubungi studio secara langsung jika Anda memerlukan bantuan khusus.')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {eligibility.requiredAction === 'COMPLETE_IDENTITY_VERIFICATION' && (
                <ButtonLink href="/account/verification">
                  {t('Selesaikan verifikasi identitas')}
                </ButtonLink>
              )}
              {eligibility.requiredAction === 'BUY_MATCHING_PACKAGE' && (
                <ButtonLink href={purchaseUrl} leadingIcon={<Sparkles className="size-4" />}>
                  {t('Beli paket yang sesuai')}
                </ButtonLink>
              )}
              {whatsappUrl && (
                <ButtonLink
                  variant="secondary"
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  leadingIcon={<MessageCircle className="size-4 text-dd-success" />}
                >
                  {t('Tanya admin studio via WhatsApp')}
                </ButtonLink>
              )}
              {eligibility.requiredAction === 'CONTACT_STUDIO' && !whatsappUrl && (
                <ButtonLink variant="secondary" href="/contact">
                  {t('Hubungi studio')}
                </ButtonLink>
              )}
              <ButtonLink
                variant="secondary"
                href="/classes#schedule"
                leadingIcon={<ArrowLeft className="size-4" />}
              >
                {t('Pilih jadwal lain')}
              </ButtonLink>
            </div>
          </section>
        </div>
      ) : (
        /* Two-Column Booking Layout */
        <form
          aria-label={t('Formulir booking mandiri')}
          onSubmit={(event) => {
            event.preventDefault();
            if (!selectedPackageId || step === 'select') {
              setStep('review');
              return;
            }
            if (isSubmittingRef.current || status === 'submitting') return;
            isSubmittingRef.current = true;
            setStatus('submitting');
            setMessage('');
            const signature = `${slot.id}:${selectedPackageId}`;
            if (intent.current.signature !== signature) {
              intent.current = { signature, key: crypto.randomUUID() };
            }
            void client
              .create(
                {
                  classSlotId: slot.id,
                  customerPackageId: selectedPackageId,
                  source: 'SELF',
                },
                intent.current.key,
              )
              .then((result) => {
                setBooking(result);
                setStatus('ready');
                tandaiBerandaSegar();
                feedback.showToast({
                  tone: 'success',
                  title: t('Booking berhasil dikonfirmasi'),
                  message: t('Sesi {kelas} terjadwal pada {waktu}.', { kelas: slot.classType.name, waktu: dateTime(slot.startAt, slot.timezone, localeIntl(bahasa)) }),
                });
              })
              .catch(async (error) => {
                const msg = await bookingFailure(error);
                setMessage(msg);
                setStatus('error');
                feedback.showToast({
                  tone: 'danger',
                  title: t('Booking belum dapat diproses'),
                  message: t(msg),
                });
              })
              .finally(() => {
                isSubmittingRef.current = false;
              });
          }}
        >
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,.85fr)]">
            {/* Left Column: Class Detail & Package / Review Form */}
            <div className="space-y-5">
              {/* Selected Class Summary Card */}
              <ClassSessionDetailCard
                slot={slot}
                eligibility={eligibility}
                durationMinutes={durationMinutes}
              />

              {/* Step 1: Package Selection */}
              {step === 'select' ? (
                <section className="rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-dd-ink">
                      {t('Pilih paket aktif untuk sesi ini')}
                    </h3>
                    <p className="mt-1 text-xs text-dd-muted">
                      {t('Hanya paket yang sesuai dengan cabang dan jenis kelas ini yang dapat dipilih.')}
                    </p>
                  </div>

                  <div className="space-y-3">
                    {options.packages.map((item) => {
                      const isSelected = selectedPackageId === item.id;
                      return (
                        <label
                          key={item.id}
                          className={`block rounded-dd-lg border p-4 cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-dd-forest bg-dd-forest/5 ring-1 ring-dd-forest'
                              : 'border-dd-line bg-white hover:border-dd-forest/40'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="customerPackageId"
                              value={item.id}
                              checked={isSelected}
                              onChange={() => {
                                setSelectedPackageId(item.id);
                                intent.current = createIntent();
                              }}
                              className="mt-1 size-4 accent-dd-forest"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <strong className="text-base font-semibold text-dd-ink">
                                  {item.name}
                                  {item.kursiTeman && (
                                    <span className="block text-sm font-medium text-dd-forest">
                                      {t('Kursi untuk teman Anda (Anda sudah terdaftar di kelas ini)')}
                                    </span>
                                  )}
                                </strong>
                                <span className="inline-flex items-center rounded-full bg-dd-success-soft px-2.5 py-0.5 text-xs font-semibold text-dd-success">
                                  {t('{n} sesi tersedia', { n: item.available })}
                                </span>
                              </div>

                              <div className="mt-1.5 text-xs text-dd-muted">
                                <span>{t('Setelah booking sisa {n} sesi', { n: item.projectedAvailable })}</span>
                                {' · '}
                                <span>
                                  {t('Berlaku s/d {tanggal}', {
                                    tanggal: new Date(item.expiryAt).toLocaleDateString(localeIntl(bahasa), {
                                      timeZone: 'Asia/Jakarta',
                                      day: 'numeric',
                                      month: 'long',
                                      year: 'numeric',
                                    }),
                                  })}
                                </span>
                              </div>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="rounded-dd-lg bg-dd-surface-muted p-4 text-xs leading-relaxed text-dd-muted">
                    {t('1 kuota sesi akan direservasi dari paket terpilih setelah Anda mengonfirmasi booking.')}
                  </div>

                  <div className="pt-2">
                    <Button
                      disabled={!selectedPackageId}
                      type="submit"
                      fullWidth
                      trailingIcon={<CalendarCheck2 className="size-4" aria-hidden="true" />}
                    >
                      {t('Lanjutkan ke review booking')}
                    </Button>
                  </div>
                </section>
              ) : (
                /* Step 2: Review Final */
                <section className="rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6 space-y-4">
                  <div>
                    <p className="text-[13px] font-bold text-dd-forest">
                      {t('Review reservasi')}
                    </p>
                    <h3 className="mt-1 text-xl font-semibold text-dd-ink">
                      {t('Konfirmasi detail booking')}
                    </h3>
                  </div>

                  <dl className="grid gap-3 rounded-dd-lg bg-dd-surface-muted p-4 text-sm divide-y divide-dd-line/50">
                    <div className="flex items-center justify-between py-2 first:pt-0">
                      <dt className="text-xs text-dd-muted">{t('Studio & Lokasi')}</dt>
                      <dd className="font-semibold text-dd-ink">{slot.branch.name}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-xs text-dd-muted">{t('Jenis Kelas')}</dt>
                      <dd className="font-semibold text-dd-ink">{slot.classType.name}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-xs text-dd-muted">{t('Waktu Sesi')}</dt>
                      <dd className="font-semibold text-dd-ink">
                        {dateTime(slot.startAt, slot.timezone, localeIntl(bahasa))}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-xs text-dd-muted">{t('Instruktur')}</dt>
                      <dd className="font-semibold text-dd-ink">
                        {slot.instructor?.displayName ?? t('Tim Daily Dose')}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-xs text-dd-muted">{t('Paket Digunakan')}</dt>
                      <dd className="font-semibold text-dd-ink truncate max-w-[200px] sm:max-w-xs">
                        {selectedPackage?.name}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2 last:pb-0">
                      <dt className="text-xs text-dd-muted">{t('Saldo Sesi')}</dt>
                      <dd className="font-semibold text-dd-forest">
                        {t('{awal} → {akhir} sesi', { awal: selectedPackage?.available ?? 0, akhir: selectedPackage?.projectedAvailable ?? 0 })}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between pt-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={status === 'submitting'}
                      leadingIcon={<ArrowLeft className="size-4" aria-hidden="true" />}
                      onClick={() => setStep('select')}
                    >
                      {t('Kembali ubah paket')}
                    </Button>
                    <Button
                      disabled={status === 'submitting'}
                      loading={status === 'submitting'}
                      loadingLabel={t('Mengonfirmasi…')}
                      type="submit"
                      leadingIcon={<CalendarCheck2 className="size-4" aria-hidden="true" />}
                    >
                      {t('Ya, konfirmasi booking')}
                    </Button>
                  </div>
                </section>
              )}
            </div>

            {/* Right Column: Studio Guidelines & Policy (Aside) */}
            <aside className="space-y-5">
              <div className="rounded-dd-xl border border-dd-brass/50 bg-dd-brass-soft p-5 sm:p-6">
                <ShieldCheck className="size-8 text-dd-forest" />
                <h3 className="mt-3 text-lg font-semibold text-dd-ink">
                  {t('Kebijakan & panduan studio')}
                </h3>
                <ul className="mt-4 space-y-3 text-sm leading-6 text-dd-muted">
                  <li className="flex gap-2">
                    <Check className="mt-1 size-4 shrink-0 text-dd-forest" />
                    <span>{t('Satu sesi akan langsung direservasi atas nama akun Anda.')}</span>
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-1 size-4 shrink-0 text-dd-forest" />
                    <span>
                      {sisipkan(t('Permohonan reschedule mandiri dapat diajukan hingga tepat {batas} sebelum sesi dimulai.'), {
                        batas: <strong>H-24</strong>,
                      })}
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-1 size-4 shrink-0 text-dd-forest" />
                    <span>
                      {t('QR Code Check-in Pass akan terbit dan siap dipindai di pintu masuk studio.')}
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-1 size-4 shrink-0 text-dd-forest" />
                    <span>
                      {t('Harap hadir 10 menit sebelum kelas dimulai untuk persiapan dan pemanasan.')}
                    </span>
                  </li>
                </ul>
              </div>

              <div className="rounded-dd-xl border border-dd-line bg-white p-5 text-xs leading-relaxed text-dd-muted">
                <p className="flex items-center gap-1.5 font-semibold text-dd-ink mb-1">
                  <MapPin className="size-3.5 text-dd-forest" />
                  {t('Alamat Studio')}
                </p>
                <p className="font-semibold text-dd-ink">{slot.branch.name}</p>
                {slot.branch.address && <p className="mt-1 text-dd-muted">{slot.branch.address}</p>}
                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 font-semibold text-dd-forest no-underline hover:underline"
                  >
                    <MessageCircle className="size-3.5" />
                    {t('Hubungi WhatsApp studio')}
                  </a>
                ) : (
                  <Link
                    href="/contact"
                    className="mt-3 inline-flex items-center gap-1.5 font-semibold text-dd-forest no-underline hover:underline"
                  >
                    <MessageCircle className="size-3.5" />
                    {t('Hubungi customer service studio')}
                  </Link>
                )}
              </div>
            </aside>
          </div>
        </form>
      )}
    </main>
  );
}
