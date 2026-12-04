'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, UserRoundCheck } from 'lucide-react';
import {
  assignmentFailure,
  assignmentFailureDetail,
  browserAssignmentClient,
  type AssignmentClient,
  type AssignmentFailure,
  type AssignmentFilters,
  type AssignmentManagementItem,
  type AssignmentManagementSummary,
  type AssignmentStatus,
  type AssignmentType,
} from '@/api-clients/assignment-client';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { useActiveBranchState, useSessionContext } from '../session-context';
import { Button } from '../components/actions';
import { DestructiveDialog, Drawer, useOptionalAppFeedback } from '../components/app-feedback';
import {
  DataTable,
  FilterBar,
  Pagination,
  Panel,
  StatCard,
  Badge,
  AdminPageState,
} from '../components/admin/admin-ui';
import {
  AsyncSearchSelect,
  DateInput,
  SearchInput,
  SearchSelect,
  SelectInput,
  Textarea,
  TextInput,
} from '../components/forms';
import { pageOffset } from '../lib/pagination';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../lib/bahasa';

const emptySummary: AssignmentManagementSummary = { total: 0, active: 0, ended: 0 };

const failureCopy: Record<AssignmentFailure, string> = {
  EFFECTIVE_PERIOD_OVERLAP: 'Periode penugasan bertabrakan dengan penugasan yang sudah ada.',
  STALE_VERSION: 'Penugasan telah berubah. Muat ulang sebelum melanjutkan.',
  RESOURCE_NOT_FOUND: 'Penugasan tidak ditemukan atau berada di luar cakupan cabang Anda.',
  FORBIDDEN: 'Akun ini tidak memiliki izin untuk mengelola penugasan.',
  VALIDATION_ERROR: 'Periksa kembali pengguna, periode, dan alasan tindakan.',
  API_UNAVAILABLE: 'Layanan penugasan belum dapat dijangkau. Silakan coba kembali.',
};

const typeLabel: Record<AssignmentType, string> = {
  OWNER: 'Owner cabang',
  INSTRUCTOR: 'Instruktur',
};

export function AssignmentsView({
  client = browserAssignmentClient,
  branchOptions,
  activeBranchId,
  access,
}: {
  client?: AssignmentClient;
  branchOptions?: { id: string; code: string; name: string }[];
  activeBranchId?: string;
  access?: { canRead: boolean; canManage: boolean };
}) {
  const { t } = useBahasa();
  const [contextBranchId] = useActiveBranchState();
  const branchId = activeBranchId ?? contextBranchId;
  const sessionContext = useSessionContext();
  const feedback = useOptionalAppFeedback();
  const branches = branchOptions ?? sessionContext?.session?.branches ?? [];
  const canManage =
    access?.canManage ??
    (sessionContext?.status === 'authenticated' &&
      sessionContext.hasCapability('assignment:manage'));
  const canRead =
    access?.canRead ??
    (sessionContext?.status === 'authenticated' && sessionContext.hasCapability('assignment:read'));
  const [items, setItems] = useState<AssignmentManagementItem[]>([]);
  const [summary, setSummary] = useState(emptySummary);
  const [filters, setFilters] = useState<Omit<AssignmentFilters, 'branchId' | 'cursor'>>({});
  const [cursor, setCursor] = useState<string>();
  const [cursorHistory, setCursorHistory] = useState<(string | undefined)[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<AssignmentFailure>();
  const [failureDetail, setFailureDetail] = useState<string>();
  const [createOpen, setCreateOpen] = useState(false);
  const [ending, setEnding] = useState<AssignmentManagementItem>();
  const [selectedUser, setSelectedUser] = useState<{
    id: string;
    label: string;
    description?: string;
  }>();

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setFailure(undefined);
    setFailureDetail(undefined);
    try {
      const result = await client.list({ ...filters, branchId: branchId || undefined, cursor });
      setItems(result.items);
      setSummary(result.summary ?? emptySummary);
      setNextCursor(result.page?.nextCursor ?? null);
    } catch (error) {
      setFailure(assignmentFailure(error));
      setFailureDetail(assignmentFailureDetail(error));
    } finally {
      setLoading(false);
    }
  }, [branchId, canRead, client, cursor, filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), filters.q ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, filters.q]);

  const scopeLabel = branchId
    ? (branches.find((branch) => branch.id === branchId)?.name ?? t('Cabang aktif'))
    : t('Semua cabang yang diizinkan');

  const resetPage = (next: Omit<AssignmentFilters, 'branchId' | 'cursor'>) => {
    setFilters(next);
    setCursor(undefined);
    setCursorHistory([]);
  };

  const handleActionFailure = useCallback((error: unknown) => {
    const fail = assignmentFailure(error);
    const detail = assignmentFailureDetail(error);
    setFailure(fail);
    setFailureDetail(detail);
  }, []);

  const columns = useMemo(
    () => [
      {
        id: 'user',
        header: t('Pengguna'),
        cell: (item: AssignmentManagementItem) => (
          <div>
            <strong className="block">{item.user.displayName}</strong>
            {item.user.phoneMasked && (
              <span className="text-xs text-dd-muted">{item.user.phoneMasked}</span>
            )}
          </div>
        ),
      },
      {
        id: 'branch',
        header: t('Cabang'),
        cell: (item: AssignmentManagementItem) => <span>{item.branch.name}</span>,
      },
      {
        id: 'type',
        header: t('Penugasan'),
        cell: (item: AssignmentManagementItem) => t(typeLabel[item.assignmentType]),
      },
      {
        id: 'period',
        header: t('Periode'),
        cell: (item: AssignmentManagementItem) => (
          <span className="whitespace-nowrap">
            {formatAssignmentDate(item.activeFrom)} –{' '}
            {item.activeUntil ? formatAssignmentDate(item.activeUntil) : t('Tanpa akhir')}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('Status'),
        cell: (item: AssignmentManagementItem) => (
          <Badge tone={item.status === 'ACTIVE' ? 'success' : 'neutral'}>
            {item.status === 'ACTIVE' ? t('Aktif') : t('Berakhir')}
          </Badge>
        ),
      },
      {
        id: 'action',
        header: <span className="sr-only">{t('Tindakan')}</span>,
        className: 'text-right',
        cell: (item: AssignmentManagementItem) =>
          item.status === 'ACTIVE' && canManage ? (
            <Button
              type="button"
              variant="ghost"
              onClick={(event) => {
                event.stopPropagation();
                setEnding(item);
              }}
            >{t('Akhiri')}</Button>
          ) : null,
      },
    ],
    [canManage, t],
  );

  if (sessionContext && sessionContext.status === 'loading')
    return (
      <AdminPageState
        kind="error"
        title={t('Memuat konteks akses')}
        description={t('Izin dan cakupan cabang sedang diperiksa.')}
      />
    );
  if (!canRead) return <AdminPageState kind="forbidden" />;

  return (
    <div className="grid gap-5">
      <AdminPageHeader
        title={t('Penugasan')}
        titleId="assignment-title"
        description={t('Kelola periode Owner dan Instruktur. Pembacaan dan pembuatan penugasan dapat dilakukan untuk cabang spesifik secara mandiri atau mengikuti filter topbar.')}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              leadingIcon={<RefreshCw className="size-4" aria-hidden="true" />}
              onClick={() => void load()}
              disabled={loading}
            >{t('Segarkan')}</Button>
            <Button
              type="button"
              leadingIcon={<Plus className="size-4" aria-hidden="true" />}
              onClick={() => setCreateOpen(true)}
              disabled={!canManage || (!branchId && branches.length === 0)}
              title={!canManage ? t('Akun ini tidak memiliki izin untuk mengelola penugasan') : undefined}
            >{t('Buat penugasan')}</Button>
          </>
        }
      />

      {!branchId && canManage && (
        <Panel className="border-dd-brass/40 bg-dd-brass-soft/35 p-4 text-sm text-dd-warning">{t('Mode semua cabang menampilkan data seluruh lokasi. Untuk membuat penugasan baru, klik \'Buat penugasan\' dan tentukan cabang target langsung di dalam formulir.')}</Panel>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label={t('Total penugasan')} value={summary.total.toLocaleString('id-ID')} />
        <StatCard label={t('Aktif')} value={summary.active.toLocaleString('id-ID')} tone="success" />
        <StatCard label={t('Berakhir')} value={summary.ended.toLocaleString('id-ID')} />
      </div>

      <FilterBar>
        <SearchInput
          label={t('Cari pengguna atau cabang')}
          placeholder={t('Nama, telepon, atau cabang')}
          value={filters.q ?? ''}
          onChange={(event) => resetPage({ ...filters, q: event.target.value || undefined })}
          wrapperClassName="min-w-64 flex-1"
        />
        <SelectInput
          label={t('Tipe penugasan')}
          value={filters.type ?? ''}
          onChange={(event) =>
            resetPage({
              ...filters,
              type: (event.target.value || undefined) as AssignmentType | undefined,
            })
          }
          wrapperClassName="min-w-44"
        >
          <option value="">{t('Semua tipe')}</option>
          <option value="OWNER">{t('Owner cabang')}</option>
          <option value="INSTRUCTOR">{t('Instruktur')}</option>
        </SelectInput>
        <SelectInput
          label={t('Status')}
          value={filters.status ?? ''}
          onChange={(event) =>
            resetPage({
              ...filters,
              status: (event.target.value || undefined) as AssignmentStatus | undefined,
            })
          }
          wrapperClassName="min-w-40"
        >
          <option value="">{t('Semua status')}</option>
          <option value="ACTIVE">{t('Aktif')}</option>
          <option value="ENDED">{t('Berakhir')}</option>
        </SelectInput>
        {(filters.q || filters.type || filters.status) && (
          <Button type="button" variant="ghost" onClick={() => resetPage({})}>{t('Reset filter')}</Button>
        )}
      </FilterBar>

      {failure ? (
        <AdminPageState
          kind={
            failure === 'FORBIDDEN' ? 'forbidden' : failure === 'STALE_VERSION' ? 'stale' : 'error'
          }
          description={
            failureDetail ? `${t(failureCopy[failure])} (${failureDetail})` : t(failureCopy[failure])
          }
          action={<Button onClick={() => void load()}>{t('Coba lagi')}</Button>}
        />
      ) : (
        <>
          <DataTable
            rowNumberOffset={pageOffset(cursorHistory.length)}
            items={items}
            columns={columns}
            rowKey={(item) => item.id}
            loading={loading}
            emptyTitle={t('Belum ada penugasan')}
            emptyDescription={t('Tidak ada penugasan yang sesuai dengan cakupan dan filter saat ini.')}
            mobileCard={(item) => (
              <div className="grid gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <strong className="block">{item.user.displayName}</strong>
                    <span className="text-sm text-dd-muted">{item.branch.name}</span>
                  </div>
                  <Badge tone={item.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {item.status === 'ACTIVE' ? t('Aktif') : t('Berakhir')}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <span>
                    <span className="block text-xs text-dd-muted">{t('Tipe')}</span>
                    {t(typeLabel[item.assignmentType])}
                  </span>
                  <span>
                    <span className="block text-xs text-dd-muted">{t('Periode')}</span>
                    {formatAssignmentDate(item.activeFrom)} –{' '}
                    {item.activeUntil ? formatAssignmentDate(item.activeUntil) : t('Tanpa akhir')}
                  </span>
                </div>
                {item.status === 'ACTIVE' && canManage && (
                  <Button type="button" variant="secondary" onClick={() => setEnding(item)}>{t('Akhiri penugasan')}</Button>
                )}
              </div>
            )}
          />
          <Pagination
            hasPrevious={cursorHistory.length > 0}
            hasNext={Boolean(nextCursor)}
            totalLabel={t('{n} penugasan', { n: summary.total.toLocaleString('id-ID') })}
            currentPage={cursorHistory.length + 1}
            onPrevious={() => {
              const previous = cursorHistory.at(-1);
              setCursorHistory((current) => current.slice(0, -1));
              setCursor(previous);
            }}
            onNext={() => {
              if (!nextCursor) return;
              setCursorHistory((current) => [...current, cursor]);
              setCursor(nextCursor);
            }}
          />
        </>
      )}

      <CreateAssignmentDrawer
        open={createOpen}
        branchId={branchId}
        branchName={scopeLabel}
        branches={branches}
        client={client}
        selectedUser={selectedUser}
        onSelectedUser={setSelectedUser}
        onClose={() => {
          setCreateOpen(false);
          setSelectedUser(undefined);
        }}
        onCreated={async () => {
          setCreateOpen(false);
          setSelectedUser(undefined);
          feedback?.showToast({
            tone: 'success',
            title: t('Penugasan dibuat'),
            message: t('Penugasan baru telah dicatat dan diaudit.'),
          });
          await load();
        }}
        onFailure={handleActionFailure}
      />

      <EndAssignmentDialog
        item={ending}
        client={client}
        feedback={feedback}
        onClose={() => setEnding(undefined)}
        onEnded={async () => {
          setEnding(undefined);
          feedback?.showToast({
            tone: 'success',
            title: t('Penugasan diakhiri'),
            message: t('Perubahan periode telah dicatat dalam audit.'),
          });
          await load();
        }}
        onFailure={handleActionFailure}
      />
    </div>
  );
}

function CreateAssignmentDrawer({
  open,
  branchId,
  branchName,
  branches = [],
  client,
  selectedUser,
  onSelectedUser,
  onClose,
  onCreated,
  onFailure,
}: {
  open: boolean;
  branchId?: string;
  branchName: string;
  branches?: { id: string; code: string; name: string }[];
  client: AssignmentClient;
  selectedUser?: { id: string; label: string; description?: string };
  onSelectedUser(value?: { id: string; label: string; description?: string }): void;
  onClose(): void;
  onCreated(): Promise<void>;
  onFailure(error: unknown): void;
}) {
  const { t } = useBahasa();
  const feedback = useOptionalAppFeedback();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    branchId || branches[0]?.id || '',
  );

  useEffect(() => {
    if (open) {
      setSelectedBranchId(branchId || branches[0]?.id || '');
    }
  }, [open, branchId, branches]);

  const effectiveBranchId = selectedBranchId || branchId || '';
  const targetBranch = branches.find((b) => b.id === effectiveBranchId);
  const targetBranchName = targetBranch?.name ?? branchName;

  const hasChanges = dirty || Boolean(selectedUser);
  const confirmDiscard = () =>
    feedback?.confirm({
      tone: 'warning',
      title: t('Batalkan penugasan?'),
      message: t('Pengguna dan periode yang dipilih akan dikosongkan.'),
      confirmLabel: t('Buang input'),
    }) ?? Promise.resolve(true);
  const cancel = async () => {
    if (!hasChanges || (await confirmDiscard())) {
      setDirty(false);
      onSelectedUser(undefined);
      onClose();
    }
  };
  const lookup = useCallback(
    async (query: string) =>
      (await client.listUsers(effectiveBranchId || undefined, query)).map((user) => ({
        id: user.id,
        label: user.displayName,
        description: user.phoneMasked ?? undefined,
      })),
    [client, effectiveBranchId],
  );
  return (
    <Drawer
      open={open}
      title={t('Buat penugasan')}
      busy={busy}
      dirty={hasChanges}
      onDirtyClose={confirmDiscard}
      onClose={() => {
        setDirty(false);
        onSelectedUser(undefined);
        onClose();
      }}
      footer={
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void cancel()}>{t('Batal')}</Button>
          <Button
            type="submit"
            form="assignment-create-form"
            loading={busy}
            leadingIcon={<UserRoundCheck className="size-4" aria-hidden="true" />}
            disabled={!selectedUser || !effectiveBranchId}
          >{t('Buat penugasan')}</Button>
        </div>
      }
    >
      <form
        id="assignment-create-form"
        className="grid gap-4"
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!selectedUser || !effectiveBranchId) return;
          const data = new FormData(event.currentTarget);
          const assignmentType = String(data.get('assignmentType')) as AssignmentType;
          const confirmed =
            (await feedback?.confirm({
              title: t('Buat penugasan?'),
              message: t('{nama} akan memperoleh penugasan {tipe} pada {cabang}.', { nama: selectedUser.label, tipe: t(typeLabel[assignmentType]), cabang: targetBranchName }),
              confirmLabel: t('Buat penugasan'),
            })) ?? true;
          if (!confirmed) return;
          setBusy(true);
          try {
            await client.create({
              userId: selectedUser.id,
              branchId: effectiveBranchId,
              assignmentType,
              activeFrom: String(data.get('activeFrom')),
              activeUntil: String(data.get('activeUntil')) || null,
              reason: String(data.get('reason')),
            });
            setDirty(false);
            onSelectedUser(undefined);
            await onCreated();
          } catch (error) {
            onFailure(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {branches.length > 0 ? (
          <SearchSelect
            label={t('Cabang Penugasan')}
            name="branchId"
            required
            clearable={false}
            value={effectiveBranchId}
            placeholder={t('Pilih cabang penugasan')}
            options={branches.map((b) => ({
              id: b.id,
              label: b.name,
              description: b.code,
            }))}
            onChange={(val) => {
              setSelectedBranchId(val);
              setDirty(true);
            }}
          />
        ) : (
          <Panel className="bg-dd-surface-muted p-4 text-sm text-dd-muted">{t('Cakupan cabang:')}{' '}<strong className="text-dd-ink">{targetBranchName}</strong>
          </Panel>
        )}
        <AsyncSearchSelect
          label={t('Pengguna')}
          value={selectedUser?.id ?? ''}
          selectedOption={selectedUser}
          loadOptions={lookup}
          onChange={(_id, option) => onSelectedUser(option)}
          placeholder={t('Ketik minimal 2 karakter')}
        />
        <SelectInput label={t('Tipe penugasan')} name="assignmentType" defaultValue="INSTRUCTOR">
          <option value="INSTRUCTOR">{t('Instruktur')}</option>
          <option value="OWNER">{t('Owner cabang')}</option>
        </SelectInput>
        <DateInput label={t('Aktif mulai')} name="activeFrom" required />
        <DateInput
          label={t('Aktif sampai')}
          description={t('Opsional. Tanggal akhir bersifat eksklusif.')}
          name="activeUntil"
        />
        <Textarea label={t('Alasan')} name="reason" minLength={3} maxLength={500} required />
      </form>
    </Drawer>
  );
}

function EndAssignmentDialog({
  item,
  client,
  feedback,
  onClose,
  onEnded,
  onFailure,
}: {
  item?: AssignmentManagementItem;
  client: AssignmentClient;
  feedback: ReturnType<typeof useOptionalAppFeedback>;
  onClose(): void;
  onEnded(): Promise<void>;
  onFailure(error: unknown): void;
}) {
  const { t } = useBahasa();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) {
      setDialogError(null);
      setDirty(false);
    }
  }, [item]);

  const confirmDiscard = () =>
    feedback?.confirm({
      tone: 'warning',
      title: t('Batalkan akhir penugasan?'),
      message: t('Waktu efektif dan alasan yang belum diproses akan hilang.'),
      confirmLabel: t('Buang perubahan'),
    }) ?? Promise.resolve(true);
  const cancel = async () => {
    if (!dirty || (await confirmDiscard())) {
      setDirty(false);
      setDialogError(null);
      onClose();
    }
  };
  return (
    <DestructiveDialog
      open={Boolean(item)}
      title={t('Akhiri penugasan')}
      impact={t('Akses {tipe} berhenti pada awal tanggal efektif.', { tipe: item ? t(typeLabel[item.assignmentType]) : '' })}
      scope={item?.branch.name}
      busy={busy}
      dirty={dirty}
      onDirtyClose={confirmDiscard}
      onClose={() => {
        setDirty(false);
        setDialogError(null);
        onClose();
      }}
      footer={
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void cancel()}>{t('Batal')}</Button>
          <Button type="submit" form="assignment-end-form" variant="danger" loading={busy}>{t('Akhiri penugasan')}</Button>
        </div>
      }
    >
      <form
        id="assignment-end-form"
        className="grid gap-4"
        onChange={() => {
          setDirty(true);
          setDialogError(null);
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!item) return;
          const data = new FormData(event.currentTarget);
          const rawReason = String(data.get('reason') ?? '');
          const trimmedReason = rawReason.trim();

          if (trimmedReason.length < 3) {
            setDialogError(t('Alasan pengakhiran penugasan wajib diisi minimal 3 karakter (tidak boleh hanya spasi).'));
            return;
          }

          const confirmed =
            (await feedback?.confirm({
              tone: 'danger',
              title: t('Konfirmasi akhir penugasan'),
              message: t('Penugasan {nama} pada {cabang} akan diakhiri dan dicatat dalam audit.', { nama: item.user.displayName, cabang: item.branch.name }),
              confirmLabel: t('Akhiri penugasan'),
            })) ?? true;
          if (!confirmed) return;
          setBusy(true);
          setDialogError(null);
          try {
            await client.end(
              item.id,
              String(data.get('effectiveAt')),
              item.version,
              trimmedReason,
            );
            setDirty(false);
            setDialogError(null);
            await onEnded();
          } catch (error) {
            const detail = assignmentFailureDetail(error);
            setDialogError(detail ?? t('Gagal mengakhiri penugasan. Periksa kembali alasan dan periode tindakan.'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {dialogError && (
          <div className="rounded-dd-md border border-dd-danger/30 bg-dd-danger/10 p-3 text-sm text-dd-danger font-medium" role="alert">
            {dialogError}
          </div>
        )}
        <TextInput label={t('Efektif berakhir')} name="effectiveAt" type="datetime-local" required />
        <Textarea 
          label={t('Alasan')} 
          name="reason" 
          minLength={3} 
          maxLength={500} 
          required 
          placeholder={t('Tuliskan alasan pengakhiran penugasan secara jelas...')}
        />
      </form>
    </DestructiveDialog>
  );
}

export function formatAssignmentDate(value?: string | null) {
  if (!value) return tr('Tanggal tidak tersedia');
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/u.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return tr('Tanggal tidak tersedia');
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}
