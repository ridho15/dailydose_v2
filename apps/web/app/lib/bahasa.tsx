'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KAMUS } from './kamus';

/**
 * Bahasa tampilan (keputusan pemilik 30 November 2026): Indonesia (bawaan), Inggris, Mandarin.
 * Bisa diganti kapan saja dari tombol bahasa di header; pilihan disimpan di cookie `dd_bahasa`
 * (1 tahun) supaya tetap sama di kunjungan berikutnya, untuk tamu maupun yang sudah login.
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

/** Terjemahan murni (dipakai juga di luar React dan di tes). */
export function terjemahkan(bahasa: Bahasa, teks: string, variabel?: Variabel): string {
  const kunci = KAMUS[teks] ? teks : (DARI_INGGRIS.get(teks) ?? teks);
  if (bahasa === 'id') return isi(kunci, variabel);
  return isi(KAMUS[kunci]?.[bahasa] ?? teks, variabel);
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

type Konteks = { bahasa: Bahasa; setBahasa: (b: Bahasa) => void; t: Terjemah };
const BahasaContext = createContext<Konteks | null>(null);

export function BahasaProvider({ children, awal = 'id' }: { children: ReactNode; awal?: Bahasa }) {
  const [bahasa, setState] = useState<Bahasa>(awal);

  // Server selalu merender bahasa Indonesia; pilihan tersimpan diterapkan setelah hidrasi.
  useEffect(() => {
    const tersimpan = bacaBahasaCookie(document.cookie);
    if (tersimpan && tersimpan !== bahasa) setState(tersimpan);
  }, []);

  // Disetel saat render supaya `tr()` di fungsi non-React langsung memakai bahasa yang sedang tampil.
  bahasaSaatIni = bahasa;

  useEffect(() => {
    document.documentElement.lang = PILIHAN_BAHASA.find((p) => p.kode === bahasa)!.htmlLang;
  }, [bahasa]);

  const setBahasa = useCallback((b: Bahasa) => {
    setState(b);
    try {
      document.cookie = `${COOKIE}=${b}; Path=/; Max-Age=${SETAHUN}; SameSite=Lax`;
    } catch {
      // Cookie diblokir: pilihan tetap berlaku sampai halaman ditutup.
    }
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
