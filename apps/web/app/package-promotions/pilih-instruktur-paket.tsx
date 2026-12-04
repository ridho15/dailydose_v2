'use client';

import { AsyncMultiSearchSelect, type SearchSelectOption } from '../components/forms';
import { instructorClient } from '../instructors/instructor-client';
import { useBahasa } from '../lib/bahasa';

/**
 * Paket khusus instruktur: kosong = paket bisa dipakai di kelas instruktur mana pun. Daftar instruktur
 * dicari di server (bisa ratusan akun), jadi memakai pencarian bertahap, bukan dropdown statis.
 */
export function PilihInstrukturPaket({
  value,
  onChange,
}: {
  value: SearchSelectOption[];
  onChange(next: SearchSelectOption[]): void;
}) {
  const { t } = useBahasa();
  return (
    <AsyncMultiSearchSelect
      label={t('Khusus instruktur')}
      description={
        value.length
          ? t('Paket ini hanya bisa dipakai di kelas yang diajar instruktur terpilih.')
          : t('Kosongkan bila paket bisa dipakai di kelas instruktur mana pun.')
      }
      placeholder={t('Cari dan pilih instruktur')}
      value={value.map((item) => item.id)}
      selectedOptions={value}
      loadOptions={async (query, cursor) => {
        const page = await instructorClient.list({ q: query.trim() || undefined, cursor });
        return {
          items: page.items
            .filter((item) => item.status === 'ACTIVE')
            .map((item) => ({
              id: item.id,
              label: item.displayName,
              description: item.assignments.map((a) => a.branch.name).join(', ') || undefined,
            })),
          nextCursor: page.page.nextCursor ?? undefined,
        };
      }}
      onChange={(_ids, options) => onChange(options)}
    />
  );
}

/** Dari data paket (API) ke pilihan yang dipahami pemilih. */
export const instrukturKePilihan = (list?: Array<{ id: string; displayName: string }> | null): SearchSelectOption[] =>
  (list ?? []).map((item) => ({ id: item.id, label: item.displayName }));
