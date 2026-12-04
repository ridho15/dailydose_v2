import { Logger } from '@nestjs/common';
import { bacaOpsional, tabelOpsionalAda } from '../foundation/tabel-opsional';
import { KAMUS_SERVER } from './kamus-server';

/**
 * Bahasa pesan yang dikirim server ke seseorang (notifikasi aplikasi, WhatsApp, email): bahasa
 * tampilan yang disimpan akunnya di tabel tambahan `preferensi_bahasa`. Tanpa pilihan (atau selama
 * tabelnya belum dibuat) semua pesan tetap berbahasa Indonesia, persis seperti sebelumnya.
 */
export type Bahasa = 'id' | 'en' | 'zh';
export const DAFTAR_BAHASA: readonly Bahasa[] = ['id', 'en', 'zh'];
export const TABEL_PREFERENSI_BAHASA = 'preferensi_bahasa';

export const bahasaValid = (nilai: unknown): nilai is Bahasa =>
  typeof nilai === 'string' && (DAFTAR_BAHASA as readonly string[]).includes(nilai);

/** Nilai variabel: teks biasa, angka, teks lain yang ikut diterjemahkan, atau penyusun per bahasa (mis. tanggal). */
export type NilaiVariabel = string | number | null | undefined | TeksServer | ((bahasa: Bahasa) => string);
export type VariabelServer = Record<string, NilaiVariabel>;

/**
 * Pesan yang belum dirender: `t` adalah templat Indonesia (sekaligus kunci `KAMUS_SERVER`) dengan
 * placeholder `{variabel}`. Dirender per penerima oleh `teksUntuk`.
 */
export interface TeksServer {
  readonly t: string;
  readonly v?: VariabelServer;
}
export type TeksAtauString = string | TeksServer;

export const teks = (t: string, v?: VariabelServer): TeksServer => ({ t, v });
export const adalahTeks = (x: unknown): x is TeksServer =>
  typeof x === 'object' && x !== null && typeof (x as TeksServer).t === 'string';

const logger = new Logger('BahasaServer');
const sudahDilaporkan = new Set<string>();
const PLACEHOLDER = /\{(\w+)\}/g;

function nilaiUntuk(bahasa: Bahasa, nilai: NilaiVariabel): string {
  if (nilai === null || nilai === undefined) return '';
  if (typeof nilai === 'function') return nilai(bahasa);
  if (adalahTeks(nilai)) return terjemahkanServer(bahasa, nilai.t, nilai.v);
  return String(nilai);
}

/**
 * Merender templat ke bahasa `bahasa`. Bahasa Indonesia memakai templat apa adanya (keluaran sama
 * persis dengan teks lama); templat yang belum ada di kamus jatuh ke bahasa Indonesia dan dicatat
 * sekali di log, tidak pernah kosong.
 */
export function terjemahkanServer(bahasa: Bahasa, templateId: string, vars?: VariabelServer): string {
  let sumber = templateId;
  if (bahasa !== 'id') {
    const entri = KAMUS_SERVER[templateId];
    if (entri) sumber = entri[bahasa];
    else if (!sudahDilaporkan.has(templateId)) {
      sudahDilaporkan.add(templateId);
      logger.warn(`Teks server belum ada di kamus, dikirim dalam bahasa Indonesia: ${JSON.stringify(templateId.slice(0, 80))}`);
    }
  }
  if (!vars) return sumber;
  return sumber.replace(PLACEHOLDER, (asli, nama: string) => (nama in vars ? nilaiUntuk(bahasa, vars[nama]) : asli));
}

/** Semua variabel dirender ke string untuk satu bahasa (untuk penyusun templat lama `{{variabel}}`). */
export function variabelUntuk(bahasa: Bahasa, vars: VariabelServer): Record<string, string> {
  const hasil: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) hasil[k] = nilaiUntuk(bahasa, v);
  return hasil;
}

/** Teks siap kirim untuk satu bahasa; string biasa dianggap sudah final (tidak diterjemahkan). */
export const teksUntuk = (bahasa: Bahasa, x: TeksAtauString): string =>
  typeof x === 'string' ? x : terjemahkanServer(bahasa, x.t, x.v);

type DbBahasa = {
  preferensiBahasa?: { findUnique?: (args: unknown) => Promise<{ bahasa: string } | null> };
};

/**
 * Bahasa pilihan akun `userId`; 'id' bila belum memilih, tabel belum ada, db tiruan tanpa model ini,
 * atau pembacaan gagal (bahasa tidak boleh menggagalkan pengiriman pesan).
 */
export async function bahasaPengguna(db: unknown, userId: string | null | undefined): Promise<Bahasa> {
  const model = (db as DbBahasa | null | undefined)?.preferensiBahasa;
  if (!userId || typeof model?.findUnique !== 'function') return 'id';
  try {
    if (!(await tabelOpsionalAda(db, TABEL_PREFERENSI_BAHASA))) return 'id';
    const row = await bacaOpsional(
      TABEL_PREFERENSI_BAHASA,
      () => model.findUnique!({ where: { userId }, select: { bahasa: true } }),
      null,
    );
    return bahasaValid(row?.bahasa) ? row.bahasa : 'id';
  } catch (error) {
    logger.warn(`Bahasa akun ${userId} tidak terbaca, memakai bahasa Indonesia: ${(error as Error).message}`);
    return 'id';
  }
}

/** `bahasaPengguna` dengan cache per pemanggilan (mis. satu siaran ke banyak penerima). */
export function penyelesaiBahasa(db: unknown): (userId: string | null | undefined) => Promise<Bahasa> {
  const cache = new Map<string, Promise<Bahasa>>();
  return (userId) => {
    if (!userId) return Promise.resolve('id');
    let hasil = cache.get(userId);
    if (!hasil) {
      hasil = bahasaPengguna(db, userId);
      cache.set(userId, hasil);
    }
    return hasil;
  };
}

/** Locale Intl untuk tanggal/angka di pesan server. */
export const localeServer = (bahasa: Bahasa) => (bahasa === 'en' ? 'en-GB' : bahasa === 'zh' ? 'zh-CN' : 'id-ID');

/** Penyusun tanggal per bahasa untuk dipakai sebagai nilai variabel (`id` tetap memakai format lama). */
export const tanggalServer =
  (tanggal: Date, opsi: Intl.DateTimeFormatOptions) =>
  (bahasa: Bahasa): string =>
    new Intl.DateTimeFormat(localeServer(bahasa), opsi).format(tanggal);
