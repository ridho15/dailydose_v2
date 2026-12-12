'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, MessageCircle } from 'lucide-react';
import { browserLedgerClient, type LedgerBalance, type LedgerClient } from '@/api-clients/ledger-client';
import {
  browserOrderClient,
  type CustomerOrder,
  type OrderStatus,
} from '@/api-clients/order-client';
import {
  browserBookingClient,
  type BookingClient,
  type CustomerBookingRecord,
} from '@/api-clients/booking-client';
import {
  browserPublicPackageCatalogClient,
  type PublicPackage,
  type PublicPackageCatalogClient,
} from '@/api-clients/public-package-catalog-client';
import { Button, ButtonLink } from '../../components/actions';
import { useStudioPreference } from '../../components/public/public-experience';
import { SharedPackageMembersDialog } from '../../components/shared-package-members-dialog';
import { formatRupiah } from '../../lib/formatters';
import { useSessionContext } from '../../session-context';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { localeIntl, terjemahkan, useBahasa, type Terjemah } from '../../lib/bahasa';

export function isExpiredPackage(item: LedgerBalance): boolean {
  const isPast = new Date(item.expiryAt).getTime() < Date.now();
  return item.status === 'EXPIRED' || isPast;
}

const labelStatusPaket = (status: string) =>
  ({ FROZEN: 'Dibekukan', DEPLETED: 'Habis', CANCELLED: 'Dibatalkan', SUSPENDED: 'Ditangguhkan' })[status] ?? 'Tidak aktif';

const SEDANG_DIPROSES: readonly OrderStatus[] = ['AWAITING_PAYMENT', 'PENDING', 'ACTION_REQUIRED'];
/** Selama ada pesanan yang diperiksa, halaman memeriksa ulang supaya paket muncul tanpa muat ulang. */
const CEK_ULANG_MS = 60_000;

type OrderClient = Pick<typeof browserOrderClient, 'list'>;

const tanggal = (value: Date | string, locale = 'id-ID') =>
  new Date(value).toLocaleDateString(locale, { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' });

/** "baru saja", "25 menit lalu", "4 jam lalu", "2 hari lalu". */
export function sejak(value: Date | string, now = Date.now(), t: Terjemah = (x, v) => terjemahkan('id', x, v)) {
  const menit = Math.max(0, Math.round((now - new Date(value).getTime()) / 60_000));
  if (menit < 2) return t('baru saja');
  if (menit < 60) return t('{n} menit lalu', { n: menit });
  const jam = Math.round(menit / 60);
  if (jam < 24) return t('{n} jam lalu', { n: jam });
  return t('{n} hari lalu', { n: Math.round(jam / 24) });
}

/** Nomor WhatsApp cabang dari daftar tombol WhatsApp publik (`https://wa.me/<nomor>?text=…`). */
function nomorWa(href: string | undefined) {
  return href?.match(/wa\.me\/(\d+)/)?.[1] ?? null;
}

const LANGKAH = ['Pesanan dibuat', 'Bukti transfer', 'Diperiksa studio', 'Paket aktif'] as const;
const langkahKe: Record<string, number> = { AWAITING_PAYMENT: 1, ACTION_REQUIRED: 1, PENDING: 2 };

function KartuPesanan({ order, waHref }: { order: CustomerOrder; waHref: string | null }) {
  const { t, bahasa } = useBahasa();
  const aktif = langkahKe[order.status] ?? 0;
  const detail = `/orders/${encodeURIComponent(order.id)}?returnTo=${encodeURIComponent('/account/packages')}`;
  return (
    <li className="rounded-dd-xl border border-dd-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-base font-semibold text-dd-ink">{order.packageName}</p>
          <p className="m-0 mt-0.5 text-sm text-dd-muted">
            {[order.branchName, formatRupiah(order.payableAmountRp)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <StatusBadge tone={order.status === 'PENDING' ? 'info' : 'warning'}>
          {order.status === 'PENDING'
            ? t('Sedang diperiksa')
            : order.status === 'ACTION_REQUIRED'
              ? t('Bukti perlu diganti')
              : t('Belum dibayar')}
        </StatusBadge>
      </div>

      <ol aria-label={t('Tahap pesanan')} className="m-0 mt-4 grid list-none grid-cols-4 gap-1.5 p-0">
        {LANGKAH.map((nama, i) => (
          <li key={nama} aria-current={i === aktif ? 'step' : undefined}>
            <span
              className={`block h-1.5 rounded-full ${i < aktif ? 'bg-dd-forest' : i === aktif ? 'bg-dd-brass' : 'bg-dd-line'}`}
            />
            <span
              className={`mt-1.5 block text-xs leading-tight ${i === aktif ? 'font-semibold text-dd-ink' : 'text-dd-muted'}`}
            >
              {t(nama)}
            </span>
          </li>
        ))}
      </ol>

      {order.status === 'PENDING' && (
        <p className="m-0 mt-4 text-[15px] leading-relaxed text-dd-ink">
          {t('Bukti transfer terkirim {waktu}. Studio sedang mencocokkan dengan mutasi rekening. Paket langsung muncul di halaman ini setelah disetujui; tidak perlu mengirim ulang bukti.', { waktu: sejak(order.submittedAt, undefined, t) })}
        </p>
      )}
      {order.status === 'AWAITING_PAYMENT' && (
        <p className="m-0 mt-4 text-[15px] leading-relaxed text-dd-ink">
          {order.expiresAt
            ? t('Transfer tepat {jumlah}, lalu unggah bukti transfernya sebelum {tanggal}.', {
                jumlah: formatRupiah(order.payableAmountRp),
                tanggal: tanggal(order.expiresAt, localeIntl(bahasa)),
              })
            : t('Transfer tepat {jumlah}, lalu unggah bukti transfernya.', { jumlah: formatRupiah(order.payableAmountRp) })}
        </p>
      )}
      {order.status === 'ACTION_REQUIRED' && (
        <p className="m-0 mt-4 text-[15px] leading-relaxed text-dd-ink">
          {t('Bukti transfer belum bisa dicocokkan. Unggah ulang foto bukti yang jelas (nominal dan tanggal terbaca).')}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {order.status === 'PENDING' ? (
          waHref && (
            <ButtonLink
              href={waHref}
              target="_blank"
              rel="noreferrer"
              leadingIcon={<MessageCircle className="size-4" aria-hidden="true" />}
            >
              {t('Tanya studio via WhatsApp')}
            </ButtonLink>
          )
        ) : (
          <ButtonLink href={detail}>
            {order.status === 'ACTION_REQUIRED' ? t('Ganti bukti transfer') : t('Lanjutkan pembayaran')}
          </ButtonLink>
        )}
        <ButtonLink variant="secondary" href={detail}>
          {t('Detail pesanan')}
        </ButtonLink>
      </div>
    </li>
  );
}

const formatRupiahSingkat = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

/** Masa aktif tinggal sebanyak ini atau kurang: tawarkan perpanjangan masa aktif. */
export const BATAS_HARI_PERPANJANG = 14;

/** Tautan checkout paket perpanjangan dengan paket member ini sudah terpilih sebagai target. */
/** Awalan id paket hasil migrasi V1 (sama dengan AWALAN_PAKET_V1 di API). */
export const AWALAN_PAKET_V1 = '50000000-0000-4000-8000-';

export function hrefPerpanjang(
  item: { id: string; expiryAt: Date | string },
  perpanjangan: Pick<PublicPackage, 'id' | 'branchId'> | null | undefined,
  _now?: number,
) {
  if (!perpanjangan) return null;
  const query = new URLSearchParams({ package: perpanjangan.id, branch: perpanjangan.branchId, target: item.id });
  return `/checkout?${query.toString()}`;
}

function KartuPaket({
  item,
  milikSendiri,
  onAnggota,
  perpanjangHref,
}: {
  item: LedgerBalance;
  milikSendiri: boolean;
  onAnggota(): void;
  perpanjangHref?: string | null;
}) {
  const { t, bahasa } = useBahasa();
  const hampirHabis = item.available > 0 && item.available <= 2;
  return (
    <li className="rounded-dd-xl border border-dd-line bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="m-0 text-base font-semibold text-dd-ink">{item.packageName ?? t('Paket kelas')}</p>
          <p className="m-0 mt-0.5 text-sm text-dd-muted">
            {[item.classTypeName, item.branchName].filter(Boolean).join(' · ')}
          </p>
          {item.isShareable && (
            <p className="m-0 mt-1 text-xs font-semibold text-dd-forest">
              {milikSendiri
                ? t('Paket Bersama (Family / Duet)')
                : t('Paket bersama milik {nama}', { nama: item.customer?.displayName ?? t('member lain') })}
            </p>
          )}
          {(item.maksTeman ?? 0) > 0 && (
            <p className="m-0 mt-1 text-xs font-medium text-dd-forest">
              {t('Bisa bawa hingga {n} teman per kelas', { n: item.maksTeman ?? 0 })}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="m-0 text-[32px] font-semibold leading-none tabular-nums text-dd-forest">
            {item.available}
          </p>
          <p className="m-0 mt-1 text-xs text-dd-muted">{t('sesi tersisa')}</p>
        </div>
      </div>
      <p className={`m-0 mt-3 text-sm ${hampirHabis ? 'font-semibold text-dd-warning' : 'text-dd-muted'}`}>
        {t('Berlaku sampai {tanggal}', { tanggal: tanggal(item.expiryAt, localeIntl(bahasa)) })}
        {item.reserved > 0 ? ` · ${t('{n} sesi sudah dibooking', { n: item.reserved })}` : ''}
        {hampirHabis ? ` · ${t('hampir habis')}` : ''}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <ButtonLink
          href={item.branchId ? `/classes?branch=${encodeURIComponent(item.branchId)}#schedule` : '/classes#schedule'}
        >
          {t('Booking kelas')}
        </ButtonLink>
        {milikSendiri && perpanjangHref && (
          <ButtonLink variant="secondary" href={perpanjangHref}>
            {t('Perpanjang masa aktif')}
          </ButtonLink>
        )}
        {item.isShareable && (
          <Button variant="secondary" onClick={onAnggota}>
            {milikSendiri ? t('Kelola Anggota ({n})', { n: item.sharedMembers?.length ?? 0 }) : t('Lihat Anggota Bersama')}
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * Paket Saya: satu halaman untuk semua yang ingin diketahui member tentang paketnya. Pesanan yang
 * masih berjalan (dan tahap pemeriksaannya), paket aktif dengan sisa sesi, booking terdekat, lalu
 * riwayat. Sebelumnya informasi ini tersebar di Pesanan Saya, Paket & Sesi, dan Booking Saya.
 */
export function CustomerPackagesView({
  ledger = browserLedgerClient,
  orders = browserOrderClient,
  bookings = browserBookingClient,
  katalog = browserPublicPackageCatalogClient,
  now = Date.now(),
}: {
  ledger?: Pick<LedgerClient, 'list'>;
  orders?: OrderClient;
  bookings?: Pick<BookingClient, 'list'>;
  katalog?: Pick<PublicPackageCatalogClient, 'list'>;
  now?: number;
} = {}) {
  const { t, bahasa } = useBahasa();
  const session = useSessionContext();
  const cabangUtama = session?.session?.preferredBranch?.id ?? session?.session?.branches?.[0]?.id ?? '';
  const currentUserId = session?.session?.id;
  const studio = useStudioPreference();
  const [paket, setPaket] = useState<LedgerBalance[] | null>(null);
  const [pesanan, setPesanan] = useState<CustomerOrder[]>([]);
  const [booking, setBooking] = useState<CustomerBookingRecord[]>([]);
  const [gagal, setGagal] = useState('');
  const [anggota, setAnggota] = useState<LedgerBalance | null>(null);
  const [perpanjanganMap, setPerpanjanganMap] = useState<Record<string, PublicPackage>>({});

  // Muat paket perpanjangan untuk setiap cabang yang dimiliki member (termasuk cabang utama).
  const cabangPaketKey = useMemo(() => {
    const ids = new Set<string>();
    if (cabangUtama) ids.add(cabangUtama);
    for (const item of paket ?? []) {
      if (item.branchId) ids.add(item.branchId);
    }
    return [...ids].sort().join('|');
  }, [cabangUtama, paket]);

  useEffect(() => {
    if (!cabangPaketKey) return;
    let batal = false;
    const branchIds = cabangPaketKey.split('|').filter(Boolean);
    Promise.all(
      branchIds.map(async (bId) => {
        try {
          const r = await katalog.list(bId);
          const items = Array.isArray(r?.items) ? r.items : [];
          const ext = items.find((item) => (item as { perpanjanganMasaAktif?: boolean }).perpanjanganMasaAktif);
          return ext ? ([bId, ext] as const) : null;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (batal) return;
      const next: Record<string, PublicPackage> = {};
      for (const e of entries) if (e) next[e[0]] = e[1];
      setPerpanjanganMap(next);
    });
    return () => {
      batal = true;
    };
  }, [cabangPaketKey, katalog]);

  const paketPerpanjangan = perpanjanganMap[cabangUtama] ?? Object.values(perpanjanganMap)[0] ?? null;
  const perpanjanganUntuk = (branchId?: string | null) =>
    (branchId ? perpanjanganMap[branchId] : undefined) ?? paketPerpanjangan;

  const muat = useCallback(async () => {
    const semuaPaket = async () => {
      const items: LedgerBalance[] = [];
      let cursor: string | undefined;
      for (let halaman = 0; halaman < 10; halaman += 1) {
        const page = await ledger.list(undefined, cursor);
        items.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return { items };
    };
    const [p, o, b] = await Promise.allSettled([
      semuaPaket(),
      orders.list({ limit: 10 }),
      bookings.list({ timeline: 'UPCOMING', limit: 3 }),
    ]);
    if (p.status === 'fulfilled') {
      setPaket(p.value.items);
      setGagal('');
    } else setGagal('Paket Anda belum dapat dimuat. Coba muat ulang halaman.');
    if (o.status === 'fulfilled') setPesanan(o.value.items ?? []);
    if (b.status === 'fulfilled') setBooking(b.value.items ?? []);
  }, [bookings, ledger, orders]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const berjalan = useMemo(() => pesanan.filter((o) => SEDANG_DIPROSES.includes(o.status)), [pesanan]);
  const adaDiperiksa = berjalan.some((o) => o.status === 'PENDING');
  useEffect(() => {
    if (!adaDiperiksa) return;
    const timer = window.setInterval(() => void muat(), CEK_ULANG_MS);
    return () => window.clearInterval(timer);
  }, [adaDiperiksa, muat]);

  const aktif = (paket ?? []).filter((item) => item.status === 'ACTIVE' && !isExpiredPackage(item));
  // Paket berakhir yang masih bersisa sesi milik member sendiri: bisa diaktifkan lagi dengan perpanjangan berbayar.
  // Paket migrasi V1 tidak termasuk: sisa sesinya diverifikasi admin dulu (sesi di V1 bisa belum terpotong).
  const bisaAktifLagi = (paket ?? []).filter(
    (item) =>
      isExpiredPackage(item) &&
      !item.id.startsWith(AWALAN_PAKET_V1) &&
      item.status !== 'FROZEN' &&
      (item.ledgerBalance ?? item.available) > 0 &&
      (!item.customer?.id || item.customer.id === currentUserId),
  );
  const riwayat = (paket ?? []).filter(
    (item) => (isExpiredPackage(item) || item.status !== 'ACTIVE') && !(paketPerpanjangan && bisaAktifLagi.includes(item)),
  );
  const totalSesi = aktif.reduce((s, item) => s + item.available, 0);

  const waUntuk = (order: CustomerOrder) => {
    const daftar = studio?.whatsappStudios ?? [];
    // Hanya nomor cabang pesanan itu sendiri; tanpa nomor cabang, tombol WhatsApp tidak ditampilkan.
    const nomor = nomorWa(daftar.find((s) => s.id === order.branchId)?.href);
    if (!nomor) return null;
    // Pesan WhatsApp untuk staf studio: sengaja tetap bahasa Indonesia. i18n-abaikan
    const pesan = `Halo Daily Dose${order.branchName ? ` ${order.branchName}` : ''}, saya sudah transfer ${formatRupiah(order.payableAmountRp)} untuk paket ${order.packageName} (${tanggal(order.submittedAt)}). Mohon dibantu dicek. Terima kasih.`;
    return `https://wa.me/${nomor}?text=${encodeURIComponent(pesan)}`;
  };

  return (
    <main className="space-y-7 font-sans" aria-labelledby="paket-saya-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="paket-saya-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink sm:text-[30px]">
            {t('Paket Saya')}
          </h1>
          <p className="m-0 mt-1 text-[15px] text-dd-muted">
            {paket === null
              ? t('Memuat paket…')
              : aktif.length
                ? t('{sesi} sesi tersisa dari {paket} paket aktif.', { sesi: totalSesi, paket: aktif.length })
                : t('Belum ada paket aktif.')}
          </p>
        </div>
        <ButtonLink variant="secondary" size="sm" href="/packages">
          {t('Tambah paket')}
        </ButtonLink>
      </header>

      {gagal && <Feedback kind="error">{t(gagal)}</Feedback>}

      {berjalan.length > 0 && (
        <section aria-labelledby="pesanan-berjalan" className="space-y-3">
          <h2 id="pesanan-berjalan" className="m-0 text-lg font-semibold text-dd-ink">
            {t('Pesanan sedang diproses')}
          </h2>
          <ul className="m-0 grid list-none gap-3 p-0">
            {berjalan.map((order) => (
              <KartuPesanan key={order.id} order={order} waHref={waUntuk(order)} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="paket-aktif" className="space-y-3">
        <h2 id="paket-aktif" className="m-0 text-lg font-semibold text-dd-ink">
          {t('Paket aktif')}
        </h2>
        {paket === null && !gagal ? (
          <Skeleton label={t('Memuat paket')} />
        ) : aktif.length === 0 ? (
          <div className="rounded-dd-xl border border-dd-line bg-white p-5">
            <p className="m-0 text-base font-semibold text-dd-ink">{t('Belum ada paket aktif')}</p>
            <p className="m-0 mt-1 text-[15px] text-dd-muted">
              {berjalan.length
                ? t('Paket muncul di sini setelah pesanan di atas disetujui.')
                : t('Beli paket untuk mulai booking kelas.')}
            </p>
            {!berjalan.length && (
              <div className="mt-4">
                <ButtonLink href="/packages">{t('Lihat paket')}</ButtonLink>
              </div>
            )}
          </div>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
            {aktif.map((item) => (
              <KartuPaket
                key={item.id}
                item={item}
                milikSendiri={!item.customer?.id || item.customer.id === currentUserId}
                onAnggota={() => setAnggota(item)}
                perpanjangHref={item.available > 0 ? hrefPerpanjang(item, perpanjanganUntuk(item.branchId), now) : null}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="booking-terdekat" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="booking-terdekat" className="m-0 text-lg font-semibold text-dd-ink">
            {t('Booking terdekat')}
          </h2>
          <Link href="/bookings" className="text-sm font-semibold text-dd-forest">
            {t('Semua booking')}
          </Link>
        </div>
        {booking.length === 0 ? (
          <p className="m-0 text-[15px] text-dd-muted">{t('Belum ada kelas yang dibooking.')}</p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {booking.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/bookings/${encodeURIComponent(b.id)}`}
                  className="flex items-center gap-3 rounded-dd-lg border border-dd-line bg-white px-4 py-3 text-dd-ink no-underline hover:border-dd-forest"
                >
                  <CalendarDays className="size-5 shrink-0 text-dd-forest" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">
                      {b.classSlot?.classType?.name ?? t('Kelas')}
                    </span>
                    <span className="block text-sm text-dd-muted">
                      {b.classSlot
                        ? new Date(b.classSlot.startAt).toLocaleString(localeIntl(bahasa), {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: b.classSlot.timezone || 'Asia/Jakarta',
                          })
                        : ''}
                      {b.branch?.name ? ` · ${b.branch.name}` : ''}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {bisaAktifLagi.length > 0 && paketPerpanjangan && (
        <section aria-labelledby="aktif-lagi" className="space-y-3">
          <div>
            <h2 id="aktif-lagi" className="m-0 text-lg font-semibold text-dd-ink">
              {t('Paket berakhir, sesi masih ada')}
            </h2>
            <p className="m-0 mt-1 text-[15px] text-dd-muted">
              {t('Aktifkan lagi dengan perpanjangan {harga} untuk {hari} hari, dihitung sejak pembayaran disetujui. Maksimal 3 kali perpanjangan per paket.', {
                harga: formatRupiahSingkat(paketPerpanjangan.priceRp),
                hari: paketPerpanjangan.validityDays || paketPerpanjangan.durationDays || 30,
              })}
            </p>
          </div>
          <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
            {bisaAktifLagi.map((item) => {
              const href = hrefPerpanjang(item, perpanjanganUntuk(item.branchId), now);
              return (
                <li key={item.id} className="rounded-dd-xl border border-dd-line bg-white p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="m-0 text-base font-semibold text-dd-ink">{item.packageName ?? t('Paket kelas')}</p>
                      <p className="m-0 mt-0.5 text-sm font-medium text-dd-danger">
                        {t('Berakhir {tanggal}', { tanggal: tanggal(item.expiryAt, localeIntl(bahasa)) })}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="m-0 text-[32px] font-semibold leading-none tabular-nums text-dd-ink">
                        {item.ledgerBalance ?? item.available}
                      </p>
                      <p className="m-0 mt-1 text-xs text-dd-muted">{t('sesi tertahan')}</p>
                    </div>
                  </div>
                  {href && (
                    <div className="mt-4">
                      <ButtonLink href={href}>{t('Aktifkan lagi')}</ButtonLink>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(riwayat.length > 0 || pesanan.length > berjalan.length) && (
        <details className="rounded-dd-xl border border-dd-line bg-white p-5">
          <summary className="cursor-pointer text-[15px] font-semibold text-dd-ink">
            {t('Riwayat paket dan pesanan')}
          </summary>
          {riwayat.length > 0 && (
            <ul className="m-0 mt-4 grid list-none gap-2 p-0">
              {riwayat.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-dd-line/70 pb-2 text-sm">
                  <span className="text-dd-ink">{item.packageName ?? t('Paket kelas')}</span>
                  <span className={item.available > 0 && isExpiredPackage(item) ? 'font-semibold text-dd-danger' : 'text-dd-muted'}>
                    {item.available > 0 && isExpiredPackage(item)
                      ? t('{n} sesi hangus', { n: item.available })
                      : item.available > 0
                        ? t(labelStatusPaket(item.status))
                        : t('Habis')}{' '}
                    · {t('berakhir {tanggal}', { tanggal: tanggal(item.expiryAt, localeIntl(bahasa)) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            {riwayat.length > 0 && (
              <ButtonLink variant="secondary" size="sm" href="/packages">
                {t('Beli paket baru')}
              </ButtonLink>
            )}
            <Link href="/orders" className="font-semibold text-dd-forest">
              {t('Lihat semua pesanan')}
            </Link>
          </div>
        </details>
      )}

      {anggota && (
        <SharedPackageMembersDialog
          open={Boolean(anggota)}
          onClose={() => setAnggota(null)}
          customerPackageId={anggota.id}
          packageName={anggota.packageName}
          canManage={
            (anggota.customer?.id === currentUserId || !anggota.customer?.id) &&
            !isExpiredPackage(anggota) &&
            anggota.status === 'ACTIVE'
          }
          onChanged={() => void muat()}
        />
      )}
    </main>
  );
}
