'use client';

import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppFeedback } from '../../components/app-feedback';
import { Button, IconButton } from '../../components/actions';
import { controlClassName } from '../../components/forms';
import { browserIdentityClient, type IdentityClient } from '@/api-clients/identity-client';
import { PageHeader, Skeleton } from '../../ui';
import { useSessionContext } from '../../session-context';
import { useTrackedRouter } from '../../components/app-loading';
import { useBahasa } from '../../lib/bahasa';

type Status = Awaited<ReturnType<IdentityClient['securityStatus']>> & {
  passwordChangeRequired?: boolean;
};

export function SecurityView({ client = browserIdentityClient }: { client?: IdentityClient }) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const sessionContext = useSessionContext();
  const [redirectTo, setRedirectTo] = useState('');
  const [status, setStatus] = useState<Status>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [nextPassword, setNextPassword] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setStatus(await client.securityStatus());
      setError('');
    } catch {
      setError(t('Status keamanan tidak dapat dimuat.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => void load(), []);

  if (loading) return <Skeleton label={t('Memuat keamanan akun')} />;

  const isPasswordActive = Boolean(status?.passwordEnabled ?? (status as any)?.hasPassword);

  const requirements = [
    { label: t('Minimal 8 karakter'), met: nextPassword.length >= 8 },
    {
      label: t('Huruf besar dan kecil'),
      met: /[a-z]/.test(nextPassword) && /[A-Z]/.test(nextPassword),
    },
    { label: t('Memiliki angka'), met: /\d/.test(nextPassword) },
  ];

  return (
    <main className="mx-auto max-w-3xl space-y-6" aria-labelledby="security-title">
      {redirectTo && <PasswordChangeRedirect target={redirectTo} />}
      <PageHeader
        eyebrow={t('Akun')}
        title={t('Keamanan Akun')}
        description={t('Perbarui password untuk melindungi akses akun dan seluruh transaksi Anda.')}
        titleId="security-title"
        backHref="/account/profile"
        backLabel={t('Kembali ke Profil')}
      />

      {status?.passwordChangeRequired && (
        <section className="rounded-dd-xl border border-dd-warning/30 bg-dd-warning-soft p-5 text-sm text-dd-warning">
          <strong>{t('Password awal wajib diganti.')}</strong>
          <p className="mt-1">
            {t('Setelah password baru tersimpan, akses akun dan transaksi akan dibuka.')}
          </p>
        </section>
      )}

      {error && (
        <section className="rounded-dd-xl border border-dd-danger/20 bg-white p-5">
          <strong>{error}</strong>
          <Button type="button" className="mt-4" onClick={() => void load()}>
            {t('Coba lagi')}
          </Button>
        </section>
      )}

      <section className="rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-11 place-items-center rounded-dd-lg bg-dd-success-soft text-dd-success">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">{t('Status password')}</h2>
            <p className="mt-1 text-sm font-semibold text-dd-ink">
              {isPasswordActive ? t('Password aktif') : t('Password belum aktif')}
            </p>
            <p className="mt-1 text-sm text-dd-muted">
              {isPasswordActive
                ? t('Password akun Anda aktif dan dapat diperbarui kapan saja.')
                : t('Aktifkan password untuk melindungi akun ini.')}
            </p>
            {isPasswordActive && (
              <p className="mt-2 text-xs text-dd-muted">
                {t('Catatan: Mengubah password akan otomatis mencabut sesi login pada peramban dan perangkat lain demi keamanan akun Anda.')}
              </p>
            )}
          </div>
        </div>
      </section>

      {isPasswordActive && (
        <form
          method="post"
          className="rounded-dd-xl border border-dd-line bg-white p-5 sm:p-6"
          aria-label={t('Ubah password')}
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            const form = event.currentTarget;
            const data = new FormData(form);
            setSaving(true);
            setError('');
            try {
              await client.changePassword(String(data.get('current')), String(data.get('next')));
              form.reset();
              setNextPassword('');
              feedback.showToast({
                tone: 'success',
                title: t('Password diperbarui'),
                message: t('Sesi lain telah dicabut untuk melindungi akun Anda.'),
              });
              await load();
              const refreshed = await sessionContext?.refresh({ quiet: true });
              if (refreshed && !refreshed.passwordChangeRequired)
                setRedirectTo(refreshed.roles.includes('CUSTOMER') ? '/account' : '/workspace');
            } catch {
              setError(t('Password saat ini tidak valid atau password baru belum memenuhi syarat.'));
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="flex items-center gap-3">
            <KeyRound className="size-5 text-dd-forest" />
            <h2 className="text-lg font-semibold">{t('Ubah password')}</h2>
          </div>
          <div className="mt-5 grid gap-5">
            <PasswordField
              name="current"
              label={t('Password saat ini')}
              shown={showCurrent}
              onToggle={() => setShowCurrent((value) => !value)}
              autoComplete="current-password"
            />
            <PasswordField
              name="next"
              label={t('Password baru')}
              shown={showNext}
              onToggle={() => setShowNext((value) => !value)}
              autoComplete="new-password"
              value={nextPassword}
              onChange={setNextPassword}
            />
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-3">
            {requirements.map((item) => (
              <li
                key={item.label}
                className={`rounded-dd-md px-3 py-2 text-xs font-semibold ${
                  item.met
                    ? 'bg-dd-success-soft text-dd-success'
                    : 'bg-dd-surface-muted text-dd-muted'
                }`}
              >
                {item.label}
              </li>
            ))}
          </ul>
          {error && (
            <p className="mt-4 rounded-dd-md bg-dd-danger-soft p-3 text-sm text-dd-danger">
              {error}
            </p>
          )}
          <Button
            type="submit"
            disabled={saving || requirements.some((item) => !item.met)}
            loading={saving}
            loadingLabel={t('Menyimpan…')}
            className="mt-5"
          >
            {t('Simpan password')}
          </Button>
        </form>
      )}
    </main>
  );
}

function PasswordChangeRedirect({ target }: { target: string }) {
  const router = useTrackedRouter();
  useEffect(() => router.replace(target), [router, target]);
  return null;
}

function PasswordField({
  name,
  label,
  shown,
  onToggle,
  autoComplete,
  value,
  onChange,
}: {
  name: string;
  label: string;
  shown: boolean;
  onToggle(): void;
  autoComplete: string;
  value?: string;
  onChange?(value: string): void;
}) {
  const { t } = useBahasa();
  return (
    <label className="grid gap-2 text-sm font-semibold">
      {label}
      <span className="relative">
        <input
          name={name}
          type={shown ? 'text' : 'password'}
          minLength={8}
          maxLength={128}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={onChange ? (event) => onChange(event.target.value) : undefined}
          className={`${controlClassName} pr-12`}
        />
        <IconButton
          label={shown ? t('Sembunyikan {kolom}', { kolom: label.toLowerCase() }) : t('Tampilkan {kolom}', { kolom: label.toLowerCase() })}
          variant="ghost"
          onClick={onToggle}
          className="absolute right-1 top-1/2 size-11 -translate-y-1/2 text-dd-muted"
        >
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </IconButton>
      </span>
    </label>
  );
}
