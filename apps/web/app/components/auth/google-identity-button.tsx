'use client';

import type { IdentityClient } from '@/api-clients/identity-client';
import { setSessionHint } from '@/api-clients/session-client';
import { useBahasa } from '../../lib/bahasa';
import { hrGroupStartHref } from '../../lib/hr-group';
import { useReturnTo } from '../../lib/return-to';

export interface GoogleIdentityButtonProps {
  client?: IdentityClient;
  onComplete?(): Promise<void>;
  onFailure?(error: unknown): void;
  returnTo?: string;
  text?: 'continue_with' | 'signin_with' | 'signup_with';
  width?: number;
  className?: string;
}

const LABELS = {
  continue_with: 'Lanjutkan dengan Google',
  signin_with: 'Masuk dengan Google',
  signup_with: 'Daftar dengan Google',
} as const;

function GoogleMark() {
  return (
    <svg aria-hidden="true" className="size-[18px] shrink-0" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.02c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.12A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.26A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.55.38-2.26V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.12Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.28 6.62l4 3.12c.95-2.85 3.6-4.97 6.72-4.97Z"
      />
    </svg>
  );
}

/**
 * Tombol Google pada halaman masuk/daftar. Alurnya dialihkan lewat OIDC HR Group Keycloak
 * (`kc_idp_hint=google`) agar sesi tetap terpusat di Keycloak dan tidak bergantung pada origin GIS.
 */
export function GoogleIdentityButton({
  returnTo,
  text = 'continue_with',
  className = '',
}: GoogleIdentityButtonProps) {
  const { t } = useBahasa();
  const { returnTo: urlReturnTo } = useReturnTo();
  const target = returnTo || urlReturnTo || '/account';
  const label = t(LABELS[text]);

  return (
    <a
      href={hrGroupStartHref(target, 'google')}
      onClick={() => setSessionHint()}
      className={`flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-none border border-ed-border-ui bg-white px-5 text-sm font-bold text-ed-ink no-underline transition-colors hover:bg-ed-tint focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#09371f] motion-reduce:transition-none ${className}`}
    >
      <GoogleMark />
      <span>{label}</span>
    </a>
  );
}
