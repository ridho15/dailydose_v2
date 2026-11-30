import { formatRupiah } from '../lib/formatters';
import { useBahasa } from '../lib/bahasa';

/** Honor bulan berjalan; `null` berarti peran ini tidak berhak melihat nominal (bukan Rp 0). */
export function InstructorHonor({
  total,
  unverified,
}: {
  total: number | null;
  unverified: number | null;
}) {
  const { t } = useBahasa();
  if (total === null) {
    return (
      <span className="text-dd-muted" title={t('Nominal honor hanya untuk peran dengan akses honor.')}>
        —
      </span>
    );
  }
  return (
    <span className="grid">
      <span className="font-semibold text-dd-ink">{formatRupiah(total)}</span>
      {unverified ? (
        <span className="text-xs font-medium text-dd-warning">
          {t('{nominal} belum terverifikasi', { nominal: formatRupiah(unverified) })}</span>
      ) : null}
    </span>
  );
}
