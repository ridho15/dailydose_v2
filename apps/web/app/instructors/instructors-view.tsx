'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Building2, Eye, EyeOff, Plus, RefreshCw, UserCheck } from 'lucide-react';
import { DataTable, type DataTableColumn, Pagination, Badge } from '../components/admin/admin-ui';
import { SearchInput, TextInput } from '../components/forms';
import { Feedback, Skeleton, StatusBadge } from '../ui';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { InstructorHonor } from './instructor-honor';
import { useSessionContext } from '../session-context';
import { instructorClient, type InstructorSummary } from './instructor-client';
import { Button, ButtonLink } from '../components/actions';
import { Drawer, useAppFeedback } from '../components/app-feedback';
import { ADMIN_PAGE_SIZE, pageOffset } from '../lib/pagination';
import { useBahasa } from '../lib/bahasa';

export function InstructorsView() {
  const { t } = useBahasa();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  const feedback = useAppFeedback();
  const canManage =
    session?.capabilities?.includes('user:admin') ||
    session?.capabilities?.includes('assignment:manage') ||
    session?.capabilities?.includes('master:manage');

  const [items, setItems] = useState<InstructorSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  // Cakupan cabang mengikuti pemilih "Cabang aktif" di topbar.
  const branchId = sessionContext?.activeBranchId ?? '';
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create Instructor State
  const [createOpen, setCreateOpen] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    phoneE164: '',
    branchIds: [] as string[],
    bankName: '',
    accountNumber: '',
  });

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    let res = 'Dose';
    for (let i = 0; i < 6; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    res += '!';
    setPassword(res);
    setShowPassword(true);
    setCreateDirty(true);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await instructorClient.list({
        q: q || undefined,
        branchId: branchId || undefined,
        cursor,
      });
      setItems(result.items);
      setTotal(result.summary.total);
      setNext(result.page.nextCursor);
    } catch {
      setError(t('Data instruktur belum dapat dimuat.'));
    } finally {
      setLoading(false);
    }
  }, [branchId, cursor, q]);

  useEffect(() => void load(), [load]);

  const reset = () => {
    setCursor(undefined);
    setHistory([]);
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.displayName.trim() || !form.email.trim()) {
      feedback.showToast({
        tone: 'danger',
        title: t('Formulir belum lengkap'),
        message: t('Nama lengkap dan alamat email wajib diisi.'),
      });
      return;
    }

    const accepted = await feedback.confirm({
      tone: 'warning',
      title: t('Daftarkan instruktur baru?'),
      message: t('Akun coach baru untuk "{nama}" ({email}) akan dibuat dan siap ditugaskan ke kelas.', { nama: form.displayName, email: form.email }),
      confirmLabel: t('Daftarkan Instruktur'),
    });
    if (!accepted) return;

    setBusy(true);
    try {
      await instructorClient.create({
        displayName: form.displayName,
        email: form.email,
        phoneE164: form.phoneE164,
        branchIds: form.branchIds,
        ...(form.bankName.trim() ? { bankName: form.bankName.trim() } : {}),
        ...(form.accountNumber.trim() ? { accountNumber: form.accountNumber.trim() } : {}),
        ...(password.trim() ? { password: password.trim() } : {}),
      });
      feedback.showToast({
        tone: 'success',
        title: t('Instruktur berhasil didaftarkan'),
        message: t('Akun instruktur {nama} siap digunakan untuk login dan mengajar.', { nama: form.displayName }),
      });
      setCreateDirty(false);
      setCreateOpen(false);
      setPassword('');
      setShowPassword(false);
      setForm({ displayName: '', email: '', phoneE164: '', branchIds: [], bankName: '', accountNumber: '' });
      reset();
      await load();
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string };
      feedback.showToast({
        tone: 'danger',
        title: t('Gagal mendaftarkan instruktur'),
        message:
          errorObj.code === 'IDENTITY_CONFLICT'
            ? t('Email sudah terdaftar pada sistem Daily Dose.')
            : errorObj.message || t('Periksa kembali kelengkapan data formulir.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const columns: DataTableColumn<InstructorSummary>[] = [
    {
      id: 'instructor',
      header: t('Instruktur / Coach'),
      cell: (item) => (
        <div>
          <div className="flex items-center gap-2">
            <strong className="font-semibold text-dd-ink">{item.displayName}</strong>
            <Badge tone={item.status === 'ACTIVE' ? 'success' : 'warning'}>
              {item.status === 'ACTIVE' ? t('Aktif') : t('Nonaktif')}
            </Badge>
          </div>
          <div className="text-xs text-dd-muted">
            {item.email || '—'} · {item.phoneE164 || '—'}
          </div>
        </div>
      ),
    },
    {
      id: 'branches',
      header: t('Studio / Cabang'),
      cell: (item) => (
        <span className="text-dd-ink text-sm">
          {item.assignments.map((a) => a.branch.name).join(', ') || (
            <span className="text-dd-muted italic">{t('Belum ada penugasan')}</span>
          )}
        </span>
      ),
    },
    {
      id: 'classes',
      header: t('Kelas & Check-in'),
      cell: (item) => (
        <span className="text-dd-muted text-sm">
          {t('{sesi} sesi · {checkin} check-in', { sesi: item._count.instructedClassSlots, checkin: item._count.instructorAttendances })}</span>
      ),
    },
    {
      id: 'compensation',
      header: t('Honor Bulan Ini'),
      cell: (item) => (
        <InstructorHonor total={item.compensationRp} unverified={item.unverifiedCompensationRp ?? null} />
      ),
    },
    {
      id: 'actions',
      header: t('Tindakan'),
      cell: (item) => (
        <div className="flex items-center gap-2">
          <ButtonLink
            variant="secondary"
            size="sm"
            href={`/instructors/${item.id}`}
          >{t('Detail & Kelola')}</ButtonLink>
        </div>
      ),
    },
  ];

  return (
    <section className="space-y-6">
      <AdminPageHeader
        title={t('Manajemen Instruktur')}
        description={t('Pendaftaran instruktur baru, penugasan cabang, ketersediaan, jadwal sesi kelas, check-in, dan kompensasi.')}
        actions={
          canManage && (
            <Button
              onClick={() => setCreateOpen(true)}
              leadingIcon={<Plus className="size-4" />}
            >{t('Tambah Instruktur')}</Button>
          )
        }
      />
      {error && <Feedback kind="error">{error}</Feedback>}
      <div className="grid gap-3 rounded-dd-lg border border-dd-line bg-white p-4 sm:grid-cols-2">
        <SearchInput
          label={t('Cari instruktur')}
          compact
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            reset();
          }}
          placeholder={t('Nama, email, telepon')}
        />
      </div>
      <DataTable
        items={items}
        columns={columns}
        rowNumberOffset={pageOffset(history.length)}
        rowKey={(item) => item.id}
        loading={loading && !items.length}
        emptyTitle={t('Belum ada instruktur')}
        emptyDescription={t('Belum ada instruktur yang cocok dengan filter pencarian. Coba ubah kata kunci atau cabang.')}
        mobileCard={(item) => (
          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <strong className="font-semibold text-dd-ink">{item.displayName}</strong>
                <p className="text-xs text-dd-muted">{item.email || item.phoneE164 || '—'}</p>
              </div>
              <Badge tone={item.status === 'ACTIVE' ? 'success' : 'warning'}>
                {item.status === 'ACTIVE' ? t('Aktif') : t('Nonaktif')}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-dd-muted">
              <span>
                {item.assignments.map((a) => a.branch.name).join(', ') || t('Belum ada penugasan')}
              </span>
              <span>·</span>
              <span>{t('{n} kelas', { n: item._count.instructedClassSlots })}</span>
              <span>·</span>
              <InstructorHonor
                total={item.compensationRp}
                unverified={item.unverifiedCompensationRp ?? null}
              />
            </div>
            <div className="pt-2 border-t border-dd-line/50">
              <ButtonLink
                variant="secondary"
                size="sm"
                href={`/instructors/${item.id}`}
              >{t('Detail & Kelola')}</ButtonLink>
            </div>
          </div>
        )}
      />
      <Pagination
        currentPage={history.length + 1}
        totalPages={Math.ceil(total / ADMIN_PAGE_SIZE) || 1}
        totalItems={total}
        pageSize={ADMIN_PAGE_SIZE}
        hasPrevious={Boolean(history.length) && !loading}
        hasNext={Boolean(next) && !loading}
        totalLabel={t('{n} instruktur', { n: total.toLocaleString('id-ID') })}
        onPrevious={() => {
          const h = [...history];
          setCursor(h.pop());
          setHistory(h);
        }}
        onNext={() => {
          if (next) {
            setHistory((h) => [...h, cursor]);
            setCursor(next);
          }
        }}
      />

      {/* Drawer: Tambah Instruktur Baru */}
      <Drawer
        open={createOpen}
        title={t('Tambah Instruktur Baru')}
        description={t('Daftarkan akun coach baru ke dalam sistem Daily Dose beserta penugasan cabang awalnya.')}
        busy={busy}
        dirty={createDirty}
        onDirtyClose={() =>
          feedback.confirm({
            tone: 'warning',
            title: t('Batalkan pendaftaran instruktur?'),
            message: t('Data yang sudah diketik akan hilang.'),
            confirmLabel: t('Buang input'),
          })
        }
        onClose={() => {
          setCreateDirty(false);
          setCreateOpen(false);
          setPassword('');
          setShowPassword(false);
        }}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCreateDirty(false);
                setCreateOpen(false);
                setPassword('');
                setShowPassword(false);
              }}
              disabled={busy}
            >{t('Batal')}</Button>
            <Button
              type="submit"
              form="create-instructor-form"
              leadingIcon={<UserCheck className="size-4" />}
              loading={busy}
            >{t('Simpan Instruktur')}</Button>
          </div>
        }
      >
        <form
          id="create-instructor-form"
          className="grid gap-4 py-2"
          onChange={() => setCreateDirty(true)}
          onSubmit={(e) => void handleCreate(e)}
        >
          <TextInput
            label={t('Nama Lengkap Instruktur')}
            placeholder={t('Contoh: Sarah Jenkins')}
            value={form.displayName}
            onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
            required
          />
          <TextInput
            label={t('Alamat Email')}
            type="email"
            placeholder={t('sarah@example.com')}
            value={form.email}
            onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            required
          />
          <TextInput
            label={t('Nomor WhatsApp / HP')}
            placeholder={t('08123456789 atau +628123456789')}
            value={form.phoneE164}
            onChange={(e) => setForm((prev) => ({ ...prev, phoneE164: e.target.value }))}
          />
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <label
                className="text-[13px] font-bold text-dd-muted"
                htmlFor="instructor-password-input"
              >{t('Kata Sandi Awal Login')}</label>
              <button
                type="button"
                onClick={generateRandomPassword}
                className="inline-flex items-center gap-1 text-xs font-semibold text-dd-forest hover:underline cursor-pointer"
              >
                <RefreshCw className="size-3" />{' '}{t('Buat Sandi Acak')}</button>
            </div>
            <div className="relative flex items-center">
              <input
                id="instructor-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setCreateDirty(true);
                }}
                placeholder={t('Masukkan kata sandi (min. 8 karakter) atau klik Buat Sandi Acak')}
                minLength={8}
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
            <p className="text-xs text-dd-muted">{t('Sandi ini digunakan oleh instruktur untuk login di halaman masuk (/sign-in) dan mengakses jadwal mengajar serta scanner kehadiran.')}</p>
          </div>
          <div className="grid gap-2">
            <label className="text-[13px] font-bold text-dd-muted">{t('Penugasan Studio / Cabang Awal')}</label>
            <p className="text-xs text-dd-muted">{t('Pilih cabang mana saja tempat instruktur ini diizinkan mengajar:')}</p>
            <div className="grid gap-2 sm:grid-cols-2 pt-1">
              {(session?.branches ?? []).map((b) => {
                const checked = form.branchIds.includes(b.id);
                return (
                  <label
                    key={b.id}
                    className={`flex items-center gap-2.5 rounded-dd-md border p-3 cursor-pointer transition text-sm ${
                      checked
                        ? 'border-dd-forest bg-dd-success-soft/50 font-semibold text-dd-forest'
                        : 'border-dd-line hover:bg-dd-surface'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="rounded border-dd-line text-dd-forest focus:ring-dd-forest"
                      checked={checked}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          branchIds: e.target.checked
                            ? [...prev.branchIds, b.id]
                            : prev.branchIds.filter((id) => id !== b.id),
                        }));
                      }}
                    />
                    <Building2 className="size-4 text-dd-muted" />
                    <span>{b.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="grid gap-2 border-t border-dd-line pt-3">
            <label className="text-[13px] font-bold text-dd-muted">{t('Rekening Payroll & Pembayaran Honor (Opsional)')}</label>
            <p className="text-xs text-dd-muted">{t('Data rekening bank untuk memproses pencairan honor instruktur.')}</p>
            <div className="grid gap-3 sm:grid-cols-2 pt-1">
              <TextInput
                label={t('Nama Bank')}
                placeholder={t('contoh: BCA, Mandiri, BRI, BNI')}
                value={form.bankName}
                onChange={(e) => setForm((prev) => ({ ...prev, bankName: e.target.value }))}
              />
              <TextInput
                label={t('Nomor Rekening')}
                placeholder={t('contoh: 1234567890')}
                value={form.accountNumber}
                onChange={(e) => setForm((prev) => ({ ...prev, accountNumber: e.target.value }))}
              />
            </div>
          </div>
        </form>
      </Drawer>
    </section>
  );
}
