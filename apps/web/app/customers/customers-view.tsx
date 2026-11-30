'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Button, ButtonLink } from '../components/actions';
import { SearchInput, SearchSelect, SelectInput, TextInput } from '../components/forms';
import { DataTable, Pagination, TableActionMenu } from '../components/admin/admin-ui';
import { Drawer, Modal, useOptionalAppFeedback } from '../components/app-feedback';
import { Feedback, StatusBadge } from '../ui';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { useSessionContext } from '../session-context';
import { customerClient, type CustomerSummary } from './customer-client';
import { ADMIN_PAGE_SIZE, pageOffset } from '../lib/pagination';
import { statusLabel } from '../lib/status-labels';
import { AssistedSaleDrawer } from '../purchases/assisted-sale-drawer';
import { CustomerEditDrawer } from './customer-edit-drawer';
import { setSessionHint } from '../api-clients/session-client';
import { Edit3, Eye, EyeOff, KeyRound, LogIn, RefreshCw, ShoppingCart } from 'lucide-react';
import { useBahasa } from '../lib/bahasa';

export const customerStatusLabels: Record<string, string> = {
  ACTIVE: 'Aktif',
  INACTIVE: 'Nonaktif',
  PENDING_ACTIVATION: 'Menunggu aktivasi',
};

export const verificationStatusLabels: Record<string, string> = {
  APPROVED: 'Selfie ada',
  ACTION_REQUIRED: 'Belum ada selfie',
  REJECTED: 'Selfie perlu diulang',
  PENDING: 'Menunggu',
};

function MaskedHint() {
  const { t } = useBahasa();
  return (
    <span
      className="mt-0.5 block text-xs text-dd-muted"
      title={t('Pelanggan ini belum berkaitan dengan cabang Anda, jadi kontaknya disamarkan.')}
    >{t('Kontak disamarkan')}</span>
  );
}

export function CustomersView() {
  const { t } = useBahasa();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  const feedback = useOptionalAppFeedback();
  const canCreate =
    session?.globalCapabilities?.includes('customer:credential:initialize') ?? false;
  const canWrite = Boolean(
    sessionContext?.hasCapability?.('customer:write') ||
    sessionContext?.hasCapability?.('customer:manage') ||
    session?.capabilities?.includes('customer:write') ||
    session?.capabilities?.includes('customer:manage') ||
    session?.globalCapabilities?.includes('customer:write') ||
    session?.globalCapabilities?.includes('customer:manage'),
  );
  const canSell = Boolean(
    sessionContext?.hasCapability?.('purchase:record') ||
    session?.capabilities?.includes('purchase:record') ||
    session?.globalCapabilities?.includes('purchase:record'),
  );
  const canImpersonate = Boolean(
    session?.roles?.includes('SUPER_OWNER') ||
    session?.globalCapabilities?.includes('customer:impersonate'),
  );
  const activeBranchId = sessionContext?.activeBranchId;
  const saleBranch = sessionContext?.activeBranch ?? (session?.branches?.[0] ? { id: session.branches[0].id, name: session.branches[0].name } : null);
  const saleBranches = (session?.branches ?? []).map((item) => ({ id: item.id, name: item.name }));

  const [selectedForSale, setSelectedForSale] = useState<CustomerSummary | null>(null);
  const [selectedForEdit, setSelectedForEdit] = useState<CustomerSummary | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState('');

  const [selectedForPassword, setSelectedForPassword] = useState<CustomerSummary | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const [selectedForImpersonate, setSelectedForImpersonate] = useState<CustomerSummary | null>(null);
  const [impersonateBusy, setImpersonateBusy] = useState(false);
  const [impersonateError, setImpersonateError] = useState('');

  const [items, setItems] = useState<CustomerSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshIndex, setRefreshIndex] = useState(0);

  // Tautan dari halaman lain membawa `?q=` (mis. nama member): dipakai sebagai pencarian awal.
  useEffect(() => {
    const awal = new URLSearchParams(window.location.search).get('q')?.trim();
    if (awal) setQ(awal);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function execute() {
      setLoading(true);
      try {
        const result = await customerClient.list({
          q: q || undefined,
          status: status || undefined,
          verificationStatus: verificationStatus || undefined,
          preferredBranchId: activeBranchId || undefined,
          page: String(page),
          pageSize: String(ADMIN_PAGE_SIZE),
        });
        if (!cancelled) {
          setItems(result.items);
          setTotal(result.total ?? result.summary.total);
          setNextCursor(result.page?.nextCursor ?? null);
          setError('');
        }
      } catch {
        if (!cancelled) {
          setError(t('Data pelanggan belum dapat dimuat. Data halaman sebelumnya tetap dipertahankan.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void execute();
    return () => {
      cancelled = true;
    };
  }, [page, q, status, verificationStatus, refreshIndex, activeBranchId]);

  useEffect(() => {
    setPage(1);
  }, [activeBranchId]);

  const reset = () => {
    setPage(1);
    setCursor(undefined);
    setHistory([]);
  };

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSubmitting(true);
    setCreateError('');
    const password = String(data.get('password') || '').trim();
    const passwordConfirmation = String(data.get('passwordConfirmation') || '').trim();
    const email = String(data.get('email') || '').trim();
    try {
      await customerClient.create(
        {
          displayName: data.get('displayName'),
          email: email || undefined,
          phoneE164: data.get('phoneE164'),
          preferredBranchId: data.get('preferredBranchId') || null,
          password: password || undefined,
          passwordConfirmation: passwordConfirmation || (password ? undefined : undefined),
          reason: String(data.get('reason') || '').trim() || undefined,
        },
        { idempotencyKey: crypto.randomUUID() },
      );
      event.currentTarget.reset();
      setShowCreate(false);
      reset();
      setRefreshIndex((prev) => prev + 1);
    } catch (failure) {
      const code = (failure as { code?: string }).code;
      setCreateError(
        code === 'IDENTITY_CONFLICT'
          ? t('Email atau nomor telepon sudah terdaftar atas nama pelanggan lain. Gunakan data berbeda atau cari akun pelanggan di tabel.')
          : code === 'MFA_REQUIRED'
            ? t('Verifikasi MFA Super Owner diperlukan untuk membuat pelanggan.')
            : t('Pelanggan belum dapat dibuat. Pastikan format nomor telepon benar (+62... atau 08...).'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-6" aria-labelledby="customers-title">
      <AdminPageHeader
        title={t('Data Pelanggan')}
        titleId="customers-title"
        description={t('Cari pelanggan dan lihat profil terpadu tanpa mengubah saldo atau transaksi di luar alur resmi.')}
        actions={
          canCreate ? (
            <Button
              onClick={() => {
                setCreateError('');
                setShowCreate(true);
              }}
            >{t('Buat pelanggan aktif')}</Button>
          ) : undefined
        }
      />
      {error && <Feedback kind="error" onDismiss={() => setError('')}>{error}</Feedback>}

      <Drawer
        open={showCreate}
        onClose={() => {
          setCreateError('');
          setShowCreate(false);
        }}
        title={t('Pendaftaran Pelanggan Baru')}
        description={t('Pendaftaran cepat member walk-in atau member baru studio.')}
        className="max-w-xl"
      >
        <form
          onSubmit={create}
          className="space-y-4 py-2"
        >
          <div className="rounded-dd-md bg-dd-surface-muted/40 border border-dd-line/60 p-3 text-xs text-dd-ink">
            <span className="font-bold text-dd-forest">{t('⚡ Pendaftaran Cepat Member Walk-in:')}</span>{' '}{t('Cukup isi Nama dan Nomor WhatsApp. Password dan akun langsung aktif otomatis.')}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput required label={t('Nama')} name="displayName" autoComplete="off" placeholder={t('Nama lengkap member')} />
            <TextInput label={t('Email')} name="email" type="email" autoComplete="off" placeholder={t('opsional@email.com')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput required label={t('Telepon')} name="phoneE164" placeholder={t('0812 3456 7890 atau +62...')} />
            <SearchSelect
              label={t('Studio/Cabang pilihan')}
              name="preferredBranchId"
              placeholder={t('Belum ditentukan')}
              options={(session?.branches ?? []).map((branch) => ({
                id: branch.id,
                label: branch.name,
              }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              type="password"
              label={t('Password awal')}
              name="password"
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder={t('Kosongkan untuk dibuatkan otomatis')}
            />
            <TextInput
              type="password"
              label={t('Ulangi password')}
              name="passwordConfirmation"
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder={t('Kosongkan jika otomatis')}
            />
          </div>
          <TextInput label={t('Catatan (opsional)')} name="reason" maxLength={500} placeholder={t('Catatan member baru')} />
          <Feedback kind="info">{t('Pelanggan langsung aktif. Sistem otomatis mengirimkan notifikasi aktivasi ke WhatsApp member.')}</Feedback>
          {createError && (
            <Feedback kind="error" onDismiss={() => setCreateError('')}>
              {createError}
            </Feedback>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-dd-line">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => {
                setCreateError('');
                setShowCreate(false);
              }}
            >{t('Batal')}</Button>
            <Button type="submit" loading={submitting}>{t('Simpan pelanggan')}</Button>
          </div>
        </form>
      </Drawer>
      <div className="grid gap-3 rounded-dd-lg border border-dd-line bg-white p-4 sm:grid-cols-3">
        <SearchInput
          label={t('Cari pelanggan')}
          compact
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            reset();
          }}
          placeholder={t('Nama, email, telepon, barcode, ID')}
        />
        <SelectInput
          label={t('Status akun')}
          compact
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            reset();
          }}
        >
          <option value="">{t('Semua status akun')}</option>
          <option value="ACTIVE">{t('Aktif')}</option>
          <option value="INACTIVE">{t('Nonaktif')}</option>
          <option value="PENDING_ACTIVATION">{t('Menunggu')}</option>
        </SelectInput>
        <SelectInput
          label={t('Status verifikasi')}
          compact
          value={verificationStatus}
          onChange={(event) => {
            setVerificationStatus(event.target.value);
            reset();
          }}
        >
          <option value="">{t('Semua verifikasi')}</option>
          <option value="APPROVED">{t('Disetujui')}</option>
          <option value="ACTION_REQUIRED">{t('Perlu perbaikan')}</option>
          <option value="PENDING">{t('Menunggu')}</option>
        </SelectInput>
      </div>
      <DataTable
        rowNumberOffset={(page - 1) * ADMIN_PAGE_SIZE}
        items={items}
        loading={loading && !items.length}
        rowKey={(item) => item.id}
        emptyTitle={t('Tidak ada pelanggan yang cocok')}
        emptyDescription={t('Ubah kata kunci atau filter untuk melihat pelanggan lain.')}
        columns={[
          {
            id: 'customer',
            header: t('Pelanggan'),
            cell: (item) => (
              <>
                <strong>{item.displayName}</strong>
                <div className="text-dd-muted">{item.email || item.phoneE164 || item.id}</div>
                {item.contactMasked && <MaskedHint />}
              </>
            ),
          },
          {
            id: 'status',
            header: t('Status'),
            cell: (item) => (
              <>
                <StatusBadge tone={item.status === 'ACTIVE' ? 'success' : 'warning'}>
                  {customerStatusLabels[item.status] ? t(customerStatusLabels[item.status]!) : statusLabel(item.status)}
                </StatusBadge>
                <div className="mt-1 text-xs text-dd-muted">
                  {verificationStatusLabels[item.verificationStatus] ? t(verificationStatusLabels[item.verificationStatus]!) :
                    statusLabel(item.verificationStatus)}
                </div>
              </>
            ),
          },
          {
            id: 'packages',
            header: t('Paket & Sisa Sesi'),
            cell: (item) => {
              if (item.activePackages && item.activePackages.length > 0) {
                return (
                  <div className="space-y-1">
                    {item.activePackages.map((pkg) => (
                      <div key={pkg.id} className="text-xs leading-snug flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-dd-ink">{pkg.name}</span>
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 text-[11px] border border-emerald-200">{t('Sisa {sisa}/{total} sesi', { sisa: pkg.remainingSessions, total: pkg.totalSessions })}</span>
                        {pkg.isShareable && (
                          <span className="inline-flex items-center rounded-full bg-purple-50 px-1.5 py-0.5 font-semibold text-purple-700 text-[10px] border border-purple-200">{t('Family/Duet')}{' '}{pkg.sharedMemberCount ? `(${pkg.sharedMemberCount})` : ""}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <span className="text-xs text-dd-muted">
                  {item.activePackageCount > 0 ? t('{n} paket aktif', { n: item.activePackageCount }) : t('Belum ada paket')}
                </span>
              );
            },
          },
          {
            id: 'activity',
            header: t('Aktivitas'),
            cell: (item) =>
              t('{order} order · {booking} booking', { order: item._count?.purchases ?? 0, booking: item._count?.customerBookings ?? 0 }),
          },
          {
            id: 'action',
            header: <span className="sr-only">{t('Tindakan')}</span>,
            cell: (item) => (
              <div className="flex items-center justify-end gap-1.5">
                <ButtonLink variant="secondary" size="sm" href={`/customers/${item.id}`}>{t('Lihat detail')}</ButtonLink>
                {canSell && saleBranches.length > 0 && item.status === 'ACTIVE' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    title={t('Jual paket langsung untuk pelanggan ini')}
                    onClick={() => setSelectedForSale(item)}
                  >
                    <ShoppingCart className="size-3.5 text-dd-forest" />
                    <span className="hidden xl:inline">{t('Jual paket')}</span>
                  </Button>
                )}
                {!item.contactMasked && (canWrite || (canImpersonate && item.status === 'ACTIVE')) && (
                  <TableActionMenu
                    ariaLabel={t('Aksi pelanggan {nama}', { nama: item.displayName })}
                    items={[
                      ...(canWrite && !item.contactMasked
                        ? [
                            {
                              id: 'edit',
                              label: t('Edit profil'),
                              icon: <Edit3 className="size-3.5 text-dd-muted" aria-hidden="true" />,
                              onClick: () => setSelectedForEdit(item),
                            },
                            {
                              id: 'password',
                              label: t('Reset kata sandi'),
                              icon: <KeyRound className="size-3.5 text-dd-muted" aria-hidden="true" />,
                              onClick: () => {
                                setSelectedForPassword(item);
                                setNewPassword('');
                                setPasswordError('');
                              },
                            },
                          ]
                        : []),
                      ...(canImpersonate && item.status === 'ACTIVE'
                        ? [
                            {
                              id: 'impersonate',
                              label: t('Login sebagai Pelanggan'),
                              icon: <LogIn className="size-3.5 text-dd-forest" aria-hidden="true" />,
                              onClick: () => {
                                setSelectedForImpersonate(item);
                                setImpersonateError('');
                              },
                            },
                          ]
                        : []),
                    ]}
                  />
                )}
              </div>
            ),
          },
        ]}
        mobileCard={(item) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <strong className="block truncate">{item.displayName}</strong>
                <span className="text-sm text-dd-muted">
                  {item.email || item.phoneE164 || item.id}
                </span>
                {item.contactMasked && <MaskedHint />}
              </div>
              <StatusBadge tone={item.status === 'ACTIVE' ? 'success' : 'warning'}>
                {customerStatusLabels[item.status] ? t(customerStatusLabels[item.status]!) : statusLabel(item.status)}
              </StatusBadge>
            </div>
            {item.activePackages && item.activePackages.length > 0 ? (
              <div className="rounded-dd-sm bg-emerald-50/70 border border-emerald-200/80 p-2 text-xs space-y-1">
                {item.activePackages.map((pkg) => (
                  <div key={pkg.id} className="flex justify-between items-center text-dd-ink flex-wrap gap-1">
                    <span className="truncate font-semibold flex items-center gap-1">
                      {pkg.name}
                      {pkg.isShareable && (
                        <span className="text-[10px] text-purple-700 bg-purple-100/80 px-1 rounded font-normal">{t('Family/Duet')}{' '}{pkg.sharedMemberCount ? `(${pkg.sharedMemberCount})` : ""}
                        </span>
                      )}
                    </span>
                    <span className="text-emerald-800 font-bold shrink-0 bg-emerald-100/90 rounded px-1.5 py-0.5 text-[11px]">{t('Sisa {sisa}/{total} sesi', { sisa: pkg.remainingSessions, total: pkg.totalSessions })}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-dd-muted">
                {item.activePackageCount > 0 ? t('{n} paket aktif', { n: item.activePackageCount }) : t('Belum ada paket aktif')}
              </p>
            )}
            <p className="text-xs text-dd-muted">
              {verificationStatusLabels[item.verificationStatus] ? t(verificationStatusLabels[item.verificationStatus]!) :
                statusLabel(item.verificationStatus)}{' '}
              · {t('{order} order · {booking} booking', { order: item._count?.purchases ?? 0, booking: item._count?.customerBookings ?? 0 })}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <ButtonLink variant="secondary" size="sm" href={`/customers/${item.id}`}>{t('Lihat detail')}</ButtonLink>
              {canSell && saleBranches.length > 0 && item.status === 'ACTIVE' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedForSale(item)}
                >
                  <ShoppingCart className="size-3.5 text-dd-forest" />{' '}{t('Jual paket')}</Button>
              )}
              {!item.contactMasked && (canWrite || (canImpersonate && item.status === 'ACTIVE')) && (
                <TableActionMenu
                  ariaLabel={t('Aksi pelanggan {nama}', { nama: item.displayName })}
                  items={[
                    ...(canWrite && !item.contactMasked
                      ? [
                          {
                            id: 'edit',
                            label: t('Edit profil'),
                            icon: <Edit3 className="size-3.5" aria-hidden="true" />,
                            onClick: () => setSelectedForEdit(item),
                          },
                          {
                            id: 'password',
                            label: t('Reset kata sandi'),
                            icon: <KeyRound className="size-3.5" aria-hidden="true" />,
                            onClick: () => {
                              setSelectedForPassword(item);
                              setNewPassword('');
                              setPasswordError('');
                            },
                          },
                        ]
                      : []),
                    ...(canImpersonate && item.status === 'ACTIVE'
                      ? [
                          {
                            id: 'impersonate',
                            label: t('Login sebagai Pelanggan'),
                            icon: <LogIn className="size-3.5 text-dd-forest" aria-hidden="true" />,
                            onClick: () => {
                              setSelectedForImpersonate(item);
                              setImpersonateError('');
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </div>
          </div>
        )}
      />
      <Pagination
        currentPage={page}
        totalPages={Math.ceil(total / ADMIN_PAGE_SIZE) || 1}
        totalItems={total}
        pageSize={ADMIN_PAGE_SIZE}
        hasPrevious={page > 1 && !loading}
        hasNext={page < (Math.ceil(total / ADMIN_PAGE_SIZE) || 1) && !loading}
        showPageNumbers
        totalLabel={`${total.toLocaleString('id-ID')} pelanggan`}
        onPageChange={(target) => setPage(target)}
        onPrevious={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(Math.ceil(total / ADMIN_PAGE_SIZE) || 1, p + 1))}
      />

      {/* Assisted Sale Drawer */}
      {canSell && saleBranches.length > 0 && selectedForSale && (
        <AssistedSaleDrawer
          open={Boolean(selectedForSale)}
          branch={saleBranch}
          branches={saleBranches}
          customer={{ id: selectedForSale.id, name: selectedForSale.displayName }}
          onClose={() => setSelectedForSale(null)}
          onRecorded={() => {
            const customerName = selectedForSale.displayName;
            setSelectedForSale(null);
            feedback?.showToast({
              tone: 'success',
              title: t('Penjualan berhasil dicatat'),
              message: t('Paket untuk {nama} berhasil diproses.', { nama: customerName }),
            });
            setRefreshIndex((prev) => prev + 1);
          }}
        />
      )}

      {/* Unified Edit Customer Drawer */}
      {selectedForEdit && (
        <CustomerEditDrawer
          open={Boolean(selectedForEdit)}
          onClose={() => setSelectedForEdit(null)}
          customer={selectedForEdit as any}
          branches={(session?.branches ?? []).map((b) => ({ id: b.id, name: b.name }))}
          canWrite={canWrite}
          onSuccess={(updatedName) => {
            feedback?.showToast({
              tone: 'success',
              title: t('Data pelanggan diperbarui'),
              message: t('Profil {nama} berhasil disimpan.', { nama: updatedName || selectedForEdit.displayName }),
            });
            setSelectedForEdit(null);
            setRefreshIndex((prev) => prev + 1);
          }}
        />
      )}

      {/* Quick Reset Password Modal */}
      {selectedForPassword && (
        <Modal
          open={Boolean(selectedForPassword)}
          title={t('Reset Kata Sandi: {nama}', { nama: selectedForPassword.displayName })}
          description={t('Setel kata sandi baru untuk member {nama}. Member dapat langsung login ke portal member menggunakan kata sandi ini.', { nama: selectedForPassword.displayName })}
          onClose={() => {
            setSelectedForPassword(null);
            setNewPassword('');
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newPassword || newPassword.length < 8) return;
              setPasswordBusy(true);
              setPasswordError('');
              try {
                await customerClient.resetPassword(selectedForPassword.id, newPassword);
                feedback?.showToast({
                  tone: 'success',
                  title: t('Kata sandi direset'),
                  message: t('Kata sandi untuk {nama} berhasil diperbarui.', { nama: selectedForPassword.displayName }),
                });
                setSelectedForPassword(null);
                setNewPassword('');
              } catch (cause: any) {
                setPasswordError(customerClient.pesanResetSandi(cause));
              } finally {
                setPasswordBusy(false);
              }
            }}
            className="space-y-4 py-2"
          >
            {passwordError && <Feedback kind="error">{passwordError}</Feedback>}
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-dd-ink" htmlFor="quick-reset-password">{t('Kata Sandi Baru (Min. 8 karakter)')}</label>
                <button
                  type="button"
                  onClick={() => {
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
                    let generated = '';
                    for (let i = 0; i < 10; i++) {
                      generated += chars.charAt(Math.floor(Math.random() * chars.length));
                    }
                    setNewPassword(generated);
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-dd-forest hover:underline cursor-pointer"
                >
                  <RefreshCw className="size-3" />{' '}{t('Buat Sandi Acak')}</button>
              </div>
              <div className="relative flex items-center">
                <input
                  id="quick-reset-password"
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t('Masukkan kata sandi baru atau klik Buat Sandi Acak')}
                  minLength={8}
                  required
                  className="w-full rounded-dd-md border border-dd-line bg-white px-3 py-2 pr-10 text-sm text-dd-ink outline-none focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-dd-muted hover:text-dd-ink cursor-pointer"
                  tabIndex={-1}
                  aria-label={showPassword ? t('Sembunyikan password') : t('Lihat password')}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-dd-line">
              <Button
                type="button"
                variant="secondary"
                disabled={passwordBusy}
                onClick={() => {
                  setSelectedForPassword(null);
                  setNewPassword('');
                }}
              >{t('Batal')}</Button>
              <Button
                type="submit"
                loading={passwordBusy}
                disabled={!newPassword || newPassword.length < 8}
              >{t('Simpan Kata Sandi')}</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Impersonate Customer Modal */}
      {selectedForImpersonate && (
        <Modal
          open={Boolean(selectedForImpersonate)}
          title={t('Masuk sebagai {nama}', { nama: selectedForImpersonate.displayName })}
          description={t('Anda akan masuk ke portal pelanggan sebagai {nama} tanpa kata sandi untuk melihat saldo paket, riwayat sesi, dan data lainnya.', { nama: selectedForImpersonate.displayName })}
          onClose={() => {
            if (!impersonateBusy) {
              setSelectedForImpersonate(null);
              setImpersonateError('');
            }
          }}
        >
          <div className="space-y-4 py-2">
            {impersonateError && <Feedback kind="error">{impersonateError}</Feedback>}
            <p className="text-sm text-dd-muted">{t('Sesi Super Owner di peramban ini akan dialihkan langsung ke tampilan portal pelanggan (Paket Saya).')}</p>
            <div className="flex justify-end gap-2 pt-3 border-t border-dd-line">
              <Button
                type="button"
                variant="secondary"
                disabled={impersonateBusy}
                onClick={() => {
                  setSelectedForImpersonate(null);
                  setImpersonateError('');
                }}
              >{t('Batal')}</Button>
              <Button
                type="button"
                loading={impersonateBusy}
                onClick={async () => {
                  setImpersonateBusy(true);
                  setImpersonateError('');
                  try {
                    await customerClient.impersonate(selectedForImpersonate.id);
                    if (typeof sessionStorage !== 'undefined') {
                      sessionStorage.removeItem('dd_active_branch');
                    }
                    setSessionHint();
                    window.location.href = '/account/packages';
                  } catch (cause: any) {
                    setImpersonateError(cause?.message || t('Gagal masuk sebagai pelanggan.'));
                    setImpersonateBusy(false);
                  }
                }}
              >{t('Masuk Sekarang')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
