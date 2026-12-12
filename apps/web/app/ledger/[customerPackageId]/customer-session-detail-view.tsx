'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTrackedRouter } from '../../components/app-loading';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import {
  browserLedgerClient,
  ledgerFailure,
  manageCustomerPackage,
  packageActionFailure,
  getPackageSyncPreview,
  syncCustomerPackage,
  type PackageSyncPreview,
  type CustomerPackageAction,
  type LedgerHistory,
} from '@/api-clients/ledger-client';
import { Button, ButtonLink } from '../../components/actions';
import { Badge, Pagination, Panel, StatCard } from '../../components/admin/admin-ui';
import { EmptyState, Feedback, Skeleton } from '../../ui';
import { AdminPageHeader } from '../../components/admin/admin-page-header';
import { ReasonDialog } from '../../components/admin/reason-dialog';
import { DateInput, TextInput } from '../../components/forms';
import { useSessionContext } from '../../session-context';
import { SharedPackageMembersDialog } from '../../components/shared-package-members-dialog';
import { AssistedSaleDrawer } from '../../purchases/assisted-sale-drawer';
import { useBahasa, localeIntl, bahasaAktif } from '../../lib/bahasa';

const ledgerLabels: Record<string, string> = {
  PURCHASE: 'Aktivasi paket',
  MIGRATION_OPENING: 'Saldo awal migrasi',
  ATTEND: 'Pemakaian sesi',
  REVERSAL: 'Pengembalian sesi',
  ADJUST_MANUAL: 'Penyesuaian manual',
};

const formatDate = (value: Date, withTime = false) =>
  new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' as const } : {}),
    timeZone: 'Asia/Jakarta',
  }).format(value);

/** Tanggal WIB (`YYYY-MM-DD`) dari waktu ms; masa berlaku paket berakhir 23.59 WIB. */
const tanggalWibIso = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

export function CustomerSessionDetailView({ id }: { id: string }) {
  const { t } = useBahasa();
  const searchParams = useSearchParams();
  const router = useTrackedRouter();
  const requestedReturnTo = searchParams.get('returnTo');
  const returnTo =
    requestedReturnTo?.startsWith('/ledger') && !requestedReturnTo.startsWith('//')
      ? requestedReturnTo
      : '/ledger';
  const [cursor, setCursor] = useState(searchParams.get('cursor') ?? '');
  const [history, setHistory] = useState<LedgerHistory>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const sessionContext = useSessionContext();
  const canManagePackage = Boolean(sessionContext?.hasCapability('customer-package:manage'));
  // Refund paket: Admin, Manager, Owner, Super Owner (cabang diperiksa di API).
  const bolehRefund = Boolean(
    sessionContext?.session?.roles?.some((r) => ['ADMIN', 'MANAGER', 'OWNER', 'SUPER_OWNER'].includes(r)),
  );
  const isSuperOwner = Boolean(sessionContext?.session?.roles?.includes('SUPER_OWNER'));
  // Perpanjangan berbayar untuk paket kedaluwarsa (25 November 2026): dicatat sebagai penjualan, wajib bukti bayar.
  const bolehJual = Boolean(sessionContext?.hasCapability('purchase:record'));
  const [jualPerpanjangan, setJualPerpanjangan] = useState(false);
  // Dari tombol "Perpanjang berbayar" di halaman renewal: form penjualan langsung terbuka.
  const mintaPerpanjang = searchParams?.get('perpanjang') === '1';
  useEffect(() => {
    if (mintaPerpanjang && bolehJual) setJualPerpanjangan(true);
  }, [mintaPerpanjang, bolehJual]);
  const cabangJual = (sessionContext?.session?.branches ?? []).map((b) => ({ id: b.id, name: b.name }));
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [syncPreview, setSyncPreview] = useState<PackageSyncPreview | null>(null);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncActing, setSyncActing] = useState(false);
  const [syncError, setSyncError] = useState('');

  const openSyncDialog = async () => {
    setSyncDialogOpen(true);
    setSyncLoading(true);
    setSyncError('');
    try {
      const preview = await getPackageSyncPreview(id);
      setSyncPreview(preview);
    } catch (cause) {
      setSyncError(packageActionFailure(cause));
    } finally {
      setSyncLoading(false);
    }
  };

  const handleConfirmSync = async (reason: string) => {
    if (reason.trim().length < 5) {
      setSyncError(t('Alasan sinkronisasi wajib diisi minimal 5 karakter.'));
      return;
    }
    setSyncActing(true);
    setSyncError('');
    try {
      const res = await syncCustomerPackage(id, { reason: reason.trim() });
      setSyncDialogOpen(false);
      setNotice(
        t('Sinkronisasi berhasil diterapkan. Selisih (drift): {drift} sesi. Saldo paket diperbarui.', { drift: `${res.drift > 0 ? '+' : ''}${res.drift}` }),
      );
      await load();
    } catch (cause) {
      setSyncError(packageActionFailure(cause));
    } finally {
      setSyncActing(false);
    }
  };
  const [action, setAction] = useState<CustomerPackageAction | null>(null);
  const [days, setDays] = useState('30');
  const [targetDate, setTargetDate] = useState('');
  const [extendMode, setExtendMode] = useState<'date' | 'days'>('date');
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [manageMembersOpen, setManageMembersOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setHistory(await browserLedgerClient.detail(id, cursor || undefined));
    } catch (cause) {
      setError(await ledgerFailure(cause));
    } finally {
      setLoading(false);
    }
  }, [cursor, id]);

  useEffect(() => void load(), [load]);

  const runAction = async (reason: string) => {
    if (!action || !history) return;
    setActing(true);
    setActionError('');
    try {
      const payload: { reason: string; days?: number; newValidUntil?: string; expectedValidUntil?: string } = {
        reason,
        expectedValidUntil: history.balance.expiryAt.toISOString(),
      };
      if (action === 'extend') {
        if (extendMode === 'date' && targetDate) {
          // Tanggal saja: server menyimpannya sebagai akhir hari WIB (sebelumnya 23.59 UTC = 06.59 WIB besoknya).
          payload.newValidUntil = targetDate;
        } else {
          payload.days = Number(days);
        }
      }
      await manageCustomerPackage(id, action, payload);
      setAction(null);
      setNotice(
        action === 'extend'
          ? t('Masa berlaku paket diperpanjang.')
          : action === 'freeze'
            ? t('Paket dibekukan.')
            : t('Paket dibuka kembali.'),
      );
      await load();
    } catch (cause) {
      setActionError(packageActionFailure(cause));
    } finally {
      setActing(false);
    }
  };

  const changePage = (nextCursor: string) => {
    setLoadingMore(true);
    setCursor(nextCursor);
    const query = new URLSearchParams(searchParams.toString());
    if (nextCursor) query.set('cursor', nextCursor);
    else query.delete('cursor');
    router.replace(`/ledger/${id}?${query.toString()}`, { scroll: false });
  };
  useEffect(() => {
    if (!loading) setLoadingMore(false);
  }, [loading]);

  if (loading && !history) return <Skeleton label={t('Memuat detail sesi pelanggan')} />;
  if (!history)
    return (
      <div className="space-y-4">
        <EmptyState
          title={t('Detail sesi belum tersedia')}
          description={error || t('Paket pelanggan tidak ditemukan atau berada di luar cakupan Anda.')}
        />
        <div className="text-center">
          <Button onClick={() => void load()}>{t('Coba lagi')}</Button>
        </div>
      </div>
    );

  const { balance } = history;
  return (
    <section className="space-y-6" aria-labelledby="customer-session-detail-title">
      <ButtonLink
        variant="ghost"
        href={returnTo}
        leadingIcon={<ArrowLeft className="size-4" aria-hidden="true" />}
      >
        {t('Kembali ke Sesi Pelanggan')}
      </ButtonLink>
      <AdminPageHeader
        title={balance.packageName ?? t('Paket pelanggan')}
        titleId="customer-session-detail-title"
        description={`${balance.customer?.displayName ?? t('Pelanggan')} · ${balance.branchName ?? t('Cabang')} · ${balance.classTypeName ?? t('Tipe kelas')}`}
        actions={
          <Button
            variant="secondary"
            leadingIcon={<RefreshCw className="size-4" aria-hidden="true" />}
            onClick={() => void load()}
          >
            {t('Perbarui')}
          </Button>
        }
      />
      {error && <Feedback kind="error">{error}</Feedback>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Saldo sesi')}>
        <StatCard
          label={t('Sesi awal')}
          value={String(balance.usage?.initialSessions ?? balance.sessionCountSnapshot ?? 0)}
        />
        <StatCard label={t('Sesi terpakai')} value={String(balance.usage?.usedSessions ?? 0)} />
        <StatCard label={t('Sesi tertahan')} value={String(balance.reserved)} tone="warning" />
        <StatCard label={t('Sesi tersedia')} value={String(balance.available)} tone="success" />
      </section>
      <Panel className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-dd-ink">{t('Status paket')}</h2>
            <p className="mt-1 text-sm text-dd-muted">
              {t('Aktif {activationDate} · berakhir {expiryAt}', { activationDate: formatDate(balance.activationDate), expiryAt: formatDate(balance.expiryAt) })}
            </p>
            {(balance.maksTeman ?? 0) > 0 && (
              <p className="mt-1 text-xs font-medium text-dd-forest">
                {t('Bisa bawa hingga {n} teman per kelas', { n: balance.maksTeman ?? 0 })}
              </p>
            )}
          </div>
          <Badge
            tone={
              balance.status === 'ACTIVE'
                ? 'success'
                : balance.status === 'FROZEN'
                  ? 'warning'
                  : 'neutral'
            }
          >
            {balance.status === 'ACTIVE'
              ? t('Aktif')
              : balance.status === 'EXPIRED'
                ? t('Berakhir')
                : balance.status === 'FROZEN'
                  ? t('Dibekukan')
                  : t('Tidak aktif')}
          </Badge>
        </div>
        {notice && (
          <div className="mt-4">
            <Feedback kind="status">{notice}</Feedback>
          </div>
        )}
        {canManagePackage && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label={t('Kelola paket')}>
            {isSuperOwner && (
              <Button
                variant="secondary"
                data-testid="btn-open-sync-dialog"
                onClick={() => void openSyncDialog()}
              >
                {t('Sinkronisasi Riwayat Sesi')}
              </Button>
            )}
            {bolehJual &&
              balance.customer?.id &&
              balance.ledgerBalance > 0 &&
              (balance.status === 'EXPIRED' || new Date(balance.expiryAt).getTime() <= Date.now()) && (
                <Button data-testid="btn-perpanjang-berbayar" onClick={() => setJualPerpanjangan(true)}>
                  {t('Perpanjang berbayar (upload bukti)')}
                </Button>
              )}
            {balance.status !== 'FROZEN' && balance.ledgerBalance > 0 && (
              <Button
                variant="secondary"
                data-testid="btn-open-extend-dialog"
                onClick={() => {
                  const base = Math.max(new Date(balance.expiryAt).getTime(), Date.now());
                  const defaultNext = tanggalWibIso(base + 30 * 86400000);
                  setTargetDate(defaultNext);
                  setDays('30');
                  setExtendMode('date');
                  setAction('extend');
                }}
              >
                {t('Perpanjang masa berlaku')}
              </Button>
            )}
            {balance.status === 'ACTIVE' && (
              <Button variant="secondary" onClick={() => setAction('freeze')}>
                {t('Bekukan paket')}
              </Button>
            )}
            {balance.status === 'FROZEN' && (
              <Button variant="secondary" onClick={() => setAction('unfreeze')}>
                {t('Buka kembali paket')}
              </Button>
            )}
            {balance.isShareable && (
              <Button variant="secondary" onClick={() => setManageMembersOpen(true)}>
                {t('Kelola Anggota Bersama ({jumlah})', { jumlah: balance.sharedMembers?.length ?? 0 })}
              </Button>
            )}
          </div>
        )}
        {balance.customer?.id && (
          <ButtonLink className="mt-4" variant="secondary" href={`/customers/${encodeURIComponent(balance.customer.id)}`}>
            {t('Buka detail pelanggan')}
          </ButtonLink>
        )}
        {bolehRefund && balance.ledgerBalance > 0 && balance.status !== 'EXPIRED' && (
          <ButtonLink
            className="mt-4 ml-2"
            variant="secondary"
            href={`/workspace/refunds/baru?paket=${encodeURIComponent(balance.id)}`}
          >
            {t('Refund paket')}
          </ButtonLink>
        )}
      </Panel>
      {balance.isShareable && (
        <Panel className="p-5 sm:p-6" data-testid="shared-utilization-panel">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-dd-ink">{t('Transparansi Riwayat Pemakaian Paket Bersama')}</h2>
                <Badge tone="success">{t('Paket Bersama')}</Badge>
              </div>
              <p className="mt-1 text-sm text-dd-muted">
                {t('Rincian transparansi utilisasi sesi antara pemilik utama dan seluruh anggota bersama terdaftar.')}
              </p>
            </div>
            {canManagePackage && (
              <Button variant="secondary" size="sm" onClick={() => setManageMembersOpen(true)}>
                {t('Kelola Anggota ({jumlah}/4)', { jumlah: balance.sharedMembers?.length ?? 0 })}
              </Button>
            )}
          </div>

          {history.sharedUtilization && history.sharedUtilization.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="table-shared-utilization">
                <thead className="border-b border-dd-line text-xs font-semibold uppercase text-dd-muted">
                  <tr>
                    <th className="pb-2.5">{t('Anggota')}</th>
                    <th className="pb-2.5">{t('Peran / Hubungan')}</th>
                    <th className="pb-2.5 text-center">{t('Sesi Terpakai')}</th>
                    <th className="pb-2.5 text-center">{t('Booking Aktif')}</th>
                    <th className="pb-2.5 text-center">{t('Total Pemakaian')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dd-line/60">
                  {history.sharedUtilization.map((u) => (
                    <tr key={u.userId} className="hover:bg-dd-surface-muted/30">
                      <td className="py-2.5">
                        <strong className="block text-dd-ink font-semibold">{u.displayName}</strong>
                        {u.phoneMasked && <span className="text-xs text-dd-muted">{u.phoneMasked}</span>}
                      </td>
                      <td className="py-2.5">
                        <Badge tone={u.role === 'OWNER' ? 'success' : 'neutral'}>
                          {u.relationship}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-center font-semibold text-dd-forest">
                        {t('{attendedSessions} sesi', { attendedSessions: u.attendedSessions })}
                      </td>
                      <td className="py-2.5 text-center font-semibold text-dd-ink">
                        {t('{activeBookings} booking', { activeBookings: u.activeBookings })}
                      </td>
                      <td className="py-2.5 text-center font-semibold text-dd-ink">
                        {t('{totalBookings} kali', { totalBookings: u.totalBookings })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-dd-sm border border-dd-line bg-dd-surface-muted/20 p-3">
                <span className="text-xs font-bold text-dd-muted uppercase">{t('Pemilik Utama')}</span>
                <p className="text-sm font-semibold text-dd-ink">{balance.customer?.displayName}</p>
                <p className="text-xs text-dd-muted">{balance.customer?.phoneMasked}</p>
              </div>
              {(balance.sharedMembers ?? []).map((m) => (
                <div key={m.id} className="rounded-dd-sm border border-dd-line bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-dd-forest uppercase">{t('Anggota Terdaftar')}</span>
                    <Badge tone="neutral">{m.relationship || t('FAMILY')}</Badge>
                  </div>
                  <p className="text-sm font-semibold text-dd-ink mt-0.5">{m.displayName}</p>
                  <p className="text-xs text-dd-muted">{m.phoneMasked}</p>
                  {m.attendedSessions !== undefined && (
                    <p className="mt-1 text-xs text-dd-forest">
                      {t('{attendedSessions} sesi terpakai · {activeBookings} booking aktif', { attendedSessions: m.attendedSessions, activeBookings: m.activeBookings ?? 0 })}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
      <Panel className="overflow-hidden">
        <div className="border-b border-dd-line px-5 py-4">
          <h2 className="font-semibold text-dd-ink">{t('Reservation aktif')}</h2>
          <p className="mt-1 text-sm text-dd-muted">
            {t('Sesi yang sedang ditahan oleh booking mendatang.')}
          </p>
        </div>
        {history.reservations.items.length === 0 ? (
          <p className="px-5 py-4 text-sm text-dd-muted">{t('Tidak ada sesi yang sedang ditahan.')}</p>
        ) : (
          <ul className="divide-y divide-dd-line">
            {history.reservations.items.map((reservation) => (
              <li
                key={reservation.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div>
                  <strong className="text-sm text-dd-ink">
                    {reservation.className ?? t('Booking kelas')}
                  </strong>
                  <p className="mt-1 text-xs text-dd-muted">
                    {reservation.branchName ?? t('Cabang')} ·{' '}
                    {reservation.startsAt
                      ? formatDate(reservation.startsAt, true)
                      : t('Jadwal tidak tersedia')}
                  </p>
                  {reservation.bookingStatus === 'ATTENDED' && (
                    <p className="mt-1 text-xs text-dd-muted">
                      {t('Sudah hadir. Sesi dipotong saat kelas diselesaikan.')}
                    </p>
                  )}
                  {reservation.bookedByUser && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-dd-forest">
                        {t('Dipesan oleh: {displayName}', { displayName: reservation.bookedByUser.displayName })}
                      </span>
                      <Badge tone={reservation.bookedByUser.isOwner ? 'success' : 'neutral'}>
                        {reservation.bookedByUser.isOwner ? t('Pemilik') : t('Anggota Bersama')}
                      </Badge>
                    </div>
                  )}
                </div>
                {reservation.bookingId ? (
                  <ButtonLink variant="ghost" href={`/bookings/${reservation.bookingId}`}>
                    {t('Lihat booking')}
                  </ButtonLink>
                ) : (
                  <Badge tone="warning">{t('{quantity} sesi tertahan', { quantity: reservation.quantity })}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel className="overflow-hidden" data-testid="panel-booking-history">
        <div className="border-b border-dd-line px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-dd-ink">{t('Riwayat booking & jadwal kelas')}</h2>
              <p className="mt-1 text-sm text-dd-muted">
                {t('Semua pemesanan kelas yang pernah menggunakan paket ini (hadir, aktif, dan batal).')}
              </p>
            </div>
            {history.bookingHistory && history.bookingHistory.length > 0 && (
              <Badge tone="neutral">
                {t('{length} pemesanan', { length: history.bookingHistory.length })}
              </Badge>
            )}
          </div>
        </div>
        {!history.bookingHistory || history.bookingHistory.length === 0 ? (
          <p className="px-5 py-4 text-sm text-dd-muted">
            {t('Belum ada riwayat pemesanan kelas untuk paket ini.')}
          </p>
        ) : (
          <ul className="divide-y divide-dd-line">
            {history.bookingHistory.map((booking) => (
              <li
                key={booking.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-dd-surface-muted/20 transition"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="text-sm text-dd-ink font-semibold">
                      {booking.className}
                    </strong>
                    <Badge
                      tone={
                        booking.bookingStatus === "ATTENDED"
                          ? "success"
                          : booking.bookingStatus === "BOOKED"
                            ? "info"
                            : booking.bookingStatus === "NO_SHOW"
                              ? "danger"
                              : "neutral"
                      }
                    >
                      {booking.bookingStatus === "ATTENDED"
                        ? t('Hadir')
                        : booking.bookingStatus === "BOOKED"
                          ? t('Booking Aktif')
                          : booking.bookingStatus === "NO_SHOW"
                            ? t('Tidak Hadir')
                            : t('Dibatalkan')}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-dd-muted">
                    {booking.branchName ?? t('Semua Cabang')}
                    {booking.startsAt
                      ? t(' · Jadwal: {startsAt}', { startsAt: formatDate(booking.startsAt, true) })
                      : ""}
                    {booking.instructorName ? t(' · Instruktur: {instructorName}', { instructorName: booking.instructorName }) : ""}
                    {t(' · Dipesan pada {bookedAt}', { bookedAt: formatDate(booking.bookedAt, true) })}
                  </p>
                  {booking.bookedByUser && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="text-xs text-dd-muted">
                        {t('Pemesan:')}{' '}<strong className="text-dd-ink">{booking.bookedByUser.displayName}</strong>
                      </span>
                      <Badge tone={booking.bookedByUser.isOwner ? "success" : "neutral"}>
                        {booking.bookedByUser.isOwner ? t('Pemilik') : t('Anggota Bersama')}
                      </Badge>
                    </div>
                  )}
                </div>
                <ButtonLink variant="ghost" size="sm" href={`/bookings/${booking.id}`}>
                  {t('Detail Booking')}
                </ButtonLink>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="border-b border-dd-line px-5 py-4">
          <h2 className="font-semibold text-dd-ink">{t('Histori penggunaan sesi')}</h2>
          <p className="mt-1 text-sm text-dd-muted">
            {t('Urutan terbaru berdasarkan catatan sesi resmi.')}
          </p>
        </div>
        {history.entries.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={t('Belum ada histori')}
              description={t('Perubahan sesi akan tampil di sini.')}
            />
          </div>
        ) : (
          <ol className="divide-y divide-dd-line">
            {history.entries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div>
                  <strong className="text-sm text-dd-ink">
                    {t(ledgerLabels[entry.type] ?? 'Perubahan sesi')}
                  </strong>
                  <p className="mt-1 text-xs text-dd-muted">
                    {entry.referenceLabel ?? t('Perubahan sesi')} ·{' '}
                    {formatDate(entry.occurredAt, true)}
                    {entry.balanceAfter !== null && entry.balanceAfter !== undefined
                      ? t(' · saldo setelah transaksi {balanceAfter}', { balanceAfter: entry.balanceAfter })
                      : ''}
                  </p>
                  {entry.usedByUser && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-dd-forest">
                        {t('Digunakan oleh: {displayName}', { displayName: entry.usedByUser.displayName })}
                      </span>
                      <Badge tone={entry.usedByUser.isOwner ? 'success' : 'neutral'}>
                        {entry.usedByUser.isOwner ? t('Pemilik') : t('Anggota Bersama')}
                      </Badge>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <strong className={entry.quantity >= 0 ? 'text-dd-success' : 'text-dd-danger'}>
                    {t('{jumlah} sesi', { jumlah: entry.quantity > 0 ? `+${entry.quantity}` : entry.quantity })}
                  </strong>
                  {entry.bookingId && (
                    <ButtonLink variant="ghost" href={`/bookings/${entry.bookingId}`}>
                      {t('Booking')}
                    </ButtonLink>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        <div className="border-t border-dd-line p-4">
          <Pagination
            hasPrevious={cursor !== ''}
            hasNext={Boolean(history.nextCursor)}
            totalLabel={loadingMore ? t('Memuat halaman…') : t('Histori penggunaan sesi')}
            onPrevious={() => changePage(history.previousCursor ?? '')}
            onNext={() => history.nextCursor && changePage(history.nextCursor)}
          />
        </div>
      </Panel>
      {jualPerpanjangan && balance.customer?.id && cabangJual.length > 0 && (
        <AssistedSaleDrawer
          open
          branch={sessionContext?.activeBranch ?? (cabangJual.length === 1 ? cabangJual[0] : null)}
          branches={cabangJual}
          customer={{ id: balance.customer.id, name: balance.customer.displayName ?? t('Member') }}
          perpanjangTargetId={balance.id}
          onClose={() => setJualPerpanjangan(false)}
          onRecorded={() => {
            setJualPerpanjangan(false);
            setNotice(t('Perpanjangan dicatat dan menunggu persetujuan di antrean Pembayaran. Paket aktif lagi setelah disetujui.'));
          }}
        />
      )}
      <ReasonDialog
        open={action !== null}
        title={
          action === 'extend'
            ? t('Perpanjang masa berlaku paket')
            : action === 'freeze'
              ? t('Bekukan paket pelanggan?')
              : t('Buka kembali paket pelanggan?')
        }
        description={
          action === 'extend'
            ? t('Masa berlaku bertambah dari tanggal berakhir saat ini (atau dari hari ini bila sudah lewat). Saldo sesi tidak berubah.')
            : action === 'freeze'
              ? t('Selama dibekukan pelanggan tidak dapat memesan kelas. Paket tidak dapat dibekukan bila masih ada booking mendatang.')
              : t('Masa berlaku otomatis bertambah sepanjang paket dibekukan.')
        }
        label={t('Alasan')}
        confirmLabel={
          action === 'extend' ? t('Perpanjang') : action === 'freeze' ? t('Bekukan') : t('Buka kembali')
        }
        maxLength={500}
        busy={acting}
        error={actionError}
        onCancel={() => {
          setAction(null);
          setActionError('');
        }}
        onConfirm={(reason) => void runAction(reason)}
      >
        {action === 'extend' && (
          <div className="space-y-4">
            <div>
              <span className="block text-xs font-semibold text-dd-ink mb-1">
                {t('Tanggal Berakhir Saat Ini:')}
              </span>
              <div className="text-xs font-mono text-dd-muted bg-dd-surface-muted p-2 rounded border border-dd-line">
                {formatDate(history.balance.expiryAt)} ({history.balance.status === 'EXPIRED' ? t('Sudah Kedaluwarsa') : t('Masih Aktif')})
              </div>
            </div>

            <DateInput
              label={t('Pilih tanggal berakhir baru (bebas tanggal berapapun)')}
              data-testid="input-extend-date"
              value={targetDate}
              onChange={(event) => {
                setTargetDate(event.target.value);
                setExtendMode('date');
              }}
            />

            <div>
              <span className="block text-xs font-semibold text-dd-muted mb-1.5">
                {t('Tombol Cepat Tambahan Hari:')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[14, 30, 60, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const base = Math.max(new Date(history.balance.expiryAt).getTime(), Date.now());
                      const next = tanggalWibIso(base + d * 86400000);
                      setTargetDate(next);
                      setDays(String(d));
                      setExtendMode('date');
                    }}
                    className="rounded-dd-sm border border-dd-line bg-white px-2.5 py-1 text-xs font-semibold text-dd-ink hover:border-dd-forest hover:bg-dd-forest/5 transition"
                  >
                    {t('+{d} hari', { d })}
                  </button>
                ))}
              </div>
            </div>

            {targetDate && (() => {
              const currentExpiry = new Date(history.balance.expiryAt).getTime();
              const selectedTime = new Date(targetDate).getTime();
              const diffDays = Math.round((selectedTime - currentExpiry) / 86400000);
              return (
                <div className="rounded-dd-sm bg-emerald-50 border border-emerald-200 p-2 text-xs text-emerald-800">
                  {t('Paket akan diset hingga:')}{' '}<strong>{targetDate}</strong> (
                  {diffDays > 0 ? t('+{diffDays} hari', { diffDays }) : diffDays < 0 ? t('{diffDays} hari', { diffDays }) : t('sama dengan tanggal saat ini')}{' '}{t('dari masa berlaku saat ini)')}
                </div>
              );
            })()}
          </div>
        )}
      </ReasonDialog>

      {manageMembersOpen && (
        <SharedPackageMembersDialog
          open={manageMembersOpen}
          onClose={() => setManageMembersOpen(false)}
          customerPackageId={id}
          packageName={balance.packageName}
          canManage={canManagePackage}
          onChanged={() => void load()}
        />
      )}

      <ReasonDialog
        open={syncDialogOpen}
        title={t('Sinkronisasi Riwayat Sesi Paket (Super Admin)')}
        description={t('Fitur rekonsiliasi satu paket per pelanggan untuk memastikan saldo sisa dan status paket akurat dengan menghitung ulang dari seluruh riwayat kehadiran, booking, pembatalan, dan penyesuaian resmi.')}
        label={t('Alasan Sinkronisasi (Wajib, min 5 karakter)')}
        confirmLabel={t('Terapkan Sinkronisasi')}
        maxLength={500}
        busy={syncActing}
        error={syncError}
        onCancel={() => {
          setSyncDialogOpen(false);
          setSyncError('');
        }}
        confirmDisabled={syncPreview?.syncSafe === false}
        onConfirm={(reason) => void handleConfirmSync(reason)}
      >
        {syncLoading ? (
          <div className="py-4 text-center text-sm text-dd-muted">
            {t('Memuat perbandingan riwayat sesi…')}
          </div>
        ) : syncPreview ? (
          <div className="space-y-4 mb-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-dd-surface-muted/50 p-3 rounded-dd-sm border border-dd-line">
              <div>
                <span className="text-dd-muted block">{t('Hadir (ATTENDED)')}</span>
                <strong className="text-dd-ink text-sm">{syncPreview.breakdown.attendedCount}</strong>
              </div>
              <div>
                <span className="text-dd-muted block">{t('Tidak Hadir (NO_SHOW)')}</span>
                <strong className="text-dd-ink text-sm">{syncPreview.breakdown.noShowCount}</strong>
              </div>
              <div>
                <span className="text-dd-muted block">{t('Booking Aktif (BOOKED)')}</span>
                <strong className="text-dd-ink text-sm">{syncPreview.breakdown.bookedCount}</strong>
              </div>
              <div>
                <span className="text-dd-muted block">{t('Batal (CANCELLED)')}</span>
                <strong className="text-dd-ink text-sm">{syncPreview.breakdown.cancelledCount}</strong>
              </div>
            </div>

            <div className="border border-dd-line rounded-dd-sm overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-dd-surface-muted text-dd-muted border-b border-dd-line text-[11px] font-semibold uppercase">
                  <tr>
                    <th className="py-2 px-3">{t('Metrik')}</th>
                    <th className="py-2 px-3 text-center">{t('Tercatat Saat Ini')}</th>
                    <th className="py-2 px-3 text-center">{t('Hasil Hitung Riwayat')}</th>
                    <th className="py-2 px-3 text-center">{t('Perubahan / Drift')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dd-line/60">
                  <tr>
                    <td className="py-2 px-3 font-medium">{t('Sisa Sesi (Ledger)')}</td>
                    <td className="py-2 px-3 text-center">{syncPreview.current.remainingSessions}</td>
                    <td className="py-2 px-3 text-center font-bold text-dd-forest">{syncPreview.calculated.remainingSessions}</td>
                    <td className="py-2 px-3 text-center font-semibold">
                      {syncPreview.drift === 0 ? (
                        <span className="text-dd-muted">{t('0 (Sesuai)')}</span>
                      ) : syncPreview.drift > 0 ? (
                        <span className="text-dd-success">{t('+{drift} sesi', { drift: syncPreview.drift })}</span>
                      ) : (
                        <span className="text-dd-danger">{t('{drift} sesi', { drift: syncPreview.drift })}</span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium">{t('Sesi Terpakai')}</td>
                    <td className="py-2 px-3 text-center">{syncPreview.current.usedSessions}</td>
                    <td className="py-2 px-3 text-center font-bold">{syncPreview.calculated.usedSessions}</td>
                    <td className="py-2 px-3 text-center text-dd-muted">
                      {syncPreview.calculated.usedSessions - syncPreview.current.usedSessions !== 0
                        ? `${syncPreview.calculated.usedSessions - syncPreview.current.usedSessions > 0 ? "+" : ""}${syncPreview.calculated.usedSessions - syncPreview.current.usedSessions}`
                        : "0"}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium">{t('Sesi Tersedia')}</td>
                    <td className="py-2 px-3 text-center">{syncPreview.current.availableSessions}</td>
                    <td className="py-2 px-3 text-center font-bold">{syncPreview.calculated.availableSessions}</td>
                    <td className="py-2 px-3 text-center text-dd-muted">
                      {syncPreview.calculated.availableSessions - syncPreview.current.availableSessions !== 0
                        ? `${syncPreview.calculated.availableSessions - syncPreview.current.availableSessions > 0 ? "+" : ""}${syncPreview.calculated.availableSessions - syncPreview.current.availableSessions}`
                        : "0"}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium">{t('Status Paket')}</td>
                    <td className="py-2 px-3 text-center">{syncPreview.current.status}</td>
                    <td className="py-2 px-3 text-center font-bold">{syncPreview.calculated.status}</td>
                    <td className="py-2 px-3 text-center text-dd-muted">
                      {syncPreview.current.status === syncPreview.calculated.status ? t('Sama') : t('Berubah')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {syncPreview.syncSafe === false && (
              <div role="alert" className="rounded-dd-sm bg-red-50 border border-red-200 p-2.5 text-red-900">
                <strong>{t('Sinkronisasi tidak aman untuk paket ini.')}</strong>{' '}
                {syncPreview.syncUnsafeReason ??
                  t('Riwayatnya tidak lengkap di sistem, jadi saldo tidak boleh dihitung ulang dari booking.')}
              </div>
            )}
            {syncPreview.hasDrift ? (
              <div className="rounded-dd-sm bg-amber-50 border border-amber-200 p-2.5 text-amber-900">
                <strong>{t('Perhatian:')}</strong>{' '}{t('Ditemukan selisih (drift) antara histori transaksi dan saldo paket. Konfirmasi sinkronisasi akan menyesuaikan saldo paket ke nilai terhitung dan mencatat mutasi ledger penyesuaian manual.')}
              </div>
            ) : (
              <div className="rounded-dd-sm bg-emerald-50 border border-emerald-200 p-2.5 text-emerald-900">
                <strong>{t('Informasi:')}</strong>{' '}{t('Saldo tercatat saat ini sudah persis sama dengan riwayat transaksi.')}
              </div>
            )}
          </div>
        ) : null}
      </ReasonDialog>
    </section>
  );
}
