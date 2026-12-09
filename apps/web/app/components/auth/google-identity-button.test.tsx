import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GoogleIdentityButton } from './google-identity-button';

describe('GoogleIdentityButton (via HR Group Keycloak OIDC)', () => {
  it('mengarahkan tombol Lanjutkan dengan Google ke endpoint HR Group Keycloak dengan idp=google', () => {
    render(<GoogleIdentityButton returnTo="/workspace" />);
    const link = screen.getByRole('link', { name: 'Lanjutkan dengan Google' });
    expect(link).toHaveAttribute('href', '/api/v1/auth/hr-group/start?returnTo=%2Fworkspace&idp=google');
    expect(document.querySelector('script[data-google-identity]')).toBeNull();
  });

  it('mendukung teks Daftar dengan Google dan membaca returnTo dari URL bila tidak diberikan', () => {
    window.history.replaceState({}, '', '/register?returnTo=%2Fclasses');
    render(<GoogleIdentityButton text="signup_with" />);
    const link = screen.getByRole('link', { name: 'Daftar dengan Google' });
    expect(link).toHaveAttribute('href', '/api/v1/auth/hr-group/start?returnTo=%2Fclasses&idp=google');
    window.history.replaceState({}, '', '/');
  });
});
