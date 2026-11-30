'use client';

import { Languages } from 'lucide-react';
import { PILIHAN_BAHASA, useBahasa, type Bahasa } from '../lib/bahasa';

/**
 * Pilihan bahasa di header (selalu terlihat): ikon globe + kode bahasa aktif. Memakai <select>
 * bawaan supaya satu ketukan di HP membuka daftar bahasa dan bisa dipakai dengan keyboard.
 */
export function PilihBahasa({ className = '', gelap = false }: { className?: string; gelap?: boolean }) {
  const { bahasa, setBahasa } = useBahasa();
  return (
    <label
      // `className` boleh mengatur tampilan (mis. "hidden sm:inline-flex"); bawaannya inline-flex.
      className={`relative min-h-11 shrink-0 items-center rounded-dd-md border ${gelap ? 'border-white/40 text-white' : 'border-dd-line bg-white text-dd-ink'} ${className || 'inline-flex'}`}
    >
      <Languages className="pointer-events-none absolute left-2 size-4 sm:left-2.5" aria-hidden="true" />
      {/* i18n-abaikan: label sengaja tiga bahasa supaya bisa ditemukan apa pun bahasa aktifnya */}
      <span className="sr-only">Bahasa / Language / 语言</span>
      <select
        value={bahasa}
        onChange={(e) => setBahasa(e.target.value as Bahasa)}
        className={`min-h-11 cursor-pointer appearance-none rounded-dd-md bg-transparent py-1 pl-7 pr-2 text-sm sm:pl-8 sm:pr-2.5 font-semibold ${gelap ? 'text-white' : 'text-dd-ink'}`}
      >
        {PILIHAN_BAHASA.map((p) => (
          // Label pendek supaya muat di header HP; nama lengkap untuk pembaca layar.
          <option key={p.kode} value={p.kode} lang={p.htmlLang} aria-label={p.nama} className="text-dd-ink">
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}
