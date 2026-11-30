'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3 } from 'lucide-react';
import {
  browserPayrollClient,
  type BarisPayroll,
  type PayrollClient,
  type PayrollSaya,
} from '@/api-clients/payroll-client';
import { Feedback, Skeleton } from '../../ui';
import { Pagination } from '../../components/admin/admin-ui';
import { ADMIN_PAGE_SIZE } from '../../lib/pagination';
import { tigaBulan } from '../owner-home';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../../lib/bahasa';

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;

function namaBulan(period: string) {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y!, m! - 1, 1)));
}

function waktuKelas(iso: string) {
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
}

const jamTeks = (jam: number) => tr('{n} jam', { n: jam.toLocaleString('id-ID') });

function KartuKelas({ baris }: { baris: BarisPayroll }) {
  const { t } = useBahasa();
  return (
    <li className="flex items-start justify-between gap-3 rounded-dd-lg border border-dd-line bg-white px-4 py-3">
      <div className="min-w-0">
        <p className="m-0 font-semibold text-dd-ink">{baris.namaKelas}</p>
        <p className="m-0 text-sm text-dd-muted">
          {waktuKelas(baris.mulai)}
          {baris.namaCabang ? ` · ${baris.namaCabang}` : ''} · {jamTeks(baris.jam)}
          {baris.peserta !== undefined ? t(' · {n} peserta', { n: baris.peserta }) : ''}
        </p>
        {baris.terverifikasi ? (
          <p className="m-0 mt-1 flex items-center gap-1 text-[13px] font-semibold text-dd-forest">
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            {t('Check-in terverifikasi')}
          </p>
        ) : (
          <p className="m-0 mt-1 flex items-center gap-1 text-[13px] font-semibold text-dd-warning">
            <Clock3 className="size-3.5" aria-hidden="true" />
            {t('Belum ada check-in, minta koreksi ke manager')}
          </p>
        )}
      </div>
      {baris.terverifikasi ? (
        <p className="m-0 shrink-0 font-semibold tabular-nums text-dd-ink">{rp(baris.honorRp)}</p>
      ) : (
        <p className="m-0 shrink-0 text-sm text-dd-muted">{t('Belum dihitung')}</p>
      )}
    </li>
  );
}

/**
 * Payroll instruktur: akumulasi honor dari kelas yang check-in instrukturnya terverifikasi, ditambah
 * koreksi jam dari manager. Kelas tanpa check-in tetap ditampilkan agar bisa diminta koreksinya.
 */
export function PayrollView({
  client = browserPayrollClient,
  now = Date.now(),
}: {
  client?: PayrollClient;
  now?: number;
}) {
  const { t, bahasa } = useBahasa();
  const bulan = useMemo(() => tigaBulan(now), [now]);
  // Tautan notifikasi "Honor sudah ditransfer" membuka bulan yang dimaksud (?period=YYYY-MM).
  const [period, setPeriod] = useState(() => {
    const diminta = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('period');
    return diminta && bulan.includes(diminta) ? diminta : bulan[0]!;
  });
  const [data, setData] = useState<PayrollSaya | null>(null);
  const [gagal, setGagal] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let aktif = true;
    setData(null);
    setGagal(false);
    client.milikSaya(period).then(
      (hasil) => aktif && setData(hasil),
      () => aktif && setGagal(true),
    );
    return () => {
      aktif = false;
    };
  }, [client, period]);

  useEffect(() => {
    setPage(1);
  }, [period]);

  const belum = data?.kelas.filter((k) => !k.terverifikasi) ?? [];
  const sudah = data?.kelas.filter((k) => k.terverifikasi) ?? [];

  const semuaKelas = useMemo(() => {
    return [...belum, ...sudah].sort((a, b) => b.mulai.localeCompare(a.mulai));
  }, [belum, sudah]);

  const totalKelas = semuaKelas.length;
  const totalPages = Math.ceil(totalKelas / ADMIN_PAGE_SIZE) || 1;
  const pagedKelas = useMemo(() => {
    const start = (page - 1) * ADMIN_PAGE_SIZE;
    return semuaKelas.slice(start, start + ADMIN_PAGE_SIZE);
  }, [semuaKelas, page]);

  return (
    <section aria-labelledby="payroll-title" className="mx-auto max-w-2xl space-y-5 font-sans">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1
            id="payroll-title"
            className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink"
          >
            {t('Payroll')}
          </h1>
          <p className="m-0 mt-1 text-[15px] text-dd-muted">
            {t('Dihitung dari kelas yang check-in Anda terverifikasi di meja depan.')}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-dd-ink">
          {t('Bulan')}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="min-h-11 rounded-dd-md border border-dd-border-interactive bg-white px-3 text-[15px]"
          >
            {bulan.map((b) => (
              <option key={b} value={b}>
                {namaBulan(b)}
              </option>
            ))}
          </select>
        </label>
      </header>

      {gagal && (
        <Feedback kind="error">{t('Payroll belum dapat dimuat. Coba muat ulang halaman.')}</Feedback>
      )}
      {!data && !gagal && <Skeleton label={t('Memuat payroll')} />}

      {data && (
        <>
          <div className="rounded-dd-xl bg-dd-forest p-5 text-white">
            <p className="m-0 text-sm font-semibold opacity-80">{t('Total {bulan}', { bulan: namaBulan(data.period) })}</p>
            <p className="m-0 mt-1 text-[32px] font-semibold tabular-nums">{rp(data.totalRp)}</p>
            {data.pembayaran ? (
              <p className="m-0 mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                {t('Sudah ditransfer {nominal} pada {tanggal}', {
                  nominal: rp(data.pembayaran.jumlahRp),
                  tanggal: new Intl.DateTimeFormat(localeIntl(bahasa), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(
                    new Date(data.pembayaran.dibayarPada),
                  ),
                })}
              </p>
            ) : data.pembayaran === null && data.period < bulan[0]! ? (
              <p className="m-0 mt-1 text-sm font-semibold opacity-80">{t('Belum ditransfer')}</p>
            ) : null}
            <dl className="m-0 mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="opacity-80">{t('Kelas terverifikasi')}</dt>
                <dd className="m-0 font-semibold">
                  {t('{n} kelas', { n: data.kelasTerverifikasi })} · {jamTeks(data.jamTerverifikasi)}
                </dd>
              </div>
              <div>
                <dt className="opacity-80">{t('Honor kelas')}</dt>
                <dd className="m-0 font-semibold tabular-nums">{rp(data.terverifikasiRp)}</dd>
              </div>
              <div>
                <dt className="opacity-80">{t('Koreksi jam')}</dt>
                <dd className="m-0 font-semibold tabular-nums">{rp(data.koreksiRp)}</dd>
              </div>
            </dl>
          </div>

          {belum.length > 0 && (
            <Feedback kind="warning">
              {t('{n} kelas selesai belum ada check-in Anda, belum masuk total. Minta manager mencatat koreksi jam dengan bukti.', { n: belum.length })}
            </Feedback>
          )}

          <section aria-labelledby="riwayat-title" className="space-y-2">
            <h2 id="riwayat-title" className="m-0 text-lg font-semibold text-dd-ink">
              {t('Riwayat kelas')}
            </h2>
            {totalKelas === 0 ? (
              <p className="m-0 text-[15px] text-dd-muted">
                {t('Belum ada kelas selesai di {bulan}.', { bulan: namaBulan(data.period) })}
              </p>
            ) : (
              <>
                <ul className="m-0 list-none space-y-2 p-0">
                  {pagedKelas.map((k) => (
                    <KartuKelas key={k.classSlotId} baris={k} />
                  ))}
                </ul>
                {totalKelas > ADMIN_PAGE_SIZE && (
                  <div className="pt-2">
                    <Pagination
                      currentPage={page}
                      totalPages={totalPages}
                      totalItems={totalKelas}
                      pageSize={ADMIN_PAGE_SIZE}
                      hasPrevious={page > 1}
                      hasNext={page < totalPages}
                      onPrevious={() => setPage((p) => Math.max(1, p - 1))}
                      onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
                      onPageChange={(targetPage) => setPage(targetPage)}
                    />
                  </div>
                )}
              </>
            )}
          </section>

          {data.koreksi.length > 0 && (
            <section aria-labelledby="koreksi-title" className="space-y-2">
              <h2 id="koreksi-title" className="m-0 text-lg font-semibold text-dd-ink">
                {t('Koreksi jam')}
              </h2>
              <ul className="m-0 list-none space-y-2 p-0">
                {data.koreksi.map((k) => (
                  <li
                    key={k.id}
                    className="flex items-start justify-between gap-3 rounded-dd-lg border border-dd-line bg-white px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="m-0 font-semibold text-dd-ink">
                        {k.kelasMulai ? t('Kelas {waktu}', { waktu: waktuKelas(k.kelasMulai) }) : t('Koreksi jam')} ·{' '}
                        {k.jam > 0 ? '+' : ''}
                        {jamTeks(k.jam)}
                      </p>
                      {k.alasan && <p className="m-0 text-sm text-dd-muted">{k.alasan}</p>}
                    </div>
                    <p className="m-0 shrink-0 font-semibold tabular-nums text-dd-ink">
                      {k.nilaiRp > 0 ? '+' : ''}
                      {rp(k.nilaiRp)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
