'use client';

import Link from 'next/link';
import { ArrowLeft, History, Pencil, Plus, Power, PowerOff, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../components/actions';
import { Badge, DataTable, Pagination, Panel } from '../components/admin/admin-ui';
import { AlertBanner, Drawer, useAppFeedback } from '../components/app-feedback';
import { useTrackedRouter } from '../components/app-loading';
import { LifecycleDialog, type LifecycleAction } from '../components/admin/lifecycle-dialog';
import { DateInput, SelectInput, TextInput } from '../components/forms';
import { Skeleton } from '../ui';
import { useSessionContext } from '../session-context';
import {
  browserPackagePromotionClient,
  promotionFailure,
  type InternalPackageRecord,
  type PackagePromotionRecord,
  type PackagePromotionPage,
  type PromotionOrderPage,
} from '@/api-clients/package-promotion-client';
import { browserMasterClient } from '@/api-clients/master-client';
import { formatRupiah } from '../lib/formatters';
import { pageOffset } from '../lib/pagination';
import { EditPackageModal, jumlahTeman } from './packages-management-view';
import { useBahasa, localeIntl, tr } from '../lib/bahasa';
const stateLabels: Record<string, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Aktif',
  PAUSED: 'Dijeda',
  ARCHIVED: 'Diarsipkan',
  SCHEDULED: 'Terjadwal',
  LIVE: 'Sedang berlangsung',
  EXPIRED: 'Berakhir',
};

type PackageRevision = NonNullable<InternalPackageRecord['revisions']>[number];

function revisionState(item: PackageRevision) {
  const now = Date.now();
  if (new Date(item.effectiveFrom).getTime() > now) return 'SCHEDULED';
  if (item.effectiveUntil && new Date(item.effectiveUntil).getTime() <= now) return 'EXPIRED';
  return 'ACTIVE';
}

function hasRevisionOverlap(items: PackageRevision[]) {
  return items.some((left, index) =>
    items.slice(index + 1).some((right) => {
      const leftStart = new Date(left.effectiveFrom).getTime();
      const leftEnd = left.effectiveUntil
        ? new Date(left.effectiveUntil).getTime()
        : Number.POSITIVE_INFINITY;
      const rightStart = new Date(right.effectiveFrom).getTime();
      const rightEnd = right.effectiveUntil
        ? new Date(right.effectiveUntil).getTime()
        : Number.POSITIVE_INFINITY;
      return leftStart < rightEnd && rightStart < leftEnd;
    }),
  );
}

export function PackagePromotionDetailView({ id }: { id: string }) {
  const { t, bahasa } = useBahasa();
  const session = useSessionContext();
  const feedback = useAppFeedback();
  const router = useTrackedRouter();
  const [pkg, setPackage] = useState<InternalPackageRecord | null>(null);
  const [packageDelete, setPackageDelete] = useState(false);
  const [promoLifecycle, setPromoLifecycle] = useState<{
    promotion: PackagePromotionRecord;
    action: LifecycleAction;
  } | null>(null);
  const [promotionPage, setPromotionPage] = useState<PackagePromotionPage | null>(null);
  const [promotionCursor, setPromotionCursor] = useState<string>();
  const [promotionHistory, setPromotionHistory] = useState<Array<string | undefined>>([]);
  const [orders, setOrders] = useState<Record<string, PromotionOrderPage>>({});
  const [orderCursors, setOrderCursors] = useState<Record<string, string | undefined>>({});
  const [orderHistory, setOrderHistory] = useState<Record<string, Array<string | undefined>>>({});
  const [selectedOrderPromotionId, setSelectedOrderPromotionId] = useState<string>();
  const [editor, setEditor] = useState<PackagePromotionRecord | 'new' | null>(null);
  const [packageEditor, setPackageEditor] = useState<
    'revision' | 'scopes' | 'lifecycle' | null
  >(null);
  const [editOpen, setEditOpen] = useState(false);
  const [globalClassTypes, setGlobalClassTypes] = useState<
    Array<{ id: string; name: string; branchScopes: Array<{ branchId: string; active: boolean }> }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canManage =
    session?.status === 'authenticated' && session.hasCapability('package-promotion:manage');
  const canManagePackage =
    session?.status === 'authenticated' && session.hasCapability('master:manage');
  const load = () =>
    browserPackagePromotionClient
      .detail(id)
      .then(setPackage)
      .catch(() => setError(t('Detail paket tidak dapat dimuat.')));
  useEffect(() => void load(), [id]);
  useEffect(() => {
    void browserPackagePromotionClient
      .promotions(id, promotionCursor)
      .then(setPromotionPage)
      .catch(() => setError(tr('Histori promo tidak dapat dimuat.')));
  }, [id, promotionCursor]);
  useEffect(() => {
    if (packageEditor === 'scopes')
      void browserMasterClient.listClassTypes().then((items) => setGlobalClassTypes(items));
  }, [packageEditor]);
  if (!session || session.status === 'loading') return <Skeleton label={t('Memuat detail paket')} />;
  if (error) return <AlertBanner tone="danger" title={t('Paket tidak tersedia')} message={error} />;
  if (!pkg) return <Skeleton label={t('Memuat detail paket')} />;

  const activate = async (promotion: PackagePromotionRecord) => {
    const accepted = await feedback.confirm({
      tone: 'warning',
      title: t('Aktifkan promo?'),
      message: t('{name} untuk {name2}. Harga order lama tidak akan berubah.', { name: promotion.name, name2: pkg.name }),
      confirmLabel: t('Aktifkan'),
    });
    if (!accepted) return;
    setBusy(true);
    try {
      await browserPackagePromotionClient.transition(promotion.id, 'activate', promotion.version);
      await load();
      feedback.showToast({
        tone: 'success',
        title: t('Status promo diperbarui'),
        message: t('Perubahan tercatat pada audit trail.'),
      });
    } catch (cause) {
      feedback.showAlert({
        tone: 'danger',
        title: t('Perubahan belum tersimpan'),
        message: await promotionFailure(cause, t('Muat ulang detail promo lalu coba kembali.')),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-5" aria-labelledby="package-promotion-title">
      <Link
        href="/workspace/packages"
        className="inline-flex items-center gap-2 text-sm font-semibold text-dd-forest no-underline"
      >
        <ArrowLeft className="size-4" />{' '}{t('Kembali ke paket')}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-dd-line pb-5">
        <div>
          <p className="text-[13px] font-bold text-dd-forest">{t('Paket & promo harga')}</p>
          <h1 id="package-promotion-title" className="mt-1 text-3xl font-semibold">
            {pkg.name}
          </h1>
          <p className="mt-2 text-sm text-dd-muted">
            {pkg.isMultiBranch
              ? t('Semua Cabang (Multi-Branch)')
              : (pkg.branchScopes ?? [])
                  .map((scope) => scope.branch?.name)
                  .filter(Boolean)
                  .join(', ') ||
                pkg.branch?.name ||
                '—'}{' '}
            {t('· {sessionCount} sesi · {durationDays} hari', { sessionCount: pkg.sessionCount, durationDays: pkg.durationDays })}
          </p>
        </div>
        {canManage && (
          <Button
            leadingIcon={<Plus className="size-4" aria-hidden="true" />}
            onClick={() => setEditor('new')}
          >
            {t('Buat promo')}
          </Button>
        )}
      </header>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel className="p-5">
          <h2 className="text-lg font-semibold">{t('Identitas paket')}</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <PackageInfo label={t('Nama paket')} value={pkg.name} />
            <PackageInfo label={t('Business key')} value={pkg.businessKey} />
            <PackageInfo
              label={t('Cakupan Studio/Cabang')}
              value={
                pkg.isMultiBranch
                  ? t('Semua Cabang (Multi-Branch)')
                  : (pkg.branchScopes ?? [])
                      .map((scope) => scope.branch?.name)
                      .filter(Boolean)
                      .join(', ') ||
                    pkg.branch?.name ||
                    '—'
              }
            />
            <PackageInfo
              label={t('Cakupan tipe kelas')}
              value={
                pkg.classTypeScopes
                  ?.map((scope) => scope.classType?.name)
                  .filter(Boolean)
                  .join(', ') || '—'
              }
            />
            <PackageInfo
              label={t('Tipe Penggunaan')}
              value={
                pkg.isShareable ? t('Bisa Dipakai Bersama (Family / Duet)') : t('Individu (Single User)')
              }
            />
            <PackageInfo
              label={t('Maksimal teman per kelas')}
              value={
                jumlahTeman(pkg) === 0
                  ? t('Tidak boleh bawa teman')
                  : t('{jumlah} teman (pemilik datang {orang} orang; tiap kursi teman memotong 1 sesi)', { jumlah: jumlahTeman(pkg), orang: jumlahTeman(pkg) + 1 })
              }
            />
            <PackageInfo
              label={t('Khusus instruktur')}
              value={
                pkg.allowedInstructors?.length
                  ? pkg.allowedInstructors.map((i) => i.displayName).join(', ')
                  : t('Semua instruktur')
              }
            />
          </dl>
          <p className="mt-4 text-xs leading-5 text-dd-muted">
            {t('Business key adalah identitas global. Ketersediaan paket ditentukan oleh cakupan Studio/Cabang dan tipe kelas yang eksplisit.')}
          </p>
        </Panel>
        <Panel className="p-5">
          <h2 className="text-lg font-semibold">{t('Konfigurasi komersial')}</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <PackageInfo label={t('Harga normal')} value={formatRupiah(pkg.priceRp)} />
            <PackageInfo label={t('Jumlah sesi')} value={t('{sessionCount} sesi', { sessionCount: pkg.sessionCount })} />
            <PackageInfo label={t('Masa berlaku')} value={t('{durationDays} hari', { durationDays: pkg.durationDays })} />
            <PackageInfo
              label={t('Periode')}
              value={`${new Date(pkg.effectiveFrom).toLocaleDateString(localeIntl(bahasa))} – ${
                pkg.effectiveUntil
                  ? new Date(pkg.effectiveUntil).toLocaleDateString(localeIntl(bahasa))
                  : t('tanpa batas')
              }`}
            />
          </dl>
        </Panel>
      </div>
      <Panel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{t('Status & lifecycle')}</h2>
          <p className="mt-1 text-sm text-dd-muted">
            {pkg.status === 'ACTIVE'
              ? t('Paket tersedia sesuai periode efektif.')
              : t('Paket tidak aktif.')}
          </p>
        </div>
        <Badge tone={pkg.status === 'ACTIVE' ? 'success' : 'neutral'}>
          {pkg.status === 'ACTIVE' ? t('Aktif') : t('Tidak aktif')}
        </Badge>
      </Panel>
      {canManagePackage && (
        <div className="flex flex-wrap gap-2">
          <Button
            leadingIcon={<Pencil className="size-4" aria-hidden="true" />}
            onClick={() => setEditOpen(true)}
          >
            {t('Edit paket')}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<History className="size-4" aria-hidden="true" />}
            onClick={() => setPackageEditor('revision')}
          >
            {t('Buat revisi paket')}
          </Button>
          <Button variant="secondary" onClick={() => setPackageEditor('scopes')}>
            {t('Atur cakupan paket')}
          </Button>
          <Button
            variant={pkg.status === 'ACTIVE' ? 'danger' : 'primary'}
            leadingIcon={
              pkg.status === 'ACTIVE' ? (
                <PowerOff className="size-4" aria-hidden="true" />
              ) : (
                <Power className="size-4" aria-hidden="true" />
              )
            }
            onClick={() => setPackageEditor('lifecycle')}
          >
            {pkg.status === 'ACTIVE' ? t('Nonaktifkan paket') : t('Aktifkan kembali')}
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            leadingIcon={<Trash2 className="size-4" aria-hidden="true" />}
            onClick={() => setPackageDelete(true)}
          >
            {t('Hapus paket')}
          </Button>
        </div>
      )}
      <Panel className="overflow-hidden p-0">
        <div className="border-b border-dd-line px-5 py-4">
          <h2 className="text-lg font-semibold">{t('Riwayat revisi paket')}</h2>
          <p className="mt-1 text-sm text-dd-muted">
            {t('Harga dan sesi lama dipertahankan untuk order yang sudah dibuat.')}
          </p>
        </div>
        {hasRevisionOverlap(pkg.revisions ?? []) && (
          <div className="px-5 pt-4">
            <AlertBanner
              tone="danger"
              title={t('Periode revisi bertumpang tindih')}
              message={t('Jalankan pemeriksaan integritas paket sebelum mengaktifkan atau membuat revisi baru.')}
            />
          </div>
        )}
        <DataTable
          items={pkg.revisions ?? []}
          rowKey={(item) => item.id ?? `rev-${item.revisionNumber}`}
          emptyTitle={t('Belum ada revisi')}
          columns={[
            {
              id: 'name',
              header: t('Revisi'),
              cell: (item) => t('Revisi {revisionNumber}', { revisionNumber: item.revisionNumber }),
            },
            {
              id: 'price',
              header: t('Harga'),
              cell: (item) => formatRupiah(item.priceRp),
            },
            {
              id: 'sessions',
              header: t('Sesi'),
              cell: (item) => t('{sessionCount} sesi · {durationDays} hari', { sessionCount: item.sessionCount, durationDays: item.durationDays }),
            },
            {
              id: 'period',
              header: t('Periode'),
              cell: (item) =>
                `${new Date(item.effectiveFrom).toLocaleDateString(localeIntl(bahasa))} – ${
                  item.effectiveUntil
                    ? new Date(item.effectiveUntil).toLocaleDateString(localeIntl(bahasa))
                    : t('tanpa batas')
                }`,
            },
            {
              id: 'status',
              header: t('Status'),
              cell: (item) => {
                const state = revisionState(item);
                return (
                  <Badge
                    tone={
                      state === 'ACTIVE' ? 'success' : state === 'SCHEDULED' ? 'warning' : 'neutral'
                    }
                  >
                    {t(stateLabels[state] ?? 'Tidak aktif')}
                  </Badge>
                );
              },
            },
          ]}
          mobileCard={(item) => (
            <div className="grid gap-1">
              <strong>{t('Revisi {revisionNumber}', { revisionNumber: item.revisionNumber })}</strong>
              <span>{formatRupiah(item.priceRp)}</span>
              <span className="text-xs text-dd-muted">
                {t('{sessionCount} sesi · {durationDays} hari', { sessionCount: item.sessionCount, durationDays: item.durationDays })}
              </span>
            </div>
          )}
        />
      </Panel>
      <Panel className="overflow-hidden p-0">
        <div className="border-b border-dd-line px-5 py-4">
          <h2 className="text-lg font-semibold">{t('Histori promo')}</h2>
          <p className="mt-1 text-sm text-dd-muted">
            {t('Hanya satu promo dapat efektif pada waktu yang sama.')}
          </p>
        </div>
        <DataTable
          items={promotionPage?.items ?? []}
          rowNumberOffset={pageOffset(promotionHistory.length)}
          rowKey={(item) => item.id}
          emptyTitle={t('Belum ada promo harga')}
          emptyDescription={t('Buat promo untuk menampilkan harga asli dicoret pada katalog.')}
          columns={[
            {
              id: 'promotion',
              header: t('Promo'),
              cell: (item) => (
                <div>
                  <strong>{item.name}</strong>
                  <p className="text-xs text-dd-muted">{item.label}</p>
                </div>
              ),
            },
            {
              id: 'price',
              header: t('Harga promo'),
              cell: (item) => (
                <div>
                  <del className="text-xs text-dd-muted">{formatRupiah(pkg.priceRp)}</del>
                  <strong className="block text-dd-forest">
                    {formatRupiah(item.promotionalPriceRp)}
                  </strong>
                </div>
              ),
            },
            {
              id: 'period',
              header: t('Periode'),
              cell: (item) => (
                <span className="text-xs">
                  {new Date(item.activeFrom).toLocaleString(localeIntl(bahasa))} –{' '}
                  {new Date(item.activeUntil).toLocaleString(localeIntl(bahasa))}
                </span>
              ),
            },
            {
              id: 'state',
              header: t('Status'),
              cell: (item) => (
                <Badge tone={item.effectiveState === 'LIVE' ? 'success' : 'neutral'}>
                  {t(stateLabels[item.effectiveState] ?? item.effectiveState)}
                </Badge>
              ),
            },
            {
              id: 'actions',
              header: t('Tindakan'),
              cell: (item) => (
                <div className="flex flex-wrap gap-2">
                  {canManage && item.status !== 'ARCHIVED' && (
                    <Button size="sm" variant="secondary" onClick={() => setEditor(item)}>
                      {t('Edit')}
                    </Button>
                  )}
                  {canManage && item.status !== 'ACTIVE' && item.status !== 'ARCHIVED' && (
                    <Button size="sm" disabled={busy} onClick={() => void activate(item)}>
                      {t('Aktifkan')}
                    </Button>
                  )}
                  {canManage && item.status === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setPromoLifecycle({ promotion: item, action: 'deactivate' })}
                    >
                      {t('Jeda')}
                    </Button>
                  )}
                  {canManage && item.status !== 'ARCHIVED' && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => setPromoLifecycle({ promotion: item, action: 'archive' })}
                    >
                      {t('Arsipkan')}
                    </Button>
                  )}
                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-dd-danger hover:text-dd-danger"
                      disabled={busy}
                      aria-label={t('Hapus promo {name}', { name: item.name })}
                      onClick={() => setPromoLifecycle({ promotion: item, action: 'delete' })}
                    >
                      {t('Hapus')}
                    </Button>
                  )}
                  {(item.usageCount ?? 0) > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void (async () => {
                          const page = await browserPackagePromotionClient.orders(
                            item.id,
                            orderCursors[item.id],
                          );
                          setOrders((current) => ({ ...current, [item.id]: page }));
                          setSelectedOrderPromotionId(item.id);
                        })()
                      }
                    >
                      {orders[item.id]
                        ? t('{length} pesanan', { length: orders[item.id]!.items.length })
                        : t('Lihat pesanan')}
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
          mobileCard={(item) => (
            <div className="grid gap-2">
              <div className="flex items-start justify-between gap-2">
                <strong>{item.name}</strong>
                <Badge>{t(stateLabels[item.effectiveState] ?? item.effectiveState)}</Badge>
              </div>
              <span className="text-sm text-dd-muted">{item.label}</span>
              <strong className="text-dd-forest">{formatRupiah(item.promotionalPriceRp)}</strong>
            </div>
          )}
        />
        <div className="border-t border-dd-line p-4">
          <Pagination
            currentPage={promotionHistory.length + 1}
            hasPrevious={promotionHistory.length > 0}
            hasNext={Boolean(promotionPage?.page?.hasMore && promotionPage.page.nextCursor)}
            totalLabel={t('{jumlah} promo', { jumlah: (promotionPage?.items.length ?? 0).toLocaleString('id-ID') })}
            onPrevious={() => {
              const previous = promotionHistory.at(-1);
              setPromotionHistory((current) => current.slice(0, -1));
              setPromotionCursor(previous);
            }}
            onNext={() => {
              const next = promotionPage?.page.nextCursor;
              if (!next) return;
              setPromotionHistory((current) => [...current, promotionCursor]);
              setPromotionCursor(next);
            }}
          />
        </div>
      </Panel>
      {selectedOrderPromotionId && orders[selectedOrderPromotionId] && (
        <Panel className="overflow-hidden p-0">
          <div className="border-b border-dd-line px-5 py-4">
            <h2 className="text-lg font-semibold">{t('Pesanan yang memakai promo')}</h2>
            <p className="mt-1 text-sm text-dd-muted">
              {t('Histori menggunakan snapshot harga pada saat pesanan dibuat.')}
            </p>
          </div>
          <DataTable
            items={orders[selectedOrderPromotionId]!.items}
            rowNumberOffset={pageOffset(orderHistory[selectedOrderPromotionId]?.length ?? 0)}
            rowKey={(item) => item.id}
            emptyTitle={t('Belum ada pesanan')}
            emptyDescription={t('Promo ini belum digunakan pada pesanan.')}
            columns={[
              {
                id: 'customer',
                header: t('Pelanggan'),
                cell: (item) => (
                  <div>
                    <strong>{item.user.displayName}</strong>
                    <p className="text-xs text-dd-muted">{item.branch.name}</p>
                  </div>
                ),
              },
              {
                id: 'status',
                header: t('Status'),
                cell: (item) => <Badge>{item.status}</Badge>,
              },
              {
                id: 'discount',
                header: t('Diskon promo'),
                cell: (item) => formatRupiah(item.packagePromotionDiscountRpSnapshot ?? 0),
              },
              {
                id: 'submitted',
                header: t('Dibuat'),
                cell: (item) => new Date(item.submittedAt).toLocaleString(localeIntl(bahasa)),
              },
            ]}
            mobileCard={(item) => (
              <div className="grid gap-1">
                <strong>{item.user.displayName}</strong>
                <span className="text-sm text-dd-muted">{item.branch.name}</span>
                <span>{formatRupiah(item.packagePromotionDiscountRpSnapshot ?? 0)}</span>
              </div>
            )}
          />
          <div className="border-t border-dd-line p-4">
            <Pagination
              currentPage={(orderHistory[selectedOrderPromotionId]?.length ?? 0) + 1}
              hasPrevious={(orderHistory[selectedOrderPromotionId]?.length ?? 0) > 0}
              hasNext={Boolean(
                orders[selectedOrderPromotionId]?.page?.hasMore &&
                orders[selectedOrderPromotionId]?.page?.nextCursor,
              )}
              totalLabel={t('{jumlah} pesanan', { jumlah: (orders[selectedOrderPromotionId]?.items.length ?? 0).toLocaleString('id-ID') })}
              onPrevious={() => {
                const history = orderHistory[selectedOrderPromotionId] ?? [];
                const previous = history.at(-1);
                setOrderHistory((current) => ({
                  ...current,
                  [selectedOrderPromotionId]: history.slice(0, -1),
                }));
                setOrderCursors((current) => ({
                  ...current,
                  [selectedOrderPromotionId]: previous,
                }));
                void browserPackagePromotionClient
                  .orders(selectedOrderPromotionId, previous)
                  .then((page) =>
                    setOrders((current) => ({
                      ...current,
                      [selectedOrderPromotionId]: page,
                    })),
                  );
              }}
              onNext={() => {
                const next = orders[selectedOrderPromotionId]!.page.nextCursor;
                if (!next) return;
                const currentCursor = orderCursors[selectedOrderPromotionId];
                setOrderHistory((current) => ({
                  ...current,
                  [selectedOrderPromotionId]: [
                    ...(current[selectedOrderPromotionId] ?? []),
                    currentCursor,
                  ],
                }));
                setOrderCursors((current) => ({
                  ...current,
                  [selectedOrderPromotionId]: next,
                }));
                void browserPackagePromotionClient
                  .orders(selectedOrderPromotionId, next)
                  .then((page) =>
                    setOrders((current) => ({
                      ...current,
                      [selectedOrderPromotionId]: page,
                    })),
                  );
              }}
            />
          </div>
        </Panel>
      )}
      <Panel className="p-5">
        <h2 className="text-lg font-semibold">{t('Aktivitas audit')}</h2>
        {!pkg.auditActivity?.length ? (
          <p className="mt-3 text-sm text-dd-muted">{t('Belum ada aktivitas paket.')}</p>
        ) : (
          <ol className="mt-3 grid gap-2">
            {pkg.auditActivity.map((item) => (
              <li key={item.id} className="flex justify-between gap-3 border-b border-dd-line py-2">
                <span className="text-sm font-medium">
                  {labelAudit(item)}
                  {item.reason && <span className="block text-xs font-normal text-dd-muted">{t('Alasan: {reason}', { reason: item.reason })}</span>}
                </span>
                <time className="text-xs text-dd-muted">
                  {new Date(item.occurredAt).toLocaleString(localeIntl(bahasa))}
                </time>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      <PromotionEditor
        pkg={pkg}
        value={editor}
        onClose={() => setEditor(null)}
        onSaved={async () => {
          setEditor(null);
          await load();
          feedback.showToast({
            tone: 'success',
            title: t('Promo tersimpan'),
            message: t('Promo siap ditinjau dan diaktifkan.'),
          });
        }}
      />
      <EditPackageModal
        pkg={pkg}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={async () => {
          setEditOpen(false);
          await load();
        }}
      />
      <PackageLifecycleEditor
        pkg={pkg}
        mode={packageEditor}
        branches={session.session?.branches ?? []}
        classTypes={globalClassTypes}
        onClose={() => setPackageEditor(null)}
        onSaved={async (updated) => {
          setPackageEditor(null);
          if (updated.id !== pkg.id) {
            window.location.assign(`/workspace/packages/${updated.id}`);
            return;
          }
          await load();
          feedback.showToast({
            tone: 'success',
            title: t('Paket diperbarui'),
            message: t('Perubahan tersimpan dan tercatat pada audit trail.'),
          });
        }}
      />
      <LifecycleDialog
        request={
          packageDelete ? { kind: 'package', id: pkg.id, name: pkg.name, action: 'delete' } : null
        }
        onClose={() => setPackageDelete(false)}
        onDone={(message) => {
          setPackageDelete(false);
          feedback.showToast({ tone: 'success', title: t('Paket dihapus'), message });
          router.push('/workspace/packages');
        }}
      />
      <LifecycleDialog
        request={
          promoLifecycle
            ? {
                kind: 'promotion',
                id: promoLifecycle.promotion.id,
                name: promoLifecycle.promotion.name,
                action: promoLifecycle.action,
              }
            : null
        }
        deactivate={(reason) =>
          browserPackagePromotionClient.transition(
            promoLifecycle!.promotion.id,
            'pause',
            promoLifecycle!.promotion.version,
            reason,
          )
        }
        archive={(reason) =>
          browserPackagePromotionClient.transition(
            promoLifecycle!.promotion.id,
            'archive',
            promoLifecycle!.promotion.version,
            reason,
          )
        }
        onClose={() => setPromoLifecycle(null)}
        onDone={async (message) => {
          setPromoLifecycle(null);
          feedback.showToast({ tone: 'success', title: t('Promo diperbarui'), message });
          await load();
          await browserPackagePromotionClient
            .promotions(id, promotionCursor)
            .then(setPromotionPage);
        }}
      />
    </section>
  );
}

/** Judul satu baris aktivitas audit paket. */
export function labelAudit(item: {
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): string {
  if (item.action === 'PACKAGE_MAX_FRIENDS_UPDATED') {
    const angka = (v: unknown) => (typeof v === 'number' ? v : 0);
    const jumlah = typeof item.after?.jumlahPaket === 'number' ? item.after.jumlahPaket : 1;
    return jumlah > 1
      ? tr('Maksimal teman per kelas: {sebelum} → {sesudah} (edit massal {jumlah} paket)', { sebelum: angka(item.before?.maksTeman), sesudah: angka(item.after?.maksTeman), jumlah })
      : tr('Maksimal teman per kelas: {sebelum} → {sesudah}', { sebelum: angka(item.before?.maksTeman), sesudah: angka(item.after?.maksTeman) });
  }
  return item.action
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./u, (value) => value.toUpperCase());
}

function PackageInfo({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-dd-muted">{label}</dt>
      <dd className="mt-1 font-semibold text-dd-ink">{value}</dd>
    </div>
  );
}

function PackageLifecycleEditor({
  pkg,
  mode,
  branches,
  classTypes,
  onClose,
  onSaved,
}: {
  pkg: InternalPackageRecord;
  mode: 'revision' | 'scopes' | 'lifecycle' | null;
  branches: Array<{ id: string; name: string }>;
  classTypes: Array<{
    id: string;
    name: string;
    branchScopes: Array<{ branchId: string; active: boolean }>;
  }>;
  onClose(): void;
  onSaved(updated: InternalPackageRecord): Promise<void>;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [failure, setFailure] = useState('');
  const [scopeIsMulti, setScopeIsMulti] = useState<boolean>(
    pkg.isMultiBranch ?? pkg.branchScopes?.length !== 1,
  );
  const [scopeBranchId, setScopeBranchId] = useState<string>(
    pkg.branchId ?? pkg.branchScopes?.[0]?.branchId ?? (branches[0]?.id || ''),
  );

  useEffect(() => {
    if (!mode) return;
    setDirty(false);
    setFailure('');
    setScopeIsMulti(pkg.isMultiBranch ?? pkg.branchScopes?.length !== 1);
    setScopeBranchId(pkg.branchId ?? pkg.branchScopes?.[0]?.branchId ?? (branches[0]?.id || ''));
  }, [mode, pkg, branches]);
  const confirmDiscard = () =>
    feedback.confirm({
      tone: 'warning',
      title: t('Batalkan perubahan paket?'),
      message: t('Perubahan yang belum disimpan akan hilang.'),
      confirmLabel: t('Buang perubahan'),
    });
  const cancel = async () => {
    if (!dirty || (await confirmDiscard())) onClose();
  };
  const canEditCommercialInPlace =
    (pkg._count?.purchases ?? 0) === 0 &&
    (pkg._count?.customerPackages ?? 0) === 0 &&
    new Date(pkg.effectiveFrom).getTime() > Date.now();
  return (
    <Drawer
      open={Boolean(mode)}
      title={
        mode === 'revision'
          ? t('Buat revisi paket')
          : mode === 'scopes'
            ? t('Atur cakupan paket')
            : mode === 'lifecycle'
              ? pkg.status === 'ACTIVE'
                ? t('Nonaktifkan paket')
                : t('Aktifkan kembali paket')
              : t('Edit paket')
      }
      onClose={onClose}
      busy={busy}
      dirty={dirty}
      onDirtyClose={confirmDiscard}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => void cancel()} disabled={busy}>
            {t('Batal')}
          </Button>
          <Button type="submit" form="package-lifecycle-form" loading={busy}>
            {t('Simpan perubahan')}
          </Button>
        </div>
      }
    >
      <form
        id="package-lifecycle-form"
        className="grid gap-4"
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const reason = String(data.get('reason'));
          const action =
            mode === 'revision'
              ? t('membuat revisi komersial baru')
              : mode === 'scopes'
                ? t('mengganti cakupan paket')
                : mode === 'lifecycle'
                  ? pkg.status === 'ACTIVE'
                    ? t('menonaktifkan paket')
                    : t('mengaktifkan kembali paket')
                  : t('memperbarui paket');
          const accepted = await feedback.confirm({
            tone: mode === 'lifecycle' && pkg.status === 'ACTIVE' ? 'danger' : 'warning',
            title: t('Konfirmasi {action}', { action }),
            message:
              mode === 'revision'
                ? t('Order lama tetap memakai snapshot harga sebelumnya. Periode paket saat ini akan ditutup pada tanggal revisi.')
                : canEditCommercialInPlace
                  ? t('Paket belum efektif dan belum digunakan, sehingga konfigurasi komersial dapat diperbarui langsung.')
                  : t('Paket aktif atau terpakai hanya dapat mengubah metadata nama. Gunakan revisi untuk perubahan komersial.'),
            confirmLabel: t('Lanjutkan'),
          });
          if (!accepted) return;
          setBusy(true);
          setFailure('');
          try {
            const updated =
              mode === 'revision'
                ? await browserPackagePromotionClient.revisePackage(pkg.id, {
                    expectedVersion: pkg.version,
                    name: String(data.get('name')),
                    sessionCount: Number(data.get('sessionCount')),
                    durationDays: Number(data.get('durationDays')),
                    priceRp: Number(data.get('priceRp')),
                    effectiveFrom: String(data.get('effectiveFrom')),
                    effectiveUntil: data.get('effectiveUntil') || null,
                    reason,
                  })
                : mode === 'scopes'
                  ? await browserPackagePromotionClient.replacePackageScopes(pkg.id, {
                      isMultiBranch: scopeIsMulti,
                      branchIds: scopeIsMulti ? branches.map((b) => b.id) : [scopeBranchId],
                      branchId: scopeIsMulti ? null : scopeBranchId,
                      classTypeIds: data.getAll('classTypeIds').map(String),
                      expectedVersion: pkg.version,
                      reason,
                    })
                  : await browserPackagePromotionClient.transitionPackage(
                      pkg.id,
                      pkg.status === 'ACTIVE' ? 'deactivate' : 'reactivate',
                      pkg.version,
                      reason,
                    );
            setDirty(false);
            await onSaved(updated);
          } catch (cause) {
            setFailure(await promotionFailure(cause, pesanGagalPaket(cause)));
          } finally {
            setBusy(false);
          }
        }}
      >
        {failure && (
          <AlertBanner
            tone="danger"
            title={t('Perubahan belum tersimpan')}
            message={failure}
            onDismiss={() => setFailure('')}
          />
        )}
        {mode !== 'lifecycle' && mode !== 'scopes' && (
          <TextInput name="name" label={t('Nama paket')} defaultValue={pkg.name} required />
        )}
        {mode === 'revision' && (
          <>
            <TextInput
              name="sessionCount"
              label={t('Jumlah sesi')}
              type="number"
              min={1}
              defaultValue={pkg.sessionCount}
              required
            />
            <TextInput
              name="durationDays"
              label={t('Masa berlaku (hari)')}
              type="number"
              min={1}
              defaultValue={pkg.durationDays}
              required
            />
            <TextInput
              name="priceRp"
              label={t('Harga normal baru')}
              type="number"
              min={1}
              defaultValue={pkg.priceRp}
              required
            />
            <DateInput name="effectiveFrom" label={t('Mulai berlaku')} required />
            <DateInput name="effectiveUntil" label={t('Berakhir')} />
          </>
        )}
        {mode === 'scopes' && (
          <>
            <fieldset className="grid gap-3 rounded-dd-md border border-dd-line p-3">
              <legend className="px-1 text-sm font-semibold">{t('Tipe Akses Studio / Cabang')}</legend>
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="editScopeRadio"
                  checked={scopeIsMulti}
                  onChange={() => {
                    setScopeIsMulti(true);
                    setDirty(true);
                  }}
                  className="mt-1"
                />
                <div>
                  <span className="font-semibold text-dd-forest">{t('Semua Cabang (Multi-Branch)')}</span>
                  <p className="text-xs text-dd-muted">
                    {t('Member dapat memesan dan latihan di seluruh studio/cabang Daily Dose Pilates.')}
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="editScopeRadio"
                  checked={!scopeIsMulti}
                  onChange={() => {
                    setScopeIsMulti(false);
                    setDirty(true);
                  }}
                  className="mt-1"
                />
                <div>
                  <span className="font-semibold text-dd-forest">
                    {t('Cabang Tertentu (Single-Branch)')}
                  </span>
                  <p className="text-xs text-dd-muted">
                    {t('Paket terkunci hanya untuk latihan di studio/cabang terpilih.')}
                  </p>
                </div>
              </label>

              {!scopeIsMulti && (
                <div className="mt-2 grid gap-2 border-t border-dd-line pt-2">
                  <p className="text-[13px] font-bold text-dd-muted">{t('Pilih Cabang:')}</p>
                  {branches.map((branch) => (
                    <label
                      className="flex items-center gap-2 text-sm cursor-pointer"
                      key={branch.id}
                    >
                      <input
                        type="radio"
                        name="editSingleBranch"
                        value={branch.id}
                        checked={scopeBranchId === branch.id}
                        onChange={() => {
                          setScopeBranchId(branch.id);
                          setDirty(true);
                        }}
                      />
                      {branch.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            <fieldset className="grid gap-2 rounded-dd-md border border-dd-line p-3">
              <legend className="px-1 text-sm font-semibold">{t('Tipe kelas')}</legend>
              {classTypes.map((classType) => (
                <label className="flex items-center gap-2 text-sm" key={classType.id}>
                  <input
                    type="checkbox"
                    name="classTypeIds"
                    value={classType.id}
                    defaultChecked={pkg.classTypeScopes?.some(
                      (scope) => scope.classTypeId === classType.id && scope.active,
                    )}
                  />
                  {classType.name}
                </label>
              ))}
            </fieldset>
          </>
        )}
        <TextInput name="reason" label={t('Alasan perubahan')} minLength={3} required />
      </form>
    </Drawer>
  );
}

function PromotionEditor({
  pkg,
  value,
  onClose,
  onSaved,
}: {
  pkg: InternalPackageRecord;
  value: PackagePromotionRecord | 'new' | null;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const { t } = useBahasa();
  const current = value && value !== 'new' ? value : null;
  const feedback = useAppFeedback();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    if (!value) return;
    setDirty(false);
    setFailure('');
  }, [value]);
  const confirmDiscard = () =>
    feedback.confirm({
      tone: 'warning',
      title: t('Batalkan perubahan promo?'),
      message: t('Perubahan yang belum disimpan akan hilang.'),
      confirmLabel: t('Buang perubahan'),
    });
  const cancel = async () => {
    if (!dirty || (await confirmDiscard())) onClose();
  };
  return (
    <Drawer
      open={Boolean(value)}
      title={current ? t('Edit promo paket') : t('Buat promo paket')}
      onClose={onClose}
      busy={busy}
      dirty={dirty}
      onDirtyClose={confirmDiscard}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => void cancel()} disabled={busy}>
            {t('Batal')}
          </Button>
          <Button type="submit" form="package-promotion-form" loading={busy}>
            {t('Simpan promo')}
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-dd-muted">
        {t('Harga normal {priceRp}. Promo harus menyisakan minimal Rp1.', { priceRp: formatRupiah(pkg.priceRp) })}
      </p>
      {failure && <AlertBanner tone="danger" title={t('Promo belum tersimpan')} message={failure} onDismiss={() => setFailure('')} />}
      <form
        id="package-promotion-form"
        className="grid gap-4"
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const data = new FormData(event.currentTarget);
          const command = {
            name: String(data.get('name')),
            label: String(data.get('label')),
            discountType: String(data.get('discountType')),
            discountValue: Number(data.get('discountValue')),
            activeFrom: new Date(String(data.get('activeFrom'))).toISOString(),
            activeUntil: new Date(String(data.get('activeUntil'))).toISOString(),
            reason: String(data.get('reason')),
            ...(current ? { expectedVersion: current.version } : {}),
          };
          const accepted = await feedback.confirm({
            tone: 'warning',
            title: current ? t('Simpan perubahan promo?') : t('Buat promo paket?'),
            message:
              t('Harga katalog dan checkout akan mengikuti promo pada periode aktif yang ditetapkan.'),
            confirmLabel: current ? t('Simpan perubahan') : t('Buat promo'),
          });
          if (!accepted) return;
          setBusy(true);
          setFailure('');
          try {
            if (current) await browserPackagePromotionClient.update(current.id, command);
            else await browserPackagePromotionClient.create(pkg.id, command);
            setDirty(false);
            await onSaved();
          } catch (cause) {
            setFailure(
              await promotionFailure(
                cause,
                t('Konfigurasi promo tidak dapat disimpan. Periksa periode dan coba kembali.'),
              ),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <TextInput label={t('Nama promo')} name="name" defaultValue={current?.name} required />
        <TextInput
          label={t('Label pada kartu')}
          name="label"
          defaultValue={current?.label ?? t('Promo spesial')}
          required
        />
        <SelectInput
          label={t('Jenis diskon')}
          name="discountType"
          defaultValue={current?.discountType ?? 'PERCENTAGE'}
        >
          <option value="PERCENTAGE">{t('Persentase')}</option>
          <option value="FIXED_AMOUNT">{t('Nominal tetap')}</option>
        </SelectInput>
        <TextInput
          label={t('Nilai diskon')}
          name="discountValue"
          type="number"
          min="1"
          defaultValue={current?.discountValue ?? 10}
          required
        />
        <TextInput
          label={t('Mulai aktif')}
          name="activeFrom"
          type="datetime-local"
          defaultValue={current ? current.activeFrom.slice(0, 16) : ''}
          required
        />
        <TextInput
          label={t('Berakhir')}
          name="activeUntil"
          type="datetime-local"
          defaultValue={current ? current.activeUntil.slice(0, 16) : ''}
          required
        />
        <TextInput
          label={t('Alasan perubahan')}
          name="reason"
          minLength={3}
          placeholder={t('Contoh: Promo pembukaan periode Agustus')}
          required
        />
      </form>
    </Drawer>
  );
}

/** Pesan galat simpan paket yang bisa dipahami pengguna, menurut kode dari API. */
export function pesanGagalPaket(cause: unknown): string {
  const code = (cause as { code?: string })?.code;
  const status = (cause as { status?: number })?.status;
  if (code === 'STALE_VERSION' || code === 'VERSION_CONFLICT' || status === 409)
    return tr('Data paket telah berubah atau periodenya bertabrakan. Muat ulang halaman lalu coba lagi.');
  if (code === 'VALIDATION_ERROR' || status === 422 || status === 400)
    return tr('Isian belum valid: periksa harga, jumlah sesi, masa berlaku, dan tanggal (Berakhir tidak boleh sebelum Mulai).');
  if (code === 'DATABASE_TABLE_MISSING')
    return tr('Server belum siap untuk perubahan ini (tabel baru belum dibuat). Hubungi developer.');
  if (status === 403) return tr('Akun Anda tidak berwenang mengubah paket.');
  if (status && status >= 500)
    return tr('Server gagal menyimpan paket. Coba lagi beberapa saat; bila tetap gagal, kirim waktu kejadian ke developer.');
  return tr('Perubahan paket belum tersimpan. Muat ulang halaman lalu coba lagi.');
}
