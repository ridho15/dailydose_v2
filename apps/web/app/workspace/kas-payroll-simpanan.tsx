import type { KasPayrollSimpanan } from '../api-clients/keuangan-client';
import { tr, useBahasa } from '../lib/bahasa';

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;

/** Ringkasan satu baris untuk kartu: saldo awal, masuk, honor ditransfer, pembalikan. */
export function catatanKasPayroll(kas: KasPayrollSimpanan): string {
  const balik = kas.total.keluarBalikRp
    ? ` · ${tr('pembatalan/refund {nominal}', { nominal: rp(kas.total.keluarBalikRp) })}`
    : '';
  return `${tr('Saldo awal {awal} · masuk {masuk} · honor ditransfer {honor}', {
    awal: rp(kas.total.saldoAwalRp),
    masuk: rp(kas.total.masukRp),
    honor: rp(kas.total.keluarPayrollRp),
  })}${balik}`;
}

/**
 * Kas payroll simpanan per cabang satu bulan. Masuk dari modal paket terjual; keluar untuk honor
 * instruktur yang dicatat sudah ditransfer (menurut tanggal transfer) dan pembalikan modal (pembelian
 * dibatalkan atau di-refund). Honor tidak mengurangi laba, hanya saldo kas ini. Honor terhutang =
 * honor bulan ini yang belum ditransfer, supaya sisa kewajiban terlihat.
 */
export function KasPayrollSimpananTabel({
  kas,
  judul,
  judulId = 'kas-payroll-title',
}: {
  kas: KasPayrollSimpanan;
  judul?: string;
  judulId?: string;
}) {
  const { t } = useBahasa();
  if (!kas.berlaku) return null;
  const adaBalik = kas.total.keluarBalikRp > 0;
  // Server lama belum mengirim honor terhutang: kolomnya tidak ditampilkan daripada menampilkan Rp 0 palsu.
  const adaTerhutang = kas.total.honorTerhutangRp !== undefined;
  const baris = kas.cabang.length > 1 ? [...kas.cabang, { ...kas.total, branchId: 'total', branchName: t('Total') }] : kas.cabang;
  return (
    <section aria-labelledby={judulId} className="space-y-2">
      <h3 id={judulId} className="m-0 text-lg font-semibold">
        {judul ?? t('Kas payroll simpanan')}
      </h3>
      <p className="m-0 text-sm text-dd-muted">
        {t('Masuk dari modal paket terjual. Honor instruktur yang dicatat sudah ditransfer keluar dari kas ini pada bulan tanggal transfernya, dan tidak mengurangi laba.')}
      </p>
      <div className="overflow-x-auto rounded-dd-lg border border-dd-line bg-white px-5">
        <table className="w-full min-w-[760px] text-[15px]">
          <thead className="text-sm text-dd-muted">
            <tr className="border-b border-dd-line">
              <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-left font-medium">
                {t('Cabang')}
              </th>
              <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-right font-medium">
                {t('Saldo awal')}
              </th>
              <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-right font-medium">
                {t('Masuk||uang')}
              </th>
              <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-right font-medium">
                {t('Honor ditransfer')}
              </th>
              {adaBalik && (
                <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-right font-medium">
                  {t('Keluar (pembatalan/refund)')}
                </th>
              )}
              <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 text-right font-medium">
                {t('Saldo akhir')}
              </th>
              {adaTerhutang && (
                <th scope="col" /* i18n-abaikan: atribut HTML */ className="border-l border-dd-line py-3 pl-4 text-right font-medium">
                  {t('Honor terhutang belum ditransfer')}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-dd-line/70">
            {baris.map((c) => (
              <tr key={c.branchId} className={c.branchId === 'total' ? 'border-t-2 border-dd-line font-semibold' : ''}>
                <th scope="row" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-left font-semibold text-dd-ink">
                  {c.branchName}
                </th>
                <td className="py-3 pr-4 text-right tabular-nums">{rp(c.saldoAwalRp)}</td>
                <td className="py-3 pr-4 text-right tabular-nums">{rp(c.masukRp)}</td>
                <td className="py-3 pr-4 text-right tabular-nums">{rp(c.keluarPayrollRp)}</td>
                {adaBalik && <td className="py-3 pr-4 text-right tabular-nums">{rp(c.keluarBalikRp)}</td>}
                <td
                  className={`py-3 text-right font-semibold tabular-nums ${c.saldoAkhirRp < 0 ? 'text-dd-danger' : 'text-dd-ink'}`}
                >
                  {rp(c.saldoAkhirRp)}
                </td>
                {adaTerhutang && (
                  <td
                    className={`border-l border-dd-line py-3 pl-4 text-right tabular-nums ${(c.honorTerhutangRp ?? 0) > 0 ? 'font-semibold text-dd-warning' : ''}`}
                  >
                    {rp(c.honorTerhutangRp ?? 0)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
