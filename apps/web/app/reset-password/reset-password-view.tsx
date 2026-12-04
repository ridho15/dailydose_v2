'use client';

import Link from 'next/link';
import { useState } from 'react';
import { browserIdentityClient, type IdentityClient } from '@/api-clients/identity-client';
import { Feedback } from '../ui';
import { AuthPageShell } from '../components/auth/auth-page-shell';
import { useBahasa } from '../lib/bahasa';

export function ResetPasswordView({ client = browserIdentityClient }: { client?: IdentityClient }) {
  const { t } = useBahasa();
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'mismatch' | 'error'>('idle');
  return (
    <AuthPageShell
      eyebrow={t('Bantuan akun')}
      title={t('Buat password baru')}
      description={t('Pilih password minimal 8 karakter. Demi keamanan, Anda akan dikeluarkan dari perangkat lain.')}
    >
      <form
        method="post"
        className="grid min-w-0 max-w-full gap-4 overflow-x-clip"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const password = String(data.get('password'));
          if (password !== String(data.get('confirmation'))) {
            setStatus('mismatch');
            return;
          }
          const token = new URLSearchParams(window.location.search).get('token') ?? '';
          setStatus('loading');
          void client
            .resetPassword(token, password)
            .then(() => setStatus('done'))
            .catch(() => setStatus('error'));
        }}
      >
        <label className="grid min-w-0 gap-2 text-sm font-bold">
          {t('Password baru')}
          <span className="relative min-w-0">
            <input
              className="min-h-[50px] w-full min-w-0 rounded-none border border-ed-border-ui bg-white px-4 pr-24 text-sm text-ed-ink transition-colors focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
              name="password"
              type={show ? 'text' : 'password'}
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder={t('Minimal 8 karakter')}
              required
            />
            <button
              className="absolute inset-y-0 right-1 inline-flex min-h-[44px] items-center px-3 text-[13px] font-bold text-ed-forest hover:text-ed-deep focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
              type="button"
              onClick={() => setShow((value) => !value)}
            >
              {show ? t('Sembunyikan') : t('Tampilkan')}
            </button>
          </span>
        </label>
        <label className="grid min-w-0 gap-2 text-sm font-bold">
          {t('Konfirmasi password baru')}
          <input
            className="min-h-[50px] w-full min-w-0 rounded-none border border-ed-border-ui bg-white px-4 text-sm text-ed-ink transition-colors focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
            name="confirmation"
            type={show ? 'text' : 'password'}
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder={t('Ketik sekali lagi')}
            required
          />
        </label>
        <button
          className="min-h-[50px] rounded-none bg-dd-forest px-5 font-bold text-white transition-colors hover:bg-ed-deep focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f] disabled:bg-ed-line disabled:text-ed-muted"
          disabled={status === 'loading'}
        >
          {t('Simpan password baru')}
        </button>
      </form>
      {status === 'done' && (
        <Feedback kind="status">
          {t('Password Anda sudah diperbarui.')} <Link href="/sign-in">{t('Masuk')}</Link>{' '}
          {t('kapan pun Anda siap.')}
        </Feedback>
      )}
      {status === 'mismatch' && (
        <Feedback kind="error">{t('Kedua password belum sama. Silakan coba lagi.')}</Feedback>
      )}
      {status === 'error' && (
        <Feedback kind="error">
          {t('Tautan reset ini sudah kedaluwarsa atau sudah dipakai. Minta tautan baru dari halaman Lupa password.')}
        </Feedback>
      )}
    </AuthPageShell>
  );
}
