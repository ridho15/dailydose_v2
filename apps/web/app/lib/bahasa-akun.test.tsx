import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BahasaProvider, bacaBahasaCookie, tandaiKeluarAkun, terapkanBahasaAkun } from './bahasa';
import { PilihBahasa } from '../components/pilih-bahasa';
import { browserSessionClient } from '../api-clients/session-client';

const hapusCookie = () => {
  document.cookie = 'dd_bahasa=; Path=/; Max-Age=0';
};
const panggilanBahasa = (fetchTiruan: ReturnType<typeof vi.fn>) =>
  fetchTiruan.mock.calls.filter(([url]) => String(url).endsWith('/me/language'));

describe('Bahasa mengikuti akun', () => {
  let fetchTiruan: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    hapusCookie();
    tandaiKeluarAkun();
    fetchTiruan = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchTiruan);
  });

  afterEach(() => {
    hapusCookie();
    tandaiKeluarAkun();
    vi.unstubAllGlobals();
  });

  it('ganti bahasa saat login juga menyimpan ke akun (PUT /me/language)', async () => {
    const user = userEvent.setup();
    render(
      <BahasaProvider>
        <PilihBahasa />
      </BahasaProvider>,
    );
    terapkanBahasaAkun(null); // sesi login dimuat, akun belum memilih bahasa
    await user.selectOptions(screen.getByRole('combobox', { name: /Language/ }), 'en');
    const put = panggilanBahasa(fetchTiruan);
    expect(put).toHaveLength(1);
    expect(put[0]![0]).toBe('/api/v1/me/language');
    expect(put[0]![1]).toMatchObject({ method: 'PUT', credentials: 'include', body: JSON.stringify({ bahasa: 'en' }) });
    expect(bacaBahasaCookie(document.cookie)).toBe('en');
  });

  it('tamu (belum login) atau setelah keluar: ganti bahasa hanya di cookie, tanpa PUT', async () => {
    const user = userEvent.setup();
    render(
      <BahasaProvider>
        <PilihBahasa />
      </BahasaProvider>,
    );
    await user.selectOptions(screen.getByRole('combobox', { name: /Language/ }), 'zh');
    expect(panggilanBahasa(fetchTiruan)).toHaveLength(0);
    expect(bacaBahasaCookie(document.cookie)).toBe('zh');
  });

  it('PUT gagal (jaringan putus) tidak mengganggu pergantian bahasa', async () => {
    fetchTiruan.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    render(
      <BahasaProvider>
        <PilihBahasa />
      </BahasaProvider>,
    );
    terapkanBahasaAkun('id');
    await user.selectOptions(screen.getByRole('combobox', { name: /Language/ }), 'zh');
    expect(screen.getByRole('combobox', { name: /Language/ })).toHaveValue('zh');
  });

  it('browser tanpa cookie memakai bahasa tersimpan di akun saat sesi dimuat', async () => {
    render(
      <BahasaProvider>
        <PilihBahasa />
      </BahasaProvider>,
    );
    const pilih = screen.getByRole('combobox', { name: /Language/ });
    expect(pilih).toHaveValue('id');
    act(() => terapkanBahasaAkun('zh'));
    expect(pilih).toHaveValue('zh');
    expect(bacaBahasaCookie(document.cookie)).toBe('zh');
    expect(document.documentElement.lang).toBe('zh-Hans');
    // Menerapkan bahasa akun bukan pilihan baru: tidak dikirim balik ke akun.
    expect(panggilanBahasa(fetchTiruan)).toHaveLength(0);
  });

  it('cookie di browser ini didahulukan daripada bahasa akun', () => {
    document.cookie = 'dd_bahasa=en; Path=/';
    render(
      <BahasaProvider>
        <PilihBahasa />
      </BahasaProvider>,
    );
    act(() => terapkanBahasaAkun('zh'));
    expect(screen.getByRole('combobox', { name: /Language/ })).toHaveValue('en');
    expect(bacaBahasaCookie(document.cookie)).toBe('en');
  });

  it('session-client menerapkan `bahasa` dari /me', async () => {
    fetchTiruan.mockImplementation(async () =>
      new Response(
        JSON.stringify({
          id: 'u-1',
          displayName: 'Rina',
          roles: ['CUSTOMER'],
          branchIds: [],
          capabilities: [],
          branches: [],
          sessionExpiresAt: '2026-12-31T00:00:00.000Z',
          bahasa: 'en',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const sesi = await browserSessionClient.me();
    expect(sesi.bahasa).toBe('en');
    expect(bacaBahasaCookie(document.cookie)).toBe('en');
  });
});
