import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { dekripsi, enkripsi } from '../notifications/wa-tertaut-kunci';

/**
 * DOKU Checkout (API non-SNAP). Tanda tangan sesuai pustaka resmi DOKU (`jokul-nodejs-library`):
 * `HMACSHA256=` + base64(HMAC-SHA256(SecretKey, komponen)), komponen dipisah baris baru:
 * Client-Id, Request-Id, Request-Timestamp, Request-Target (jalur), dan Digest (base64 SHA-256 badan)
 * untuk permintaan berbadan. Permintaan GET (cek status) tanpa baris Digest.
 */
export const DOKU_CHECKOUT_PATH = '/checkout/v1/payment';
export const DOKU_NOTIFY_PATH = '/api/v1/payments/doku/notify';
export const LINGKUNGAN_DOKU = ['SANDBOX', 'PRODUCTION'] as const;
export type LingkunganDoku = (typeof LINGKUNGAN_DOKU)[number];

/** QRIS dulu, lalu VA bank besar. Bisa diganti lewat env DOKU_PAYMENT_METHODS (dipisah koma). */
const METODE_BAWAAN = [
  'QRIS',
  'VIRTUAL_ACCOUNT_BCA',
  'VIRTUAL_ACCOUNT_BANK_MANDIRI',
  'VIRTUAL_ACCOUNT_BRI',
  'VIRTUAL_ACCOUNT_BNI',
  'VIRTUAL_ACCOUNT_BANK_PERMATA',
  'VIRTUAL_ACCOUNT_DOKU',
];

export function metodeBayarDoku(env: NodeJS.ProcessEnv = process.env): string[] {
  const daftar = (env.DOKU_PAYMENT_METHODS ?? '')
    .split(',')
    .map((m) => m.trim().toUpperCase())
    .filter((m) => /^[A-Z_]{3,64}$/u.test(m));
  return daftar.length > 0 ? [...new Set(daftar)] : METODE_BAWAAN;
}

export function baseUrlDoku(lingkungan: string, env: NodeJS.ProcessEnv = process.env): string {
  // Hanya untuk uji lokal dengan server DOKU tiruan.
  const timpa = env.DOKU_API_BASE_URL?.trim().replace(/\/+$/u, '');
  if (timpa) return timpa;
  return lingkungan === 'PRODUCTION' ? 'https://api.doku.com' : 'https://api-sandbox.doku.com';
}

/** Kunci enkripsi Secret Key DOKU dari env DOKU_KEY (minimal 32 karakter). */
export function kunciDoku(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const rahasia = env.DOKU_KEY?.trim();
  if (!rahasia || rahasia.length < 32) return null;
  return createHash('sha256').update(`dailydose:doku:${rahasia}`).digest();
}

export const sandiRahasia = (secret: string, kunci: Buffer) => enkripsi(secret, kunci);
export const bukaRahasia = (sandi: string, kunci: Buffer) => dekripsi(sandi, kunci);

/** Format waktu yang diminta DOKU: ISO 8601 UTC tanpa milidetik, mis. 2026-12-21T08:00:00Z. */
export const waktuDoku = (date = new Date()) => `${date.toISOString().slice(0, 19)}Z`;

export const digestDoku = (badan: string | Buffer) => createHash('sha256').update(badan).digest('base64');

export function tandaTanganDoku(input: {
  clientId: string;
  requestId: string;
  timestamp: string;
  target: string;
  secret: string;
  badan?: string | Buffer;
}): string {
  const baris = [
    `Client-Id:${input.clientId}`,
    `Request-Id:${input.requestId}`,
    `Request-Timestamp:${input.timestamp}`,
    `Request-Target:${input.target}`,
  ];
  if (input.badan !== undefined) baris.push(`Digest:${digestDoku(input.badan)}`);
  return `HMACSHA256=${createHmac('sha256', input.secret).update(baris.join('\n'), 'utf8').digest('base64')}`;
}

/** Perbandingan constant-time; panjang beda langsung ditolak. */
export function tandaTanganCocok(diharapkan: string, diterima: string | undefined): boolean {
  if (!diterima) return false;
  const a = Buffer.from(diharapkan, 'utf8');
  const b = Buffer.from(diterima, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nomor invoice DOKU: nomor pesanan + urutan percobaan, hanya huruf, angka, dan tanda hubung. */
export function invoiceDoku(nomorPesanan: string, urutan: number): string {
  const dasar = nomorPesanan.replace(/[^A-Za-z0-9-]/gu, '').slice(0, 56) || 'DD';
  return `${dasar}-D${urutan}`;
}

/** Client ID DOKU berbentuk seperti `BRN-0201-1234567890` atau `MCH-...`; dibatasi agar aman di log dan SQL. */
export const CLIENT_ID_DOKU = /^[A-Za-z0-9_-]{4,64}$/u;

