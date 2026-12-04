'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Badge, DataTable, Pagination, Panel, StatCard, TableActionMenu } from '../components/admin/admin-ui';
import { AlertBanner, Drawer, Modal, useAppFeedback } from '../components/app-feedback';
import { Button } from '../components/actions';
import { SearchInput, SelectInput, TextInput } from '../components/forms';
import { Skeleton } from '../ui';
import { useSessionContext } from '../session-context';
import {
  browserPackagePromotionClient,
  promotionFailure,
  type InternalPackageRecord,
  type PackageManagementPage,
} from '@/api-clients/package-promotion-client';
import { useTrackedRouter } from '../components/app-loading';
import { LifecycleDialog, type LifecycleAction } from '../components/admin/lifecycle-dialog';
import { browserMasterClient } from '@/api-clients/master-client';
import { formatRupiah } from '../lib/formatters';
import { ADMIN_PAGE_SIZE, pageOffset } from '../lib/pagination';
import { BarAksiMassal, DialogMaksTemanMassal, type PaketTerpilih } from './maks-teman-massal';
import { useBahasa, localeIntl, tr } from '../lib/bahasa';
import { type SearchSelectOption } from '../components/forms';
import { PilihInstrukturPaket, instrukturKePilihan } from './pilih-instruktur-paket';

const stateLabels = {
  ACTIVE: 'Aktif',
  SCHEDULED: 'Terjadwal',
  EXPIRED: 'Berakhir',
  INACTIVE: 'Tidak aktif',
} as const;

const isLiveOrActiveState = (state?: string) => state === 'ACTIVE' || state === 'LIVE';
const packageStateLabel = (state?: string) =>
  tr(state === 'LIVE' ? stateLabels.ACTIVE : (stateLabels[state as keyof typeof stateLabels] ?? stateLabels.INACTIVE));

export type PackageFormValues = {
  name?: string;
  businessKey?: string;
  sessionCount?: number;
  durationDays?: number;
  priceRp?: number;
  effectiveFrom?: string;
  effectiveUntil?: string | null;
  isMultiBranch?: boolean;
  isShareable?: boolean;
  selectedBranches?: string[];
  selectedClassTypes?: string[];
  bawaTeman?: boolean;
  maksTeman?: number;
  perpanjanganMasaAktif?: boolean;
  instruktur?: SearchSelectOption[];
  reason?: string;
};

export function PackagesManagementView() {
  const { t, bahasa } = useBahasa();
  const session = useSessionContext();
  const router = useTrackedRouter();
  const pathname = usePathname() ?? '/workspace/packages';
  const searchParams = useSearchParams();
  const feedback = useAppFeedback();
  const [page, setPage] = useState<PackageManagementPage>({
    items: [],
    summary: {},
    page: { hasMore: false, nextCursor: null },
  });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [editingPackage, setEditingPackage] = useState<InternalPackageRecord | null>(null);
  const [pricingPackage, setPricingPackage] = useState<InternalPackageRecord | null>(null);
  const [duplicateTemplate, setDuplicateTemplate] = useState<PackageFormValues | null>(null);
  const [lifecycle, setLifecycle] = useState<{ item: InternalPackageRecord; action: LifecycleAction } | null>(null);
  const [classTypes, setClassTypes] = useState<
    Array<{
      id: string;
      name: string;
      branchScopes: Array<{ branchId: string; active: boolean }>;
    }>
  >([]);
  const canRead =
    session?.status === 'authenticated' &&
    (session.hasCapability('package-promotion:read', 'package-promotion:manage') ||
      session.hasCapability('master:manage', 'package:read'));
  const canManage = session?.status === 'authenticated' && session.hasCapability('master:manage');
  const confirmDiscardCreate = () =>
    feedback.confirm({
      tone: 'warning',
      title: duplicateTemplate ? t('Batalkan duplikasi paket?') : t('Batalkan pembuatan paket?'),
      message: t('Input paket yang belum disimpan akan hilang.'),
      confirmLabel: t('Buang input'),
    });
  const closeCreate = async () => {
    if (!createDirty || (await confirmDiscardCreate())) {
      setCreateDirty(false);
      setCreateOpen(false);
      setDuplicateTemplate(null);
    }
  };
  const filters = {
    q: searchParams.get('q') ?? '',
    effectiveState: searchParams.get('state') ?? '',
    shareable: searchParams.get('shareable') ?? '',
    classTypeId: searchParams.get('classType') ?? '',
    branchId: session?.activeBranchId ?? '',
    cursor: searchParams.get('cursor') ?? '',
  };
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  // Pilihan untuk edit massal; bisa lintas halaman, dikosongkan saat filter berubah.
  const [terpilih, setTerpilih] = useState<Map<string, PaketTerpilih>>(new Map());
  const [massalOpen, setMassalOpen] = useState(false);
  const [memilihSemua, setMemilihSemua] = useState(false);
  const replaceFilter = (key: 'q' | 'state' | 'branch' | 'cursor' | 'shareable' | 'classType', value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'cursor') {
      next.delete('cursor');
      setCursorHistory([]);
      setTerpilih(new Map());
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`);
  };
  const movePage = (direction: 'previous' | 'next') => {
    const next = new URLSearchParams(searchParams.toString());
    if (direction === 'next') {
      if (!page.page.nextCursor) return;
      setCursorHistory((prev) => [...prev, filters.cursor]);
      next.set('cursor', page.page.nextCursor);
    } else {
      const previous = cursorHistory.at(-1) ?? '';
      setCursorHistory((prev) => prev.slice(0, -1));
      if (!previous) next.delete('cursor');
      else next.set('cursor', previous);
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`);
  };
  const totalPackages = useMemo(() => {
    if (filters.effectiveState && page.summary[filters.effectiveState as keyof typeof page.summary] != null) {
      return page.summary[filters.effectiveState as keyof typeof page.summary] ?? page.items.length;
    }
    const sum = Object.values(page.summary).reduce((acc, val) => (acc ?? 0) + (val ?? 0), 0);
    return sum > 0 ? sum : page.items.length;
  }, [filters.effectiveState, page.summary, page.items.length]);
  const load = useCallback(async () => {
    if (!canRead) return;
    setBusy(true);
    setError('');
    try {
      const result = await browserPackagePromotionClient.packages({
        q: filters.q || undefined,
        effectiveState: filters.effectiveState || undefined,
        shareable: filters.shareable || undefined,
        classTypeId: filters.classTypeId || undefined,
        branchId: filters.branchId || undefined,
        cursor: filters.cursor || undefined,
      });
      if (result.items.length === 0 && cursorHistory.length > 0) {
        movePage('previous');
        return;
      }
      setPage({
        items: result.items ?? [],
        summary: result.summary ?? {},
        page: result.page ?? { hasMore: false, nextCursor: null },
      });
    } catch {
      setError(tr('Daftar paket belum dapat dimuat. Periksa cakupan atau coba lagi.'));
    } finally {
      setBusy(false);
    }
  }, [canRead, filters.branchId, filters.cursor, filters.effectiveState, filters.q, filters.shareable, filters.classTypeId]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    // Tipe kelas dipakai filter daftar dan form paket.
    if (canRead && classTypes.length === 0)
      void browserMasterClient
        .listClassTypes()
        .then((items) =>
          setClassTypes(items.map(({ id, name, branchScopes }) => ({ id, name, branchScopes }))),
        )
        .catch(() => undefined);
  }, [canRead, classTypes.length]);

  const keTerpilih = (item: InternalPackageRecord): PaketTerpilih => ({
    id: item.id,
    name: item.name,
    maksTeman: jumlahTeman(item),
    effectiveState: item.effectiveState ?? item.status ?? '',
    effectiveUntil: item.effectiveUntil ?? null,
    perpanjanganMasaAktif: Boolean(item.perpanjanganMasaAktif),
  });
  const semuaHalamanTerpilih = page.items.length > 0 && page.items.every((item) => terpilih.has(item.id));
  const pilihHalaman = (pilih: boolean) =>
    setTerpilih((prev) => {
      const next = new Map(prev);
      for (const item of page.items) {
        if (pilih) next.set(item.id, keTerpilih(item));
        else next.delete(item.id);
      }
      return next;
    });
  const pilihSatu = (item: InternalPackageRecord, pilih: boolean) =>
    setTerpilih((prev) => {
      const next = new Map(prev);
      if (pilih) next.set(item.id, keTerpilih(item));
      else next.delete(item.id);
      return next;
    });
  const pilihSemuaHasilFilter = async () => {
    setMemilihSemua(true);
    try {
      const { items } = await browserPackagePromotionClient.maksTemanKandidat({
        q: filters.q || undefined,
        effectiveState: filters.effectiveState || undefined,
        shareable: filters.shareable || undefined,
        classTypeId: filters.classTypeId || undefined,
        branchId: filters.branchId || undefined,
      });
      setTerpilih(new Map(items.map((item) => [item.id, item])));
    } catch (error) {
      feedback.showAlert({
        tone: 'danger',
        title: t('Belum bisa memilih semua paket'),
        message: await promotionFailure(error, t('Daftar paket hasil filter belum dapat dimuat. Coba lagi.')),
      });
    } finally {
      setMemilihSemua(false);
    }
  };

  const duplicatePackage = (source: InternalPackageRecord) => {
    const today = new Date().toISOString().slice(0, 10);
    const effectiveUntil = source.effectiveUntil
      ? new Date(source.effectiveUntil).toISOString().slice(0, 10)
      : '';
    const branchIds =
      source.branchScopes && source.branchScopes.length > 0
        ? (source.branchScopes.map((s) => s.branchId || s.branch?.id).filter(Boolean) as string[])
        : source.branchId
          ? [source.branchId]
          : source.branch?.id
            ? [source.branch.id]
            : [];
    const classTypeIds =
      source.classTypeScopes && source.classTypeScopes.length > 0
        ? (source.classTypeScopes
            .map((s) => s.classTypeId || s.classType?.id)
            .filter(Boolean) as string[])
        : source.classTypeId
          ? [source.classTypeId]
          : source.classType?.id
            ? [source.classType.id]
            : [];

    setDuplicateTemplate({
      name: `${source.name} (Salinan)`,
      businessKey: `${source.businessKey}-copy`,
      sessionCount: source.sessionCount,
      durationDays: source.durationDays,
      priceRp: source.priceRp,
      effectiveFrom: today,
      effectiveUntil,
      isMultiBranch: Boolean(source.isMultiBranch),
      bawaTeman: Boolean(source.bawaTeman),
      maksTeman: jumlahTeman(source),
      perpanjanganMasaAktif: Boolean(source.perpanjanganMasaAktif),
      instruktur: instrukturKePilihan(source.allowedInstructors),
      isShareable: Boolean(source.isShareable),
      selectedBranches: branchIds,
      selectedClassTypes: classTypeIds,
      reason: t('Duplikasi dari paket {name}', { name: source.name }),
    });
    setCreateOpen(true);
  };

  const togglePackageState = async (item: InternalPackageRecord) => {
    const isActive = item.effectiveState === 'ACTIVE' || item.status === 'ACTIVE';
    if (isActive) {
      setLifecycle({ item, action: 'deactivate' });
      return;
    }
    const accepted = await feedback.confirm({
      tone: 'warning',
      title: t('Aktifkan kembali paket?'),
      message: t('Paket "{name}" akan kembali tersedia untuk dibeli pelanggan.', { name: item.name }),
      confirmLabel: t('Aktifkan kembali'),
    });
    if (!accepted) return;
    setBusy(true);
    try {
      await browserPackagePromotionClient.transitionPackage(item.id, 'reactivate', item.version);
      feedback.showToast({
        tone: 'success',
        title: t('Paket diaktifkan kembali'),
        message: t('Paket "{name}" berhasil diaktifkan kembali.', { name: item.name }),
      });
      await load();
    } catch (error) {
      feedback.showAlert({
        tone: 'danger',
        title: t('Gagal mengubah status paket'),
        message: await promotionFailure(error, t('Periksa koneksi atau versi paket, lalu coba kembali.')),
      });
    } finally {
      setBusy(false);
    }
  };

  const deletePackage = (item: InternalPackageRecord) => setLifecycle({ item, action: 'delete' });
  if (!session || session.status === 'loading') return <Skeleton label={t('Memuat paket')} />;
  if (!canRead)
    return (
      <AlertBanner
        tone="danger"
        title={t('Akses terbatas')}
        message={t('Anda tidak memiliki akses membaca paket dan promo.')}
      />
    );
  return (
    <section className="grid gap-5" aria-labelledby="packages-management-title">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-dd-line pb-5">
        <div>
          <p className="text-[13px] font-bold text-dd-forest">
            {t('Master data')}
          </p>
          <h1 id="packages-management-title" className="mt-1 text-3xl font-semibold">
            {t('Paket & promo harga')}
          </h1>
          <p className="mt-2 text-sm text-dd-muted">
            {t('Kelola paket aktif, revisi harga, histori periode, dan promo tanpa mengubah order lama.')}
          </p>
        </div>
        {canManage && (
          <Button
            leadingIcon={<Plus className="size-4" aria-hidden="true" />}
            onClick={() => {
              setDuplicateTemplate(null);
              setCreateOpen(true);
            }}
          >
            {t('Buat paket')}
          </Button>
        )}
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(Object.keys(stateLabels) as Array<keyof typeof stateLabels>).map((state) => (
          <button
            key={state}
            type="button"
            className="text-left"
            onClick={() => replaceFilter('state', filters.effectiveState === state ? '' : state)}
          >
            <StatCard
              label={t(stateLabels[state])}
              value={String((page.summary ?? {})[state] ?? 0)}
              tone={state === 'ACTIVE' ? 'success' : 'neutral'}
            />
          </button>
        ))}
      </div>
      <Panel className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[1fr_200px_200px_200px]">
        <SearchInput
          label={t('Cari paket')}
          value={filters.q}
          onChange={(event) => replaceFilter('q', event.target.value)}
          placeholder={t('Nama atau business key')}
        />
        <SelectInput
          label={t('Status efektif')}
          value={filters.effectiveState}
          onChange={(event) => replaceFilter('state', event.target.value)}
        >
          <option value="">{t('Semua status')}</option>
          {Object.entries(stateLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {t(label)}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          label={t('Tipe penggunaan')}
          value={filters.shareable}
          onChange={(event) => replaceFilter('shareable', event.target.value)}
        >
          <option value="">{t('Semua tipe')}</option>
          <option value="true">{t('Bisa Dipakai Bersama')}</option>
          <option value="false">{t('Biasa')}</option>
        </SelectInput>
        <SelectInput
          label={t('Tipe kelas')}
          value={filters.classTypeId}
          onChange={(event) => replaceFilter('classType', event.target.value)}
        >
          <option value="">{t('Semua tipe kelas')}</option>
          {classTypes.map((ct) => (
            <option key={ct.id} value={ct.id}>
              {ct.name}
            </option>
          ))}
        </SelectInput>
      </Panel>
      {canManage && semuaHalamanTerpilih && totalPackages > page.items.length && terpilih.size < totalPackages && (
        <div className="flex flex-wrap items-center gap-3 rounded-dd-md border border-dd-line bg-dd-surface-muted px-4 py-2 text-sm">
          <span>{t('{length} paket di halaman ini terpilih.', { length: page.items.length })}</span>
          <Button size="sm" variant="secondary" loading={memilihSemua} onClick={() => void pilihSemuaHasilFilter()}>
            {t('Pilih semua hasil filter ({totalPackages} paket)', { totalPackages })}
          </Button>
        </div>
      )}
      {error && <AlertBanner tone="danger" title={t('Paket tidak tersedia')} message={error} onDismiss={() => setError('')} />}
      {canManage && page.items.length > 0 && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-1 text-sm font-medium md:hidden">
          <input
            type="checkbox"
            className="accent-dd-forest size-5 cursor-pointer"
            checked={semuaHalamanTerpilih}
            onChange={(event) => pilihHalaman(event.target.checked)}
          />
          {t('Pilih semua di halaman ini')}
        </label>
      )}
      <Panel className="p-0">
        <DataTable
          items={page.items}
          loading={busy}
          rowNumberOffset={pageOffset(cursorHistory.length)}
          rowKey={(item) => item.id}
          onRowClick={(item) => router.push(`/workspace/packages/${item.id}`)}
          rowDescription={(item) => t('Buka detail {name}', { name: item.name })}
          emptyTitle={t('Paket tidak ditemukan')}
          emptyDescription={t('Ubah filter atau buat paket baru pada cabang yang sesuai.')}
          columns={[
            ...(canManage
              ? [
                  {
                    id: 'select',
                    className: 'w-12',
                    header: (
                      <label className="-m-2 inline-flex size-11 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          className="accent-dd-forest size-5 cursor-pointer"
                          aria-label={t('Pilih semua paket di halaman ini')}
                          checked={semuaHalamanTerpilih}
                          onChange={(event) => pilihHalaman(event.target.checked)}
                        />
                      </label>
                    ),
                    cell: (item: InternalPackageRecord) => (
                      <label
                        className="-m-2 inline-flex size-11 cursor-pointer items-center justify-center"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="accent-dd-forest size-5 cursor-pointer"
                          aria-label={t('Pilih {name}', { name: item.name })}
                          checked={terpilih.has(item.id)}
                          onChange={(event) => pilihSatu(item, event.target.checked)}
                        />
                      </label>
                    ),
                  },
                ]
              : []),
            {
              id: 'package',
              header: t('Paket'),
              cell: (item) => (
                <div>
                  <div className="flex items-center gap-1.5">
                    <strong>{item.name}</strong>
                    {item.isShareable && <Badge tone="success">{t('Duet / Family')}</Badge>}
                    {item.perpanjanganMasaAktif && <Badge tone="warning">{t('Perpanjangan masa aktif')}</Badge>}
                    {(item.allowedInstructors?.length ?? 0) > 0 && <Badge tone="info">{t('Khusus instruktur')}</Badge>}
                  </div>
                  {(item.allowedInstructors?.length ?? 0) > 0 && (
                    <p className="text-xs text-dd-muted">
                      {t('Hanya kelas {nama}', { nama: item.allowedInstructors!.map((i) => i.displayName).join(', ') })}
                    </p>
                  )}
                  <p className="text-xs text-dd-muted">
                    {item.perpanjanganMasaAktif
                      ? t('Tanpa sesi · tambah masa aktif {nilai} hari', { nilai: item.durationDays > 0 ? item.durationDays : 30 })
                      : t('{sessionCount} sesi · {durationDays} hari', { sessionCount: item.sessionCount, durationDays: item.durationDays })}
                  </p>
                </div>
              ),
            },
            {
              id: 'branch',
              header: t('Cakupan Studio/Cabang'),
              cell: (item) => (
                <div>
                  {item.isMultiBranch ? (
                    <Badge tone="success">{t('Semua Cabang (Multi-Branch)')}</Badge>
                  ) : (
                    <Badge tone="neutral">
                      {(item.branch?.name ??
                        item.branchScopes
                          ?.map((scope) => scope.branch?.name ?? scope.branchId.slice(0, 8))
                          .join(', ')) || t('Single-Branch')}
                    </Badge>
                  )}
                </div>
              ),
            },
            {
              id: 'price',
              header: t('Harga normal'),
              cell: (item) => (
                <div className="flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
                  <span>{formatRupiah(item.priceRp)}</span>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('Ubah harga {name}', { name: item.name })}
                      leadingIcon={<Pencil className="size-4" aria-hidden="true" />}
                      onClick={() => setPricingPackage(item)}
                    >
                      {t('Ubah')}
                    </Button>
                  )}
                </div>
              ),
            },
            {
              id: 'period',
              header: t('Periode'),
              cell: (item) => (
                <span className="text-xs">
                  {new Date(item.effectiveFrom).toLocaleDateString(localeIntl(bahasa))} –{' '}
                  {item.effectiveUntil
                    ? new Date(item.effectiveUntil).toLocaleDateString(localeIntl(bahasa))
                    : t('tanpa batas')}
                </span>
              ),
            },
            {
              id: 'status',
              header: t('Status'),
              cell: (item) => (
                <div className="flex flex-wrap gap-1">
                  <Badge tone={isLiveOrActiveState(item.effectiveState) ? 'success' : 'neutral'}>
                    {packageStateLabel(item.effectiveState)}
                  </Badge>
                  {item.livePromotion && <Badge tone="warning">{t('Promo live')}</Badge>}
                  {jumlahTeman(item) > 0 && (
                    <Badge tone="neutral">
                      {jumlahTeman(item) === 1 ? t('Bawa teman') : t('Bawa {item} teman', { item: jumlahTeman(item) })}
                    </Badge>
                  )}
                </div>
              ),
            },
            {
              id: 'action',
              header: t('Tindakan'),
              className: 'whitespace-nowrap',
              cell: (item) => {
                const isActive = item.effectiveState === 'ACTIVE' || item.status === 'ACTIVE';
                return (
                  <div
                    className="flex items-center gap-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => router.push(`/workspace/packages/${item.id}`)}
                    >
                      {t('Lihat detail')}
                    </Button>
                    {canManage && (
                      <TableActionMenu
                        label={t('Pilihan tindakan untuk {name}', { name: item.name })}
                        items={[
                          {
                            id: 'edit',
                            label: t('Edit paket'),
                            icon: <Pencil className="size-4" />,
                            onClick: () => setEditingPackage(item),
                          },
                          {
                            id: 'duplicate',
                            label: t('Duplikasi konfigurasi'),
                            icon: <Copy className="size-4" />,
                            onClick: () => duplicatePackage(item),
                          },
                          {
                            id: 'toggle',
                            label: isActive ? t('Nonaktifkan') : t('Aktifkan kembali'),
                            tone: isActive ? 'warning' : 'success',
                            disabled: busy,
                            onClick: () => void togglePackageState(item),
                          },
                          {
                            id: 'delete',
                            label: t('Hapus paket'),
                            icon: <Trash2 className="size-4" />,
                            tone: 'danger',
                            disabled: busy,
                            divider: true,
                            onClick: () => deletePackage(item),
                          },
                        ]}
                      />
                    )}
                  </div>
                );
              },
            },
          ]}
          mobileCard={(item) => {
            const isActive = item.effectiveState === 'ACTIVE' || item.status === 'ACTIVE';
            return (
              <div className="grid gap-2">
                <div className="flex items-start justify-between gap-2">
                  {canManage && (
                    <label
                      className="-m-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        className="accent-dd-forest size-5 cursor-pointer"
                        aria-label={t('Pilih {name}', { name: item.name })}
                        checked={terpilih.has(item.id)}
                        onChange={(event) => pilihSatu(item, event.target.checked)}
                      />
                    </label>
                  )}
                  <div className="min-w-0 flex-1">
                    <strong>{item.name}</strong>
                    {item.isShareable && (
                      <div className="mt-0.5">
                        <Badge tone="success">{t('Duet / Family')}</Badge>
                      </div>
                    )}
                  </div>
                  <Badge tone={isLiveOrActiveState(item.effectiveState) ? 'success' : 'neutral'}>
                    {packageStateLabel(item.effectiveState)}
                  </Badge>
                </div>
                <div>
                  {item.isMultiBranch ? (
                    <Badge tone="success">{t('Semua Cabang (Multi-Branch)')}</Badge>
                  ) : (
                    <span className="text-sm text-dd-muted">
                      {item.branch?.name ||
                        item.branchScopes
                          ?.map((scope) => scope.branch?.name)
                          .filter(Boolean)
                          .join(', ') || t('Single-Branch')}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-semibold">{formatRupiah(item.priceRp)}</span>
                  <div
                    className="flex items-center gap-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {canManage && (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={t('Ubah harga {name}', { name: item.name })}
                        onClick={() => setPricingPackage(item)}
                      >
                        {t('Ubah harga')}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => router.push(`/workspace/packages/${item.id}`)}
                    >
                      {t('Detail')}
                    </Button>
                    {canManage && (
                      <TableActionMenu
                        label={t('Pilihan tindakan untuk {name}', { name: item.name })}
                        items={[
                          {
                            id: 'edit',
                            label: t('Edit paket'),
                            icon: <Pencil className="size-4" />,
                            onClick: () => setEditingPackage(item),
                          },
                          {
                            id: 'duplicate',
                            label: t('Duplikasi konfigurasi'),
                            icon: <Copy className="size-4" />,
                            onClick: () => duplicatePackage(item),
                          },
                          {
                            id: 'toggle',
                            label: isActive ? t('Nonaktifkan') : t('Aktifkan kembali'),
                            tone: isActive ? 'warning' : 'success',
                            disabled: busy,
                            onClick: () => void togglePackageState(item),
                          },
                          {
                            id: 'delete',
                            label: t('Hapus paket'),
                            icon: <Trash2 className="size-4" />,
                            tone: 'danger',
                            disabled: busy,
                            divider: true,
                            onClick: () => deletePackage(item),
                          },
                        ]}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          }}
        />
      </Panel>
      <Pagination
        currentPage={cursorHistory.length + 1}
        totalPages={Math.ceil(totalPackages / ADMIN_PAGE_SIZE) || 1}
        totalItems={totalPackages}
        pageSize={ADMIN_PAGE_SIZE}
        hasPrevious={cursorHistory.length > 0}
        hasNext={Boolean(page.page.nextCursor)}
        totalLabel={t('{jumlah} dari {total} paket', { jumlah: page.items.length.toLocaleString('id-ID'), total: totalPackages.toLocaleString('id-ID') })}
        onPrevious={() => movePage('previous')}
        onNext={() => movePage('next')}
      />
      <Drawer
        open={createOpen}
        className="max-w-2xl"
        title={duplicateTemplate ? t('Duplikasi paket') : t('Buat paket')}
        description={
          duplicateTemplate
            ? t('Duplikasi konfigurasi dari "{nilai}". Sesuaikan parameter lalu simpan sebagai paket baru.', { nilai: duplicateTemplate.name?.replace(' (Salinan)', '') ?? '' })
            : t('Paket adalah katalog global dengan cakupan Studio/Cabang dan tipe kelas yang eksplisit.')
        }
        busy={busy}
        dirty={createDirty}
        onDirtyClose={confirmDiscardCreate}
        onClose={() => {
          setCreateDirty(false);
          setCreateOpen(false);
          setDuplicateTemplate(null);
        }}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => void closeCreate()} disabled={busy}>
              {t('Batal')}
            </Button>
            <Button type="submit" form="package-create-form" loading={busy}>
              {duplicateTemplate ? t('Simpan duplikasi paket') : t('Simpan paket')}
            </Button>
          </div>
        }
      >
        <PackageCreateForm
          key={
            duplicateTemplate
              ? `${duplicateTemplate.businessKey}-${duplicateTemplate.name}`
              : 'new-package'
          }
          branches={session.session?.branches ?? []}
          classTypes={classTypes}
          initialValues={duplicateTemplate}
          onDirty={() => setCreateDirty(true)}
          onSubmit={async (command) => {
            const isDuplicate = Boolean(duplicateTemplate);
            const accepted = await feedback.confirm({
              tone: 'warning',
              title: isDuplicate ? t('Buat paket hasil duplikasi?') : t('Buat paket baru?'),
              message: isDuplicate
                ? t('Paket baru hasil duplikasi akan tersimpan sebagai konfigurasi aktif pada periode yang dipilih.')
                : t('Paket akan tersimpan sebagai konfigurasi aktif pada periode yang dipilih.'),
              confirmLabel: isDuplicate ? t('Duplikasi paket') : t('Buat paket'),
            });
            if (!accepted) return;
            setBusy(true);
            try {
              const created = await browserPackagePromotionClient.createPackage(command);
              setCreateDirty(false);
              setCreateOpen(false);
              setDuplicateTemplate(null);
              feedback.showToast({
                tone: 'success',
                title: isDuplicate ? t('Paket berhasil diduplikasi') : t('Paket dibuat'),
                message: t('{name} berhasil ditambahkan.', { name: created.name }),
              });
              router.push(`/workspace/packages/${created.id}`);
            } catch (error) {
              const message = await promotionFailure(
                error,
                t('Gagal membuat paket. Periksa kelengkapan data, koneksi, atau wewenang akun lalu coba kembali.'),
              );
              feedback.showAlert({
                tone: 'danger',
                title: isDuplicate ? t('Duplikasi paket belum berhasil') : t('Paket belum dibuat'),
                message,
              });
            } finally {
              setBusy(false);
            }
          }}
        />
      </Drawer>

      <BarAksiMassal
        jumlah={canManage ? terpilih.size : 0}
        onUbah={() => setMassalOpen(true)}
        onBatal={() => setTerpilih(new Map())}
      />
      <DialogMaksTemanMassal
        open={massalOpen}
        paket={[...terpilih.values()]}
        onClose={() => setMassalOpen(false)}
        onKeluarkan={(ids) =>
          setTerpilih((prev) => {
            const next = new Map(prev);
            for (const id of ids) next.delete(id);
            return next;
          })
        }
        onSaved={async (jumlah) => {
          setMassalOpen(false);
          setTerpilih(new Map());
          feedback.showToast({
            tone: 'success',
            title: t('Maksimal teman tersimpan'),
            message: t('{jumlah} paket diperbarui. Booking berikutnya langsung memakai angka baru.', { jumlah }),
          });
          await load();
        }}
      />
      <UbahHargaModal pkg={pricingPackage} onClose={() => setPricingPackage(null)} onSaved={load} />
      <EditPackageModal
        pkg={editingPackage}
        open={Boolean(editingPackage)}
        onClose={() => setEditingPackage(null)}
        onSaved={load}
      />
      <LifecycleDialog
        request={
          lifecycle
            ? { kind: 'package', id: lifecycle.item.id, name: lifecycle.item.name, action: lifecycle.action }
            : null
        }
        deactivate={(reason) =>
          browserPackagePromotionClient.transitionPackage(
            lifecycle!.item.id,
            'deactivate',
            lifecycle!.item.version,
            reason,
          )
        }
        onClose={() => setLifecycle(null)}
        onDone={async (message) => {
          setLifecycle(null);
          feedback.showToast({ tone: 'success', title: t('Paket diperbarui'), message });
          await load();
        }}
      />
    </section>
  );
}

function PackageCreateForm({
  branches,
  classTypes,
  initialValues,
  onDirty,
  onSubmit,
}: {
  branches: Array<{ id: string; name: string }>;
  classTypes: Array<{
    id: string;
    name: string;
    branchScopes: Array<{ branchId: string; active: boolean }>;
  }>;
  initialValues?: PackageFormValues | null;
  onDirty(): void;
  onSubmit(command: Record<string, unknown>): Promise<void>;
}) {
  const { t } = useBahasa();
  const [isMultiBranch, setIsMultiBranch] = useState(
    initialValues?.isMultiBranch !== undefined ? initialValues.isMultiBranch : true,
  );
  const [isShareable, setIsShareable] = useState(
    initialValues?.isShareable !== undefined ? initialValues.isShareable : false,
  );
  const [perpanjangan, setPerpanjangan] = useState(Boolean(initialValues?.perpanjanganMasaAktif));
  const [selectedBranches, setSelectedBranches] = useState<string[]>(
    initialValues?.selectedBranches ?? [],
  );
  const [selectedClassTypes, setSelectedClassTypes] = useState<string[]>(
    initialValues?.selectedClassTypes ?? [],
  );
  const [businessKey, setBusinessKey] = useState(initialValues?.businessKey ?? '');
  const [instruktur, setInstruktur] = useState<SearchSelectOption[]>(initialValues?.instruktur ?? []);

  useEffect(() => {
    if (initialValues?.businessKey !== undefined) {
      setBusinessKey(initialValues.businessKey);
    }
  }, [initialValues?.businessKey]);

  const generateBusinessKey = () => {
    const monthYear = new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit' })
      .format(new Date())
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const generated = `PKG-${monthYear}-${rand}`;
    setBusinessKey(generated);
    onDirty();
  };

  const availableClassTypes = isMultiBranch
    ? classTypes.filter((classType) =>
        classType.branchScopes?.some((scope) => scope.active),
      )
    : classTypes.filter((classType) =>
        selectedBranches.length > 0 &&
        selectedBranches.every((branchId) =>
          classType.branchScopes?.some((scope) => scope.branchId === branchId && scope.active),
        ),
      );

  return (
    <form
      id="package-create-form"
      className="grid gap-4"
      onChange={onDirty}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const branchIds = isMultiBranch
          ? branches.map((b) => b.id)
          : selectedBranches;
        const branchId = isMultiBranch ? null : (selectedBranches[0] || null);

        void onSubmit({
          isMultiBranch,
          isShareable,
          branchIds,
          branchId,
          classTypeIds: selectedClassTypes,
          businessKey: String(data.get('businessKey') || businessKey),
          name: String(data.get('name')),
          sessionCount: Number(data.get('sessionCount')),
          durationDays: Number(data.get('durationDays')),
          priceRp: Number(data.get('priceRp')),
          effectiveFrom: String(data.get('effectiveFrom')),
          effectiveUntil: data.get('effectiveUntil') || null,
          maksTeman: Number(data.get('maksTeman') || 0),
          perpanjanganMasaAktif: perpanjangan,
          allowedInstructorIds: instruktur.map((i) => i.id),
          reason: String(data.get('reason')),
        });
      }}
    >
      {initialValues && (
        <div className="rounded-dd-sm border border-dd-forest/20 bg-dd-forest/5 p-3 text-xs text-dd-forest">
          <strong>{t('Mode Duplikasi:')}</strong>{' '}{t('Parameter konfigurasi disalin dari paket sebelumnya. Silakan sesuaikan Business Key, nama, masa berlaku, atau harga sebelum menyimpan.')}
        </div>
      )}
      <fieldset className="grid gap-3 rounded-dd-md border border-dd-line p-3">
        <legend className="px-1 text-sm font-semibold">{t('Tipe Akses Studio / Cabang')}</legend>
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="scopeRadio"
            checked={isMultiBranch}
            onChange={() => {
              setIsMultiBranch(true);
              setSelectedBranches([]);
            }}
            className="mt-1 accent-dd-forest cursor-pointer size-4 shrink-0"
          />
          <div>
            <span className="font-semibold text-dd-forest">{t('Semua Cabang (Multi-Branch)')}</span>
            <p className="text-xs text-dd-muted">
              {t('Member dapat booking dan latihan di seluruh studio/cabang Daily Dose Pilates.')}
            </p>
          </div>
        </label>

        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="scopeRadio"
            checked={!isMultiBranch}
            onChange={() => {
              setIsMultiBranch(false);
              if (branches[0] && selectedBranches.length === 0) {
                setSelectedBranches([branches[0].id]);
              }
            }}
            className="mt-1 accent-dd-forest cursor-pointer size-4 shrink-0"
          />
          <div>
            <span className="font-semibold text-dd-forest">{t('Cabang Tertentu (Single-Branch)')}</span>
            <p className="text-xs text-dd-muted">
              {t('Member hanya dapat booking dan latihan di cabang tertentu yang dipilih di bawah.')}
            </p>
          </div>
        </label>

        {!isMultiBranch && (
          <div className="mt-2 grid gap-2 border-t border-dd-line pt-2">
            <p className="text-[13px] font-bold text-dd-muted">{t('Pilih Cabang:')}</p>
            {branches.map((branch) => (
              <label className="flex items-center gap-2 text-sm cursor-pointer" key={branch.id}>
                <input
                  type="radio"
                  name="singleBranchSelect"
                  value={branch.id}
                  checked={selectedBranches[0] === branch.id}
                  onChange={() => setSelectedBranches([branch.id])}
                  className="accent-dd-forest cursor-pointer size-4"
                />
                {branch.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="grid gap-2 rounded-dd-md border border-dd-line p-3">
        <legend className="px-1 text-sm font-semibold">{t('Cakupan Tipe Kelas')}</legend>
        {!isMultiBranch && selectedBranches.length === 0 ? (
          <p className="text-sm text-dd-muted">{t('Pilih Studio/Cabang terlebih dahulu.')}</p>
        ) : availableClassTypes.length === 0 ? (
          <p className="text-sm text-dd-danger">
            {t('Tidak ada tipe kelas yang tersedia untuk studio terpilih.')}
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {availableClassTypes.map((item) => (
              <label className="flex items-center gap-2 text-sm cursor-pointer" key={item.id}>
                <input
                  type="checkbox"
                  name="classTypeIds"
                  value={item.id}
                  checked={selectedClassTypes.includes(item.id)}
                  required={!perpanjangan && selectedClassTypes.length === 0}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelectedClassTypes((current) =>
                      checked
                        ? [...new Set([...current, item.id])]
                        : current.filter((id) => id !== item.id),
                    );
                  }}
                  className="accent-dd-forest cursor-pointer size-4 rounded"
                />
                <span>{item.name}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2 rounded-dd-md border border-dd-line p-3">
        <legend className="px-1 text-sm font-semibold">{t('Tipe Penggunaan Paket')}</legend>
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            name="isShareable"
            checked={isShareable}
            onChange={(e) => setIsShareable(e.target.checked)}
            className="mt-1 accent-dd-forest cursor-pointer size-4 shrink-0 rounded"
          />
          <div>
            <span className="font-semibold text-dd-forest">{t('Bisa Dipakai Bersama (Family / Duet Package)')}</span>
            <p className="text-xs text-dd-muted">
              {t('Jika dicentang, pembeli paket dapat mendaftarkan teman atau anggota keluarga untuk ikut memakai sisa sesi dari paket ini.')}
            </p>
          </div>
        </label>
        <PerpanjanganCheckbox
          checked={perpanjangan}
          onChange={(checked) => {
            setPerpanjangan(checked);
            onDirty();
          }}
        />
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="input-businessKey" className="text-sm font-semibold text-dd-ink">
              {t('Business key')}
            </label>
            <button
              type="button"
              onClick={generateBusinessKey}
              className="inline-flex items-center gap-1 text-xs font-semibold text-dd-forest hover:text-dd-forest/80 cursor-pointer"
            >
              <Sparkles className="size-3" />
              <span>{t('Generate Otomatis')}</span>
            </button>
          </div>
          <TextInput
            id="input-businessKey"
            name="businessKey"
            placeholder={t('Contoh: PKG-10X-GROUP')}
            value={businessKey}
            onChange={(e) => {
              setBusinessKey(e.target.value);
              onDirty();
            }}
            maxLength={32}
            required
          />
        </div>
        <TextInput
          name="name"
          label={t('Nama paket')}
          placeholder={t('Contoh: 10 Sessions Starter')}
          defaultValue={initialValues?.name ?? ''}
          required
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {perpanjangan ? (
          <TextInput
            key="sessionCount-perpanjangan"
            name="sessionCount"
            label={t('Jumlah sesi')}
            type="number"
            value={0}
            readOnly
            description={t('Paket perpanjangan selalu 0 sesi.')}
          />
        ) : (
          <TextInput
            key="sessionCount-biasa"
            name="sessionCount"
            label={t('Jumlah sesi')}
            type="number"
            min={1}
            placeholder={t('Contoh: 10')}
            defaultValue={initialValues?.sessionCount || ''}
            required
          />
        )}
        <TextInput
          name="durationDays"
          label={t('Masa berlaku (hari)')}
          type="number"
          min={1}
          placeholder={t('Contoh: 60')}
          defaultValue={initialValues?.durationDays ?? ''}
          required
        />
        <TextInput
          name="priceRp"
          label={t('Harga normal')}
          type="number"
          min={1}
          placeholder={t('Contoh: 2500000')}
          defaultValue={initialValues?.priceRp ?? ''}
          required
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput
          name="effectiveFrom"
          label={t('Mulai berlaku')}
          type="date"
          defaultValue={initialValues?.effectiveFrom ?? ''}
          required
        />
        <TextInput
          name="effectiveUntil"
          label={t('Berakhir (opsional)')}
          type="date"
          defaultValue={initialValues?.effectiveUntil ?? ''}
        />
      </div>
      <MaksTemanInput defaultValue={initialValues ? jumlahTeman(initialValues) : 0} />
      <PilihInstrukturPaket
        value={instruktur}
        onChange={(next) => {
          setInstruktur(next);
          onDirty();
        }}
      />
      <TextInput
        name="reason"
        label={t('Alasan')}
        placeholder={t('Alasan pembuatan / audit log')}
        minLength={3}
        defaultValue={initialValues?.reason ?? ''}
        required
      />
    </form>
  );
}

/** Paket yang belum pernah dibeli dan belum berlaku boleh diubah harganya di tempat. */
export function bisaUbahKomersialDiTempat(pkg: InternalPackageRecord, now = Date.now()) {
  return (
    (pkg._count?.purchases ?? 0) === 0 &&
    (pkg._count?.customerPackages ?? 0) === 0 &&
    new Date(pkg.effectiveFrom).getTime() > now
  );
}

/**
 * Menyimpan perubahan paket. Harga/sesi/masa berlaku paket yang sudah berlaku atau sudah dibeli
 * dicatat sebagai revisi baru (mulai hari ini) supaya pembelian lama tidak berubah.
 */
export async function simpanPerubahanPaket(
  pkg: InternalPackageRecord,
  ubah: {
    name: string;
    sessionCount: number;
    durationDays: number;
    priceRp: number;
    effectiveUntil: string | null;
    maksTeman: number;
    isShareable: boolean;
    perpanjanganMasaAktif: boolean;
    /** undefined = daftar instruktur paket tidak diubah. */
    allowedInstructorIds?: string[];
    reason: string;
  },
) {
  const diTempat = bisaUbahKomersialDiTempat(pkg);
  const komersialBerubah =
    ubah.sessionCount !== pkg.sessionCount ||
    ubah.durationDays !== pkg.durationDays ||
    ubah.priceRp !== pkg.priceRp;
  if (komersialBerubah && !diTempat) {
    await browserPackagePromotionClient.revisePackage(pkg.id, {
      expectedVersion: pkg.version,
      ...ubah,
      effectiveFrom: new Date().toISOString().slice(0, 10),
    });
    return;
  }
  await browserPackagePromotionClient.updatePackage(pkg.id, {
    expectedVersion: pkg.version,
    name: ubah.name,
    isShareable: ubah.isShareable,
    effectiveUntil: ubah.effectiveUntil,
    ...(diTempat
      ? { sessionCount: ubah.sessionCount, durationDays: ubah.durationDays, priceRp: ubah.priceRp }
      : {}),
    maksTeman: ubah.maksTeman,
    perpanjanganMasaAktif: ubah.perpanjanganMasaAktif,
    ...(ubah.allowedInstructorIds ? { allowedInstructorIds: ubah.allowedInstructorIds } : {}),
    reason: ubah.reason,
  });
}

/** Alasan perubahan harga yang paling sering; tetap bisa ditulis sendiri. */
export const ALASAN_UBAH_HARGA = [
  'Penyesuaian harga berkala',
  'Koreksi salah input harga',
  'Menyamakan harga antarcabang',
] as const;

/**
 * Ubah harga dari baris daftar paket: satu isian harga dan alasan (chip atau tulis sendiri).
 * Isian lain paket tidak berubah. Alasan tetap wajib karena tercatat di audit (Rules 3.11).
 */
export function UbahHargaModal({
  pkg,
  onClose,
  onSaved,
}: {
  pkg: InternalPackageRecord | null;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [harga, setHarga] = useState('');
  const [alasan, setAlasan] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setHarga(pkg ? String(pkg.priceRp) : '');
    setAlasan('');
    setError('');
  }, [pkg]);

  if (!pkg) return null;
  const nilai = Number(harga.replace(/\D/g, ''));
  const siap = nilai > 0 && nilai !== pkg.priceRp && alasan.trim().length >= 3;

  const simpan = async () => {
    if (!siap) return;
    setBusy(true);
    setError('');
    try {
      await simpanPerubahanPaket(pkg, {
        name: pkg.name,
        sessionCount: pkg.sessionCount,
        durationDays: pkg.durationDays,
        priceRp: nilai,
        effectiveUntil: pkg.effectiveUntil ? pkg.effectiveUntil.slice(0, 10) : null,
        maksTeman: jumlahTeman(pkg),
        isShareable: Boolean(pkg.isShareable),
        perpanjanganMasaAktif: Boolean(pkg.perpanjanganMasaAktif),
        reason: alasan.trim(),
      });
      feedback.showToast({
        tone: 'success',
        title: t('Harga paket diperbarui'),
        message: t('{name} kini {harga}.', { name: pkg.name, harga: formatRupiah(nilai) }),
      });
      onClose();
      await onSaved();
    } catch (cause) {
      setError(await promotionFailure(cause, t('Harga belum tersimpan. Data mungkin berubah; muat ulang lalu coba lagi.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(pkg)}
      title={t('Ubah harga {name}', { name: pkg.name })}
      description={
        bisaUbahKomersialDiTempat(pkg)
          ? t('Paket belum berlaku, jadi harganya langsung diganti.')
          : t('Harga baru berlaku mulai hari ini sebagai revisi paket. Member yang sudah membeli tidak terpengaruh.')
      }
      busy={busy}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('Batal')}
          </Button>
          <Button loading={busy} disabled={!siap} onClick={() => void simpan()}>
            {t('Simpan harga')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3">
        {error && <AlertBanner tone="danger" title={t('Harga belum tersimpan')} message={error} onDismiss={() => setError('')} />}
        <TextInput
          label={t('Harga normal (Rp)')}
          inputMode="numeric"
          value={harga}
          onChange={(event) => setHarga(event.target.value)}
          description={t('Sekarang {priceRp}', { priceRp: formatRupiah(pkg.priceRp) })}
        />
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Pilihan cepat alasan')}>
          {ALASAN_UBAH_HARGA.map((teks) => (
            <button
              key={teks}
              type="button"
              aria-pressed={alasan === teks}
              onClick={() => setAlasan(teks)}
              className={`min-h-11 rounded-dd-md border px-3 text-left text-sm ${
                alasan === teks
                  ? 'border-dd-forest bg-dd-success-soft font-semibold text-dd-forest'
                  : 'border-dd-border-interactive bg-white text-dd-ink hover:border-dd-forest'
              }`}
            >
              {t(teks)}
            </button>
          ))}
        </div>
        <TextInput
          label={t('Alasan perubahan')}
          value={alasan}
          minLength={3}
          onChange={(event) => setAlasan(event.target.value)}
          description={t('Tercatat di riwayat harga paket.')}
        />
      </div>
    </Modal>
  );
}

export function EditPackageModal({
  pkg,
  open,
  onClose,
  onSaved,
}: {
  pkg: InternalPackageRecord | null;
  open: boolean;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [isShareable, setIsShareable] = useState(Boolean(pkg?.isShareable));
  const [perpanjangan, setPerpanjangan] = useState(Boolean(pkg?.perpanjanganMasaAktif));
  const [instruktur, setInstruktur] = useState<SearchSelectOption[]>(instrukturKePilihan(pkg?.allowedInstructors));

  useEffect(() => {
    if (pkg) {
      setIsShareable(Boolean(pkg.isShareable));
      setPerpanjangan(Boolean(pkg.perpanjanganMasaAktif));
      setInstruktur(instrukturKePilihan(pkg.allowedInstructors));
    }
  }, [pkg]);

  if (!pkg) return null;

  const canEditCommercialInPlace = bisaUbahKomersialDiTempat(pkg);

  const confirmDiscard = () =>
    feedback.confirm({
      tone: 'warning',
      title: t('Batalkan perubahan paket?'),
      message: t('Perubahan yang belum disimpan akan hilang.'),
      confirmLabel: t('Buang perubahan'),
    });

  const handleClose = async () => {
    if (!dirty || (await confirmDiscard())) {
      setDirty(false);
      setError('');
      onClose();
    }
  };

  return (
    <Drawer
      open={open}
      className="max-w-2xl"
      title={t('Ubah Paket: {name}', { name: pkg.name })}
      description={t('Perbarui informasi nama, masa berlaku, kuota sesi, atau harga paket.')}
      busy={busy}
      dirty={dirty}
      onDirtyClose={confirmDiscard}
      onClose={() => void handleClose()}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => void handleClose()} disabled={busy}>
            {t('Batal')}
          </Button>
          <Button type="submit" form="package-edit-form" loading={busy}>
            {t('Simpan perubahan')}
          </Button>
        </div>
      }
    >
      <form
        id="package-edit-form"
        className="grid gap-4"
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const name = String(data.get('name') || '').trim();
          const sessionCount = Number(data.get('sessionCount'));
          const durationDays = Number(data.get('durationDays'));
          const priceRp = Number(data.get('priceRp'));
          const effectiveUntil = data.get('effectiveUntil') ? String(data.get('effectiveUntil')) : null;
          const reason = String(data.get('reason') || '').trim();
          const maksTeman = Number(data.get('maksTeman') || 0);

          const commercialChanged =
            sessionCount !== pkg.sessionCount ||
            durationDays !== pkg.durationDays ||
            priceRp !== pkg.priceRp;

          const accepted = await feedback.confirm({
            tone: 'warning',
            title: t('Simpan perubahan paket?'),
            message:
              commercialChanged && !canEditCommercialInPlace
                ? t('Perubahan harga/sesi akan dicatat sebagai revisi paket baru secara otomatis. Order lama tidak terpengaruh.')
                : t('Perubahan metadata paket akan langsung disimpan pada katalog aktif.'),
            confirmLabel: t('Simpan perubahan'),
          });
          if (!accepted) return;

          setBusy(true);
          setError('');
          try {
            await simpanPerubahanPaket(pkg, {
              name,
              sessionCount,
              durationDays,
              priceRp,
              effectiveUntil,
              maksTeman,
              isShareable,
              perpanjanganMasaAktif: perpanjangan,
              allowedInstructorIds: instruktur.map((i) => i.id),
              reason,
            });
            feedback.showToast({
              tone: 'success',
              title: t('Paket diperbarui'),
              message: t('Perubahan paket {name} berhasil disimpan.', { name }),
            });
            setDirty(false);
            onClose();
            await onSaved();
          } catch (cause) {
            setError(
              await promotionFailure(
                cause,
                t('Gagal memperbarui paket. Data mungkin telah berubah atau input tidak valid.'),
              ),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {error && <AlertBanner tone="danger" title={t('Perubahan belum tersimpan')} message={error} onDismiss={() => setError('')} />}

        <div className="rounded-dd-md border border-dd-line bg-dd-surface-muted/50 p-3 text-xs text-dd-muted">
          {t('Business Key:')}
          <code className="font-mono font-semibold text-dd-ink">{pkg.businessKey}</code>{' '}{t('· Status:')}
          <strong className="font-semibold text-dd-forest">{packageStateLabel(pkg.effectiveState)}</strong>.
          {!canEditCommercialInPlace && (
            <p className="mt-1">
              {t('Catatan:')}
              {isLiveOrActiveState(pkg.effectiveState)
                ? t('Paket ini sudah aktif')
                : t('Paket ini sudah melewati tanggal mulai atau memiliki transaksi')}
              {t('. Jika mengubah harga, kuota sesi, atau masa berlaku, sistem akan mencatatnya sebagai')}
              <strong>{t('revisi baru')}</strong>{' '}{t('yang aman bagi member aktif.')}
            </p>
          )}
        </div>

        <fieldset className="grid gap-2 rounded-dd-md border border-dd-line p-3">
          <legend className="px-1 text-sm font-semibold">{t('Tipe Penggunaan Paket')}</legend>
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              name="isShareable"
              checked={isShareable}
              onChange={(e) => {
                setDirty(true);
                setIsShareable(e.target.checked);
              }}
              className="mt-1 accent-dd-forest cursor-pointer size-4 shrink-0 rounded"
            />
            <div>
              <span className="font-semibold text-dd-forest">{t('Bisa Dipakai Bersama (Family / Duet Package)')}</span>
              <p className="text-xs text-dd-muted">
                {t('Dapat didaftarkan anggota keluarga atau teman untuk memakai kuota sesi bersama.')}
              </p>
            </div>
          </label>
          <PerpanjanganCheckbox
            checked={perpanjangan}
            onChange={(checked) => {
              setDirty(true);
              setPerpanjangan(checked);
            }}
          />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            name="name"
            label={t('Nama paket')}
            defaultValue={pkg.name}
            required
          />
          <TextInput
            name="priceRp"
            label={t('Harga normal')}
            type="number"
            min={1}
            defaultValue={pkg.priceRp}
            required
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {perpanjangan ? (
            <TextInput
              key="sessionCount-perpanjangan"
              name="sessionCount"
              label={t('Jumlah sesi')}
              type="number"
              value={0}
              readOnly
              description={t('Paket perpanjangan selalu 0 sesi.')}
            />
          ) : (
            <TextInput
              key="sessionCount-biasa"
              name="sessionCount"
              label={t('Jumlah sesi')}
              type="number"
              min={1}
              defaultValue={pkg.sessionCount || ''}
              required
            />
          )}
          <TextInput
            name="durationDays"
            label={t('Masa berlaku (hari)')}
            type="number"
            min={1}
            defaultValue={pkg.durationDays}
            required
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            name="effectiveFrom"
            label={t('Mulai berlaku')}
            type="date"
            defaultValue={pkg.effectiveFrom.slice(0, 10)}
            disabled
          />
          <TextInput
            name="effectiveUntil"
            label={t('Berakhir (opsional)')}
            type="date"
            defaultValue={pkg.effectiveUntil ? pkg.effectiveUntil.slice(0, 10) : ''}
          />
        </div>

        <MaksTemanInput defaultValue={jumlahTeman(pkg)} />
        <PilihInstrukturPaket
          value={instruktur}
          onChange={(next) => {
            setInstruktur(next);
            setDirty(true);
          }}
        />
        <TextInput
          name="reason"
          label={t('Alasan perubahan (Audit Log)')}
          minLength={3}
          placeholder={t('Contoh: Pembaruan tarif sesi kuartal baru')}
          list="alasan-ubah-paket"
          required
        />
        <datalist id="alasan-ubah-paket">
          {ALASAN_UBAH_HARGA.map((teks) => (
            <option key={teks} value={teks} />
          ))}
        </datalist>
      </form>
    </Drawer>
  );
}

/** Centang jenis paket "Perpanjangan masa aktif" (dipakai form buat dan ubah paket). */
function PerpanjanganCheckbox({ checked, onChange }: { checked: boolean; onChange(checked: boolean): void }) {
  const { t } = useBahasa();
  return (
    <label className="flex min-h-[44px] items-start gap-2 text-sm cursor-pointer">
      <input
        type="checkbox"
        name="perpanjanganMasaAktif"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 accent-dd-forest cursor-pointer size-4 shrink-0 rounded"
      />
      <div>
        <span className="font-semibold text-dd-forest">{t('Perpanjangan masa aktif')}</span>
        <p className="text-xs text-dd-muted">
          {t('Paket tanpa sesi (jumlah sesi otomatis 0). Setelah lunas, masa aktif satu paket member yang masih aktif bertambah sebanyak')}{' '}<strong>{t('Masa berlaku')}</strong>{' '}{t('paket ini (misalnya 30 atau 60 hari; kosong berarti 30 hari), paling banyak 3 kali per paket. Pembeli memilih paket yang diperpanjang saat membeli.')}
        </p>
      </div>
    </label>
  );
}

/** Kursi teman per kelas sebuah paket; data lama hanya punya centang `bawaTeman` (= 1 teman). */
export function jumlahTeman(item: { bawaTeman?: boolean; maksTeman?: number }): number {
  if (typeof item.maksTeman === 'number') return item.maksTeman;
  return item.bawaTeman ? 1 : 0;
}

/** Isian jumlah teman per kelas; 0 berarti paket tidak boleh bawa teman. */
function MaksTemanInput({ defaultValue }: { defaultValue: number }) {
  const { t } = useBahasa();
  return (
    <TextInput
      name="maksTeman"
      label={t('Maksimal teman per kelas')}
      type="number"
      min={0}
      max={5}
      step={1}
      inputMode="numeric"
      defaultValue={String(defaultValue)}
      description={t('Isi 0 bila paket tidak boleh bawa teman. Isi 2 supaya pemilik paket bisa datang bertiga. Setiap kursi teman memakai 1 sesi paket ini dan bisa ditambahkan admin dari roster atau oleh member saat booking.')}
      required
    />
  );
}
