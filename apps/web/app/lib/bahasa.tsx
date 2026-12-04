'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KAMUS } from './kamus';
import { simpanBahasaAkun } from '../api-clients/bahasa-akun-client';

/**
 * Bahasa tampilan (keputusan pemilik 30 November 2026): Indonesia (bawaan), Inggris, Mandarin.
 * Bisa diganti kapan saja dari tombol bahasa di header; pilihan disimpan di cookie `dd_bahasa`
 * (1 tahun) supaya tetap sama di kunjungan berikutnya, untuk tamu maupun yang sudah login.
 *
 * Saat login, pilihan juga disimpan ke akun (PUT /me/language); browser tanpa cookie memakai bahasa
 * akun dari sesi (`terapkanBahasaAkun`, dipanggil session-client setelah /me berhasil).
 *
 * Teks sumber di kode tetap bahasa Indonesia. `t('Teks Indonesia')` mengembalikan terjemahan dari
 * `KAMUS`; teks yang belum diterjemahkan tetap tampil dalam bahasa Indonesia (tidak pernah kosong).
 */
export type Bahasa = 'id' | 'en' | 'zh';
export const PILIHAN_BAHASA: Array<{ kode: Bahasa; label: string; nama: string; htmlLang: string }> = [
  { kode: 'id', label: 'ID', nama: 'Bahasa Indonesia', htmlLang: 'id' },
  { kode: 'en', label: 'EN', nama: 'English', htmlLang: 'en' },
  { kode: 'zh', label: '中文', nama: '中文（简体）', htmlLang: 'zh-Hans' },
];
/** Locale untuk Intl.DateTimeFormat / NumberFormat sesuai bahasa tampilan. */
export const localeIntl = (b: Bahasa) => (b === 'en' ? 'en-GB' : b === 'zh' ? 'zh-CN' : 'id-ID');
const COOKIE = 'dd_bahasa';
const SETAHUN = 365 * 24 * 60 * 60;

export type Variabel = Record<string, string | number>;
export type Terjemah = (teks: string, variabel?: Variabel) => string;

const isi = (teks: string, variabel?: Variabel) =>
  variabel ? teks.replace(/\{(\w+)\}/g, (asli, k: string) => (k in variabel ? String(variabel[k]) : asli)) : teks;

/**
 * Indeks teks Inggris → kunci Indonesia: konten CMS lama yang tersimpan dalam bahasa Inggris (mis. slide
 * hero bawaan) tetap bisa tampil dalam bahasa Indonesia atau Mandarin bila teksnya ada di kamus.
 */
const DARI_INGGRIS = new Map(Object.entries(KAMUS).map(([id, e]) => [e.en, id]));

/** Buang penanda konteks: `'Masuk||uang'` tampil sebagai "Masuk" dalam bahasa Indonesia. */
const tanpaKonteks = (teks: string) => {
  const i = teks.indexOf('||');
  return i < 0 ? teks : teks.slice(0, i);
};

/**
 * Terjemahan murni (dipakai juga di luar React dan di tes). Kata yang artinya bergantung konteks diberi
 * penanda `||konteks` di kuncinya, mis. `t('Masuk||uang')` (Money in) vs `t('Masuk')` (Sign in).
 */
export function terjemahkan(bahasa: Bahasa, teks: string, variabel?: Variabel): string {
  const kunci = KAMUS[teks] ? teks : (DARI_INGGRIS.get(teks) ?? teks);
  if (bahasa === 'id') return isi(tanpaKonteks(kunci), variabel);
  return isi(KAMUS[kunci]?.[bahasa] ?? tanpaKonteks(teks), variabel);
}

/**
 * Bahasa aktif untuk kode di luar komponen React (mis. fungsi pesan galat di `api-clients`).
 * Diperbarui oleh BahasaProvider; bawaan bahasa Indonesia.
 */
let bahasaSaatIni: Bahasa = 'id';
export const bahasaAktif = (): Bahasa => bahasaSaatIni;
/** `t()` untuk kode non-React: menerjemahkan ke bahasa aktif saat dipanggil. */
export const tr: Terjemah = (teks, variabel) => terjemahkan(bahasaSaatIni, teks, variabel);

/** Bahasa tersimpan di cookie; null bila belum pernah memilih. */
export function bacaBahasaCookie(cookie: string): Bahasa | null {
  const nilai = /(?:^|;\s*)dd_bahasa=(id|en|zh)(?:;|$)/.exec(cookie)?.[1];
  return (nilai as Bahasa | undefined) ?? null;
}

const EVENT_BAHASA_AKUN = 'dd-bahasa-akun';
const bahasaValid = (b: unknown): b is Bahasa => b === 'id' || b === 'en' || b === 'zh';
const tulisCookie = (b: Bahasa) => {
  try {
    document.cookie = `${COOKIE}=${b}; Path=/; Max-Age=${SETAHUN}; SameSite=Lax`;
  } catch {
    // Cookie diblokir: pilihan tetap berlaku sampai halaman ditutup.
  }
};

/** True selama ada sesi login yang dimuat: ganti bahasa juga disimpan ke akun. */
let akunMasuk = false;

/**
 * Dipanggil setelah sesi (/me) dimuat. Bila browser belum pernah memilih bahasa (tanpa cookie) dan
 * akun punya bahasa tersimpan, bahasa akun dipakai dan dicatat di cookie. Pilihan di browser ini
 * (cookie) selalu didahulukan.
 */
export function terapkanBahasaAkun(bahasaAkun: Bahasa | null | undefined): void {
  akunMasuk = true;
  if (typeof document === 'undefined' || !bahasaValid(bahasaAkun)) return;
  if (bacaBahasaCookie(document.cookie)) return;
  tulisCookie(bahasaAkun);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Bahasa>(EVENT_BAHASA_AKUN, { detail: bahasaAkun }));
}

/** Dipanggil saat logout / sesi berakhir: ganti bahasa berikutnya tidak lagi dikirim ke akun. */
export function tandaiKeluarAkun(): void {
  akunMasuk = false;
}

type Konteks = { bahasa: Bahasa; setBahasa: (b: Bahasa) => void; t: Terjemah };
const BahasaContext = createContext<Konteks | null>(null);

export function BahasaProvider({ children, awal = 'id' }: { children: ReactNode; awal?: Bahasa }) {
  const [bahasa, setState] = useState<Bahasa>(awal);

  // Server selalu merender bahasa Indonesia; pilihan tersimpan diterapkan setelah hidrasi.
  useEffect(() => {
    const tersimpan = bacaBahasaCookie(document.cookie);
    if (tersimpan && tersimpan !== bahasa) setState(tersimpan);
    // Bahasa akun yang diterapkan setelah sesi dimuat (browser belum punya cookie).
    const dariAkun = (e: Event) => {
      const b = (e as CustomEvent<unknown>).detail;
      if (bahasaValid(b)) setState(b);
    };
    window.addEventListener(EVENT_BAHASA_AKUN, dariAkun);
    return () => window.removeEventListener(EVENT_BAHASA_AKUN, dariAkun);
  }, []);

  // Disetel saat render supaya `tr()` di fungsi non-React langsung memakai bahasa yang sedang tampil.
  bahasaSaatIni = bahasa;

  useEffect(() => {
    document.documentElement.lang = PILIHAN_BAHASA.find((p) => p.kode === bahasa)!.htmlLang;
  }, [bahasa]);

  const setBahasa = useCallback((b: Bahasa) => {
    setState(b);
    tulisCookie(b);
    if (akunMasuk) simpanBahasaAkun(b);
  }, []);

  const nilai = useMemo<Konteks>(() => ({ bahasa, setBahasa, t: (teks, v) => terjemahkan(bahasa, teks, v) }), [bahasa, setBahasa]);
  return <BahasaContext.Provider value={nilai}>{children}</BahasaContext.Provider>;
}

/** Di luar provider (mis. tes komponen tunggal) jatuh ke bahasa Indonesia. */
export function useBahasa(): Konteks {
  return (
    useContext(BahasaContext) ?? {
      bahasa: 'id',
      setBahasa: () => undefined,
      t: (teks, v) => terjemahkan('id', teks, v),
    }
  );
}
