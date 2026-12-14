'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import {
  browserIdentityClient,
  failureCode,
  failureReference,
  type IdentityClient,
  type UiFailure,
} from '@/api-clients/identity-client';
import { Feedback } from '../ui';
import { useSessionContext } from '../session-context';
import { useHydrated } from '../lib/use-hydrated';
import { useReturnTo } from '../lib/return-to';
import { BrandMark } from '../components/public/brand-mark';
import { GoogleIdentityButton } from '../components/auth/google-identity-button';
import { googleClientId } from '../lib/google-client-id';
import { clearSessionHint } from '@/api-clients/session-client';
import { hrGroupErrorMessage, hrGroupStartHref } from '../lib/hr-group';
import { useBahasa } from '../lib/bahasa';
import { PilihBahasa } from '../components/pilih-bahasa';

const messages: Record<UiFailure, string> = {
  AUTHENTICATION_REQUIRED: 'Email, username, atau nomor WhatsApp dan password tidak cocok. Coba lagi.',
  CONFIGURATION_REQUIRED: 'Login sedang tidak tersedia. Coba lagi beberapa saat lagi.',
  INTERNAL_ERROR: 'Ada kendala di sistem kami. Coba lagi sebentar lagi.',
  RATE_LIMITED: 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.',
  SERVICE_UNAVAILABLE: 'Login sedang tidak tersedia. Coba lagi beberapa saat lagi.',
  FORBIDDEN: 'Akun ini tidak punya akses ke sini.',
  IDENTITY_CONFLICT: 'Akun ini perlu kami periksa bersama Anda. Silakan hubungi studio lewat WhatsApp.',
  STALE_VERSION: 'Ada perubahan sementara itu. Muat ulang halaman lalu coba lagi.',
  SESSION_REVOKED: 'Sesi Anda sudah berakhir. Silakan login lagi.',
  NOT_IMPLEMENTED: 'Fitur ini belum tersedia.',
};

type AuthState = 'idle' | 'loading' | 'success' | 'invalid' | UiFailure;

export function SignInView({
  client = browserIdentityClient,
  hrGroupEnabled = false,
}: {
  client?: IdentityClient;
  hrGroupEnabled?: boolean;
}) {
  const { t } = useBahasa();
  const [state, setState] = useState<AuthState>('idle');
  const [reference, setReference] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  // Sebelum hidrasi, submit native akan menaruh email dan password di URL; tahan sampai handler aktif.
  const hydrated = useHydrated();
  const sessionContext = useSessionContext();
  const { returnTo, withReturnTo } = useReturnTo();
  const googleEnabled = Boolean(googleClientId());
  // Galat dari callback Akun HR Group (`/sign-in?hrg_error=...`), dibaca setelah hidrasi.
  const [hrGroupErrorCode, setHrGroupErrorCode] = useState<string | null>(null);
  const hrGroupError = hrGroupErrorMessage(hrGroupErrorCode);
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get('hrg_error');
    if (err) clearSessionHint();
    setHrGroupErrorCode(err);
  }, []);

  const complete = useCallback(async () => {
    if (sessionContext) {
      const searchParams = new URLSearchParams(window.location.search);
      const destination =
        searchParams.get('returnTo') || searchParams.get('returnUrl') || '/workspace';
      const completed = await sessionContext.completeSignIn(destination);
      if (!completed) throw { response: { status: 401 } };
    }
    setState('success');
  }, [sessionContext]);

  const fail = useCallback((error: unknown) => {
    const status = (error as { response?: { status?: number } })?.response?.status;
    const code = failureCode(error);
    setReference(failureReference(error));
    setState(status === 401 || code === 'AUTHENTICATION_REQUIRED' ? 'invalid' : code);
  }, []);

  return (
    <main
      className="ed-scope grid min-h-svh grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(460px,0.9fr)] bg-ed-cream text-ed-ink"
      id="main-content"
    >
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:bg-ed-forest focus:text-white focus:text-[13px] focus:font-bold focus: focus: focus:shadow-lg focus:outline-none focus:rounded-none"
        href="#auth-form"
      >
        {t('Langsung ke formulir login')}
      </a>

      {/* Left Visual Panel */}
      <section
        className="auth-visual-panel relative isolate hidden lg:flex flex-col justify-between overflow-hidden p-12 min-h-svh sticky top-0 self-start border-r border-ed-line"
        aria-label="Daily Dose Pilates"
      >
        <div className="absolute inset-0 -z-20 overflow-hidden">
          <Image
            className="object-cover object-[58%_center]"
            src="/images/public/landing/hero-pilates.png"
            fill
            priority
            sizes="55vw"
            alt=""
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ed-deep/95 via-ed-forest/80 to-ed-forest/50" />
        </div>

        {/* Top Brand Tag */}
        <div className="flex items-center gap-2 text-white/90">
          <span className="text-[13px] font-bold text-ed-mint">{t('Portal Daily Dose')}</span>
        </div>

        {/* Bottom Editorial Copy */}
        <div className="space-y-5 text-white max-w-lg">
          <div className="space-y-3">
            <p className="ed-eyebrow text-ed-mint tracking-[0.18em]">{t('Bergerak lebih baik, hidup lebih baik')}</p>
            <h1 className="ed-display text-4xl xl:text-5xl font-normal leading-[1.02] tracking-[-0.04em] text-ed-cream">
              {t('Selamat datang kembali di')} <span className="ed-serif italic text-ed-mint">{t('Daily Dose Anda.')}</span>
            </h1>
            <blockquote className="border-l border-ed-mint/60 pl-4 ed-serif text-lg italic text-ed-cream/90">
              “{t('Tubuh lebih kuat. Pikiran lebih tenang.')}”
            </blockquote>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium text-ed-cream/75 pt-3 border-t border-white/10">
            <span>{t('Kelas reformer & mat')}</span>
            <span>•</span>
            <span>{t('Instruktur bersertifikat')}</span>
          </div>
        </div>
      </section>

      {/* Right Form Panel */}
      <section
        className="flex flex-col items-center justify-center w-full min-w-0 p-3 sm:p-8 lg:p-16"
        aria-labelledby="sign-in-title"
      >
        <div
          className="w-full max-w-[480px] min-w-0 rounded-none border border-ed-line bg-white p-4 sm:p-8 lg:p-10 shadow-none"
          id="auth-form"
        >
          {/* Header Top */}
          <div className="mb-6 sm:mb-8 flex items-center justify-between gap-2 sm:gap-3 border-b border-ed-line pb-4 sm:pb-5">
            <BrandMark className="w-28 sm:w-40 shrink-0" priority />
            <Link
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 sm:gap-2 rounded-none px-2.5 sm:px-3 text-[13px] font-bold text-ed-forest hover:bg-ed-tint transition-colors no-underline"
              href="/"
            >
              <ArrowLeft className="size-3.5 shrink-0" />
              <span>{t('Kembali ke beranda')}</span>
            </Link>
          </div>
          <div className="-mt-3 mb-5 flex justify-end sm:-mt-5">
            <PilihBahasa />
          </div>

          <div className="space-y-2">
            <p className="ed-eyebrow text-ed-green">{t('Member')}</p>
            <h2
              className="ed-display text-2xl sm:text-3xl font-normal tracking-[-0.04em] text-ed-ink"
              id="sign-in-title"
            >
              {t('Masuk ke Daily Dose')}
            </h2>
            <p className="text-sm leading-relaxed text-ed-muted">
              {googleEnabled
                ? t('Gunakan email, username, atau nomor WhatsApp akun Anda, atau lanjutkan dengan Google.')
                : t('Gunakan email, username, atau nomor WhatsApp akun Anda, beserta password.')}
            </p>
          </div>

          <form
            method="post"
            className="mt-6 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              setReference(null);
              setHrGroupErrorCode(null);
              setState('loading');
              void client
                .signInWithPassword(String(form.get('email')), String(form.get('password')), form.get('ingatSaya') === 'on')
                .then(complete)
                .catch(fail);
            }}
          >
            <label className="block space-y-1.5 text-[13px] font-bold text-ed-ink">
              <span>{t('Email, username, atau WhatsApp')}</span>
              <div className="relative flex items-center">
                <input
                  aria-label={t('Email, username, atau WhatsApp')}
                  className="w-full min-h-12 rounded-none border border-ed-border-ui bg-white px-4 py-2.5 text-sm text-ed-ink transition-colors focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
                  name="email"
                  type="text"
                  autoComplete="username"
                  placeholder={t('nama@email.com atau 0812…')}
                  required
                />
              </div>
            </label>

            <label className="block space-y-1.5 text-[13px] font-bold text-ed-ink">
              <span>{t('Password')}</span>
              <div className="relative flex items-center">
                <input
                  className="w-full min-h-12 rounded-none border border-ed-border-ui bg-white px-4 pr-24 py-2.5 text-sm text-ed-ink transition-colors focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  minLength={8}
                  maxLength={128}
                  placeholder={t('Password Anda')}
                  required
                />
                <button
                  aria-pressed={showPassword}
                  className="absolute right-2 inline-flex min-h-[44px] items-center px-3 py-1.5 text-[13px] font-bold text-ed-forest hover:text-ed-deep transition-colors focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? t('Sembunyikan') : t('Tampilkan')}
                </button>
              </div>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 text-xs">
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[13px] font-bold text-ed-ink">
                <input
                  className="size-[18px] shrink-0 accent-dd-forest focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f]"
                  name="ingatSaya"
                  type="checkbox"
                />
                {t('Ingat saya')}
              </label>
              <Link className="inline-flex min-h-[44px] items-center font-bold text-ed-forest hover:underline" href="/forgot-password">
                {t('Lupa password?')}
              </Link>
            </div>

            <button
              className="mt-3 flex min-h-[50px] w-full items-center justify-center rounded-none bg-dd-forest px-5 text-sm font-bold text-white transition-colors hover:bg-ed-deep disabled:bg-ed-line disabled:text-ed-muted active:bg-ed-deep shadow-none"
              disabled={state === 'loading' || !hydrated}
              type="submit"
            >
              {state === 'loading' ? t('Sedang masuk…') : t('Masuk')}
            </button>
          </form>

          {hrGroupError && state === 'idle' && (
            <div className="mt-4">
              <Feedback kind="error">{hrGroupError}</Feedback>
            </div>
          )}
          {state === 'invalid' && (
            <div className="mt-4">
              <Feedback kind="error">
                {t(messages.AUTHENTICATION_REQUIRED)}
              </Feedback>
            </div>
          )}
          {state in messages && (
            <div className="mt-4">
              <Feedback kind="error">
                {t(messages[state as UiFailure])}
                {reference && (state === 'INTERNAL_ERROR' || state === 'SERVICE_UNAVAILABLE')
                  ? ` ${t('Referensi: {ref}.', { ref: reference })}`
                  : ''}
              </Feedback>
            </div>
          )}

          <div className="mt-6 border-t border-ed-line pt-4 text-center space-y-2">
            <p className="text-xs text-ed-muted">
              {t('Baru di Daily Dose?')}{' '}
              <Link
                className="font-bold text-ed-forest hover:underline"
                href={withReturnTo('/register')}
              >
                {t('Buat akun')}
              </Link>
            </p>
            <p className="text-xs text-ed-muted">
              {t('Butuh bantuan?')}{' '}
              <a
                href="https://wa.me/62895329736127"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-ed-forest hover:underline"
              >
                {t('Kirim pesan ke studio lewat WhatsApp')}
              </a>
            </p>
          </div>
          {state === 'success' && (
            <div className="mt-4">
              <Feedback kind="status">{t('Berhasil masuk. Membuka halaman Anda…')}</Feedback>
            </div>
          )}

          {(googleEnabled || hrGroupEnabled) && (
            <div className="my-6 flex items-center gap-4 text-[13px] font-bold text-ed-muted before:h-px before:flex-1 before:bg-ed-line after:h-px after:flex-1 after:bg-ed-line">
              {t('atau')}
            </div>
          )}
          {googleEnabled && (
            <GoogleIdentityButton returnTo={returnTo || '/workspace'} />
          )}
          {hrGroupEnabled && (
            <a
              className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none border border-ed-border-ui bg-white px-5 text-sm font-bold text-ed-ink no-underline transition-colors hover:bg-ed-tint focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f] motion-reduce:transition-none"
              href={hrGroupStartHref(returnTo)}
            >
              <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-ed-forest" />
              {t('Masuk dengan HR Group')}
            </a>
          )}

          <div className="mt-6 border-t border-ed-line pt-4 text-xs leading-relaxed text-ed-muted">
            <strong className="block font-semibold text-ed-ink">{t('Akun Anda privat')}</strong>
            {t('Data Anda dienkripsi, dan staf hanya melihat yang dibutuhkan perannya di studio Anda.')}
          </div>
        </div>
      </section>
    </main>
  );
}
