'use client';

import Link from 'next/link';
import { ArrowLeft, CalendarDays, CalendarX, CheckCircle, Download, ExternalLink, MapPin, QrCode, User, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  bookingFailure,
  browserBookingClient,
  type BookingClient,
  type CustomerBookingRecord,
  type CustomerRescheduleOptions,
} from '@/api-clients/booking-client';
import { AlertBanner } from '../../components/app-feedback';
import { AksiBooking } from '../../components/customer/aksi-booking';
import { tandaiBerandaSegar } from '@/lib/beranda-segar';
import { Button, ButtonLink } from '../../components/actions';
import { useSessionContext } from '../../session-context';
import { isCustomerOnlySession } from '@/lib/session-audience';
import { PageHeader, Skeleton } from '../../ui';
import { localeIntl, useBahasa } from '../../lib/bahasa';

const statusLabels: Record<string, string> = {
  BOOKED: 'Terjadwal',
  RESCHEDULE_PENDING: 'Menunggu persetujuan',
  CANCELLED: 'Dibatalkan',
  ATTENDED: 'Hadir',
  NO_SHOW: 'Tidak hadir',
};

export function BookingDetailView({
  id,
  client = browserBookingClient,
}: {
  id: string;
  client?: BookingClient;
}) {
  const { t, bahasa } = useBahasa();
  const context = useSessionContext();
  const canLoadReschedule =
    context === null ||
    (context.status === 'authenticated' &&
      isCustomerOnlySession(context.session) &&
      context.hasCapability('reschedule:self:read'));
  const [booking, setBooking] = useState<CustomerBookingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState('');
  const [options, setOptions] = useState<CustomerRescheduleOptions | null>(null);
  const [qrPayload, setQrPayload] = useState<string | null>(null);
  const [qrPassUrl, setQrPassUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState('');
  // Hasil pemeriksaan API: bila `canCancel` false, tombol batalkan tidak ditawarkan. Null = belum diketahui.
  const [cancelOptions, setCancelOptions] = useState<{
    canCancel: boolean;
    unavailableReason: string | null;
    cutoffAt: string;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Batas mandiri dihitung dari cutoff yang dikirim API (mengikuti pengaturan cutoff), bukan angka tetap.
  const cutoffRef = cancelOptions?.cutoffAt ?? options?.cutoffAt ?? null;
  const jamBatas =
    cutoffRef && booking?.classSlot?.startAt
      ? Math.round((booking.classSlot.startAt.getTime() - new Date(cutoffRef).getTime()) / 3600e3)
      : null;
  const batasLabel = jamBatas && jamBatas > 0 ? t('{jam} jam sebelum kelas dimulai', { jam: jamBatas }) : t('batas waktu yang ditentukan studio');

  // Pilihan ganti jadwal dimuat di dialog Ganti jadwal; di sini hanya untuk status permintaan terakhir.
  const loadRescheduleOptions = useCallback(async () => {
    if (!canLoadReschedule) {
      setOptions(null);
      return;
    }
    try {
      setOptions(await client.rescheduleOptions(id));
    } catch {
      setOptions(null);
    }
  }, [canLoadReschedule, client, id]);

  const loadCancelOptions = useCallback(
    async (current: CustomerBookingRecord) => {
      setCancelOptions(null);
      if (current.status !== 'BOOKED' || current.attendance || !client.cancellationOptions) return;
      try {
        setCancelOptions(await client.cancellationOptions(current.id));
      } catch {
        // Tidak diketahui: tombol tetap ditawarkan dan server yang memutuskan dengan pesan yang jelas.
        setCancelOptions(null);
      }
    },
    [client],
  );

  const loadQr = useCallback(
    async (currentBooking: CustomerBookingRecord) => {
      if (currentBooking.status !== 'BOOKED' || !client.issueCheckIn) return;
      if (
        currentBooking.classSlot?.endAt &&
        new Date(currentBooking.classSlot.endAt).getTime() <= Date.now()
      ) {
        setQrError('Kelas telah selesai. Sesi check-in telah ditutup.');
        return;
      }
      setQrLoading(true);
      setQrError('');
      try {
        const res = await client.issueCheckIn(
          currentBooking.id,
          currentBooking.version,
          `self-qr-${currentBooking.id}`,
        );
        if (res?.qrPayload) {
          setQrPayload(res.qrPayload);
          setQrPassUrl(res.passUrl ?? null);
        }
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 410) {
          setQrError('Sesi check-in telah ditutup untuk kelas ini.');
        } else {
          setQrError('Pass QR belum tersedia atau sedang disiapkan oleh studio.');
        }
      } finally {
        setQrLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    if (canvasRef.current && qrPayload) {
      void QRCode.toCanvas(canvasRef.current, qrPayload, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#17392d', light: '#ffffff' },
      }).catch(() => {
        // Abaikan error render canvas jika unmounted
      });
    }
  }, [qrPayload]);

  const downloadQr = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `daily-dose-qr-${id.slice(-8)}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const load = useCallback(async () => {
    setLoading(true);
    setDetailError('');
    try {
      const bookingResult = await client.detail(id);
      setBooking(bookingResult);
      await Promise.all([loadRescheduleOptions(), loadQr(bookingResult), loadCancelOptions(bookingResult)]);
    } catch (cause) {
      setBooking(null);
      setOptions(null);
      setCancelOptions(null);
      setDetailError(await bookingFailure(cause));
    } finally {
      setLoading(false);
    }
  }, [client, id, loadCancelOptions, loadQr, loadRescheduleOptions]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading)
    return (
      <section className="rounded-none border border-ed-line bg-white p-6 shadow-none">
        <Skeleton label={t('Memuat detail booking')} />
      </section>
    );
  if (!booking)
    return (
      <section className="rounded-none border border-ed-line bg-white p-6 shadow-none">
        <h1 className="font-serif text-2xl font-normal tracking-tight text-ed-ink">{t('Booking tidak tersedia')}</h1>
        {detailError && (
          <div className="mt-4">
            <AlertBanner tone="danger" title={t('Detail belum dapat dimuat')} message={t(detailError)} />
          </div>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink href="/bookings">{t('Kembali')}</ButtonLink>
          <ButtonLink href="/contact" variant="secondary">
            {t('Hubungi studio')}
          </ButtonLink>
        </div>
      </section>
    );

  return (
    <main className="space-y-6" aria-labelledby="booking-detail-title">
      <PageHeader
        eyebrow={t('Detail booking')}
        title={booking.classSlot?.classType.name ?? t('Kelas Daily Dose')}
        description={t('{status} · Booking •{kode}', { status: t(statusLabels[booking.status] ?? 'Status booking'), kode: booking.id.slice(-8) })}
        titleId="booking-detail-title"
        backHref="/bookings"
        backLabel={t('Kembali ke Booking Saya')}
      />
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
          <CalendarDays className="size-6 text-ed-forest" />
          <h2 className="mt-4 text-[13px] font-bold text-ed-muted">{t('Waktu Sesi')}</h2>
          <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
            {booking.classSlot
              ? booking.classSlot.startAt.toLocaleString(localeIntl(bahasa), {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  ...(booking.classSlot.startAt.getFullYear() !== new Date().getFullYear() || booking.status !== 'BOOKED'
                    ? { year: 'numeric' }
                    : {}),
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: booking.classSlot.timezone,
                })
              : t('Jadwal tidak tersedia')}
          </p>
        </article>

        <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
          <MapPin className="size-6 text-ed-forest" />
          <h2 className="mt-4 text-[13px] font-bold text-ed-muted">{t('Studio & Lokasi')}</h2>
          <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
            {booking.classSlot?.studio?.name
              ? `${booking.classSlot.studio.name} · ${booking.branch?.name}`
              : (booking.branch?.name ?? t('Studio Daily Dose'))}
          </p>
        </article>

        <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
          <User className="size-6 text-ed-forest" />
          <h2 className="mt-4 text-[13px] font-bold text-ed-muted">{t('Instruktur')}</h2>
          <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
            {booking.classSlot?.instructor?.displayName ?? t('Tim Daily Dose')}
          </p>
        </article>

        {booking.status === 'CANCELLED' ? (
          <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
            <CalendarX className="size-6 text-rose-800" />
            <h2 className="mt-4 text-[13px] font-bold text-rose-800">{t('Status Booking')}</h2>
            <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
              {t('Booking dibatalkan')}
            </p>
          </article>
        ) : booking.status === 'ATTENDED' ? (
          <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
            <CheckCircle className="size-6 text-ed-green" />
            <h2 className="mt-4 text-[13px] font-bold text-ed-muted">{t('Status Kehadiran')}</h2>
            <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
              {t('Selesai dihadiri')}
            </p>
          </article>
        ) : (
          <article className="rounded-none border border-ed-line bg-white p-5 shadow-none">
            <Users className="size-6 text-ed-forest" />
            <h2 className="mt-4 text-[13px] font-bold text-ed-muted">{t('Kapasitas Slot')}</h2>
            <p className="font-serif mt-1 text-sm font-normal text-ed-ink leading-relaxed">
              {booking.classSlot?.capacity
                ? t('{terisi}/{kapasitas} terisi ({sisa} sisa tempat)', {
                    terisi: booking.classSlot.bookedCount ?? 1,
                    kapasitas: booking.classSlot.capacity,
                    sisa: Math.max(0, booking.classSlot.capacity - (booking.classSlot.bookedCount ?? 1)),
                  })
                : t('Tersedia')}
            </p>
          </article>
        )}
      </section>
      {booking.attendance && (
        <AlertBanner
          tone="success"
          title={t('Kehadiran tercatat')}
          message={t('Check-in pada {waktu}.', { waktu: booking.attendance.checkedInAt.toLocaleString(localeIntl(bahasa)) })}
        />
      )}
      {booking.status === 'BOOKED' && !booking.attendance && (
        <section
          className="overflow-hidden rounded-none border border-ed-line bg-ed-tint/30 p-6 shadow-none"
          aria-label={t('Pass Check-in Studio')}
        >
          <div className="flex flex-col items-center text-center sm:flex-row sm:items-start sm:text-left sm:gap-6">
            <div className="flex flex-col items-center">
              <div className="rounded-none border border-ed-line bg-white p-3 shadow-none">
                <canvas ref={canvasRef} className="block size-[220px]" />
              </div>
              {qrLoading && (
                <p className="mt-2 text-xs text-ed-muted animate-pulse">{t('Menyiapkan QR Pass…')}</p>
              )}
              {qrPayload && (
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-3 w-full text-xs"
                  leadingIcon={<Download className="size-3.5" />}
                  onClick={downloadQr}
                >
                  {t('Unduh QR (PNG)')}
                </Button>
              )}
            </div>
            <div className="mt-4 flex-1 sm:mt-0">
              <span className="inline-flex items-center gap-1.5 rounded-none border border-ed-line bg-ed-tint px-3 py-1 text-[13px] font-bold text-ed-forest">
                <QrCode className="size-3.5" />
                {t('Pass Check-in Studio')}
              </span>
              <h2 className="font-serif mt-2 text-lg font-normal tracking-tight text-ed-ink">
                {t('Tunjukkan QR Ini Saat Tiba di Studio')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ed-muted sm:text-sm">
                {t('Tunjukkan kode QR ini ke meja resepsionis untuk mencatat kehadiran Anda. QR aktif mulai 45 menit sebelum sesi kelas dimulai.')}
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-ed-muted">
                <span className="rounded-none bg-white px-2.5 py-1 border border-ed-line font-mono font-medium">
                  {t('Ref: •{kode}', { kode: booking.id.slice(-8) })}
                </span>
                {booking.classSlot && (
                  <span className="rounded-none bg-white px-2.5 py-1 border border-ed-line">
                    {t('Studio: {nama}', { nama: booking.classSlot.studio?.name ?? booking.branch?.name ?? 'Daily Dose' })}
                  </span>
                )}
              </div>
              {qrPassUrl && (
                <div className="mt-4">
                  <a
                    href={qrPassUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-ed-forest underline hover:text-ed-green"
                  >
                    {t('Buka tampilan QR layar penuh')}
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              )}
              {qrError && !qrPayload && (
                <p className="mt-3 text-xs text-amber-900 bg-amber-50 rounded-none p-2 border border-amber-800/20">
                  {t(qrError)}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
      {options?.latestRequest && (
        <AlertBanner
          tone={
            options.latestRequest.status === 'APPROVED'
              ? 'success'
              : options.latestRequest.status === 'REJECTED'
                ? 'danger'
                : 'warning'
          }
          title={
            options.latestRequest.status === 'APPROVED'
              ? t('Jadwal sudah dipindah')
              : options.latestRequest.status === 'REJECTED'
                ? t('Ganti jadwal ditolak')
                : t('Menunggu persetujuan')
          }
          message={
            options.latestRequest.status === 'PENDING'
              ? t('Kursi Anda pada jadwal kelas awal tetap aman sampai tim studio memberikan keputusan.')
              : options.latestRequest.status === 'APPROVED'
                ? t('Booking Anda sudah dipindahkan ke jadwal baru.')
                : t('Booking tetap berada di jadwal semula. Hubungi studio bila Anda memerlukan bantuan.')
          }
        />
      )}
      {booking.status === 'BOOKED' && !booking.attendance && (
        <section
          aria-labelledby="ubah-booking"
          className="space-y-3 rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6"
        >
          <h2 id="ubah-booking" className="m-0 text-xl font-semibold text-dd-ink">
            {t('Ubah atau batalkan')}
          </h2>
          <p className="m-0 text-base text-dd-muted">
            {t('Ganti jadwal dan pembatalan langsung bisa sampai {batas}. Setelah itu, ajukan pembatalan dan Manager studio yang memutuskan.', { batas: batasLabel })}
          </p>
          <AksiBooking
            booking={{
              id: booking.id,
              classSlotId: booking.classSlot?.id ?? '',
              customerPackageId: booking.customerPackageId ?? null,
              className: booking.classSlot?.classType?.name ?? t('Kelas'),
              timezone: booking.classSlot?.timezone ?? 'Asia/Jakarta',
            }}
            client={client as BookingClient}
            onBerubah={() => {
              tandaiBerandaSegar();
              void load();
            }}
          />
        </section>
      )}
    </main>
  );
}
