import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api-client';

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('apiFetch memperpanjang sesi saat token akses kedaluwarsa', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('401 → satu refresh untuk banyak permintaan bersamaan → permintaan diulang dan berhasil', async () => {
    let segar = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        await new Promise((r) => setTimeout(r, 10));
        segar = true;
        return json(200, { ok: true });
      }
      return segar ? json(200, { url }) : json(401, { error: { code: 'AUTHENTICATION_REQUIRED' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([apiFetch<{ url: string }>('/me/social'), apiFetch<{ url: string }>('/me/bookings')]);
    expect(a.url).toContain('/api/v1/me/social');
    expect(b.url).toContain('/api/v1/me/bookings');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('refresh gagal: galat 401 asli diteruskan, tidak berulang tanpa henti', async () => {
    await new Promise((r) => setTimeout(r, 1_100)); // tunggu hasil refresh sebelumnya kedaluwarsa
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/auth/refresh') ? json(401) : json(401, { error: { code: 'AUTHENTICATION_REQUIRED' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiFetch('/me/social')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rute /auth/* tidak memicu refresh otomatis', async () => {
    await new Promise((r) => setTimeout(r, 1_100));
    const fetchMock = vi.fn(async () => json(401));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiFetch('/auth/password/sessions', { method: 'POST', body: '{}' })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
