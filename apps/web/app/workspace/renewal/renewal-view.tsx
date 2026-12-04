'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  browserRetentionClient,
  type ExpiryCohort,
  type RetentionClient,
  type RetentionRow,
  type TrendCohort,
} from '@/api-clients/retention-client';
import { EmptyState, Feedback, Skeleton } from '../../ui';
import { Pagination } from '../../components/admin/admin-ui';
import { ADMIN_PAGE_SIZE } from '../../lib/pagination';
import { useSessionContext } from '../../session-context';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../../lib/bahasa';

const rp = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;

function namaBulan(period: string) {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y!, m! - 1, 1)));
}

function tanggal(iso: string) {
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
}

function hariLalu(iso: string, now: number) {
  const hari = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  return hari === 0 ? tr('hari ini') : tr('{n} hari lalu', { n: hari });
}

/** Nomor lokal 08xx menjadi 628xx untuk tautan wa.me; `null` bila nomornya tidak bisa dipakai. */
export function nomorWhatsApp(phone: string | null): string | null {
  const angka = (phone ?? '').replace(/\D/g, '');
  if (angka.length < 9) return null;
  if (angka.startsWith('62')) return angka;
  if (angka.startsWith('0')) return `62${angka.slice(1)}`;
  if (angka.startsWith('8')) return `62${angka}`;
  return null;
}

/** HOT lebih dulu (paling besar peluangnya), lalu yang belum renew, lalu yang paling lama menunggu. */
export function urutDaftar(rows: readonly RetentionRow[]) {
  return [...rows].sort(
    (a, b) =>
      Number(a.renewed) - Number(b.renewed) ||
      Number(a.endReason !== 'HOT') - Number(b.endReason !== 'HOT') ||
      a.validUntil.localeCompare(b.validUntil),
  );
}

/** Nilai yang belum kembali per alasan berhenti, dihitung dari baris yang belum renew. */
export function belumKembaliPer(rows: readonly RetentionRow[], alasan: RetentionRow['endReason']) {
  return rows
    .filter((r) => r.endReason === alasan && !r.renewed)
    .reduce((jumlah, r) => jumlah + (r.paidRp ?? 0), 0);
}

export function RenewalView({
  client = browserRetentionClient,
  now = Date.now(),
}: {
  client?: RetentionClient;
  now?: number;
}) {
  const { t } = useBahasa();
  const branchId = useSessionContext()?.activeBranchId || undefined;
  const [tren, setTren] = useState<TrendCohort[]>([]);
  const [periode, setPeriode] = useState(() => new Date(now).toISOString().slice(0, 7));
  const [kohort, setKohort] = useState<ExpiryCohort | null>(null);
  const [failure, setFailure] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    client
      .trend(branchId)
      .then((hasil) => setTren(hasil.cohorts))
      .catch(() => setTren([]));
  }, [branchId, client]);

  useEffect(() => {
    let batal = false;
    setKohort(null);
    setFailure('');
    client
      .cohort(periode, branchId)
      .then((k) => !batal && setKohort(k))
      .catch(
        () => !batal && setFailure(tr('Data paket habis belum dapat dimuat. Coba muat ulang halaman.')),
      );
    return () => {
      batal = true;
    };
  }, [branchId, client, periode]);

  useEffect(() => {
    setPage(1);
  }, [periode, branchId]);

  const daftar = useMemo(() => (kohort ? urutDaftar(kohort.rows) : []), [kohort]);
  const totalPages = Math.ceil(daftar.length / ADMIN_PAGE_SIZE) || 1;
  const pagedDaftar = useMemo(() => {
    const start = (page - 1) * ADMIN_PAGE_SIZE;
    return daftar.slice(start, start + ADMIN_PAGE_SIZE);
  }, [daftar, page]);

  const bulanIni = new Date(now).toISOString().slice(0, 7);
  const tigaBulanBelumKembali = tren.reduce((n, c) => n + c.potentialLoss.paidRp, 0);
  const tigaBulanMember = tren.reduce((n, c) => n + c.potentialLoss.customers, 0);

  return (
    <section aria-labelledby="renewal-title" className="space-y-6">
      <header>
        <h1
          id="renewal-title"
          className="m-0 text-[28px] font-semibold tracking-[-0.02em] text-dd-ink sm:text-[32px]"
        >
          {t('Paket habis & renewal')}
        </h1>
        <p className="m-0 mt-1 text-[17px] text-dd-muted">
          {t('Member dihitung memperpanjang jika membeli paket lagi dalam {n} hari setelah paketnya habis, di cabang mana pun.', {
            n: kohort?.renewalWindowDays ?? 60,
          })}
        </p>
      </header>

      {tren.length > 0 && (
        <div role="group" aria-label={t('Pilih bulan')} className="flex flex-wrap gap-2">
          {tren.map((c) => (
            <button
              key={c.period}
              type="button"
              aria-pressed={periode === c.period}
              onClick={() => setPeriode(c.period)}
              className={`min-h-11 rounded-[9px] px-4 text-[15px] transition ${
                periode === c.period
                  ? 'bg-dd-forest font-bold text-white'
                  : 'border border-dd-border-interactive bg-white font-medium text-dd-ink hover:border-dd-forest'
              }`}
            >
              {namaBulan(c.period)}
            </button>
          ))}
        </div>
      )}

      {failure && <Feedback kind="error">{failure}</Feedback>}
      {!kohort && !failure && <Skeleton label={t('Memuat paket habis')} />}

      {kohort && kohort.total.customers === 0 && (
        <EmptyState
          title={t('Tidak ada paket yang habis pada {bulan}', { bulan: namaBulan(periode) })}
          description={t('Pilih bulan lain untuk melihat siapa yang perlu dihubungi.')}
        />
      )}

      {kohort && kohort.total.customers > 0 && (
        <>
          <div className="flex flex-wrap gap-4">
            <section
              aria-labelledby="renewal-loss"
              className="min-w-0 flex-[999_1_420px] rounded-2xl bg-dd-forest p-7 text-white"
            >
              <p id="renewal-loss" className="m-0 text-[15px] font-bold text-[#bfe3cd]">
                {t('Belum kembali dari {bulan}', { bulan: namaBulan(periode) })}
              </p>
              <p className="m-0 mt-1 font-display text-[clamp(40px,6vw,64px)] font-semibold leading-[1.05]">
                {rp(kohort.potentialLoss.paidRp)}
              </p>
              <p className="m-0 mt-3 max-w-2xl text-[16px] leading-relaxed text-[#d1fae5]">
                {t('Nilai yang dulu dibayar {n} member yang sampai sekarang belum memperpanjang. Angka ini bukan proyeksi harga baru, melainkan yang benar-benar pernah masuk.', {
                  n: kohort.potentialLoss.customers,
                })}
                {kohort.potentialLoss.packagesWithoutValue > 0 &&
                  ` ${t('{n} paket tanpa pembelian tercatat tidak ikut dihitung.', { n: kohort.potentialLoss.packagesWithoutValue })}`}
              </p>
            </section>
            <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-4">
              <div className="rounded-dd-md border border-dd-border-interactive bg-white p-5">
                <p className="m-0 text-[15px] font-bold text-dd-muted">{t('Sudah kembali')}</p>
                <p className="m-0 mt-1 font-display text-[26px] font-semibold text-dd-ink">
                  {rp(kohort.renewed.paidRp)}
                </p>
                <p className="m-0 mt-1 text-sm text-dd-muted">
                  {t('Dari {n} member yang memperpanjang', { n: kohort.renewed.customers })}
                </p>
              </div>
              <div className="rounded-dd-md border border-dd-border-interactive bg-white p-5">
                <p className="m-0 text-[15px] font-bold text-dd-muted">{t('Rata-rata per member')}</p>
                <p className="m-0 mt-1 font-display text-[26px] font-semibold text-dd-ink">
                  {kohort.potentialLoss.paidPerCustomerRp === null
                    ? '—'
                    : rp(kohort.potentialLoss.paidPerCustomerRp)}
                </p>
                <p className="m-0 mt-1 text-sm text-dd-muted">
                  {t('Nilai satu member kalau berhasil kembali')}
                </p>
              </div>
            </div>
          </div>

          <BagianKembali kohort={kohort} periode={periode} />

          {tigaBulanMember > 0 && (
            <p className="m-0 text-[15px] text-dd-ink">
              {t('{n} bulan terakhir digabung, nilai yang belum kembali', { n: tren.length })}{' '}
              <strong>{rp(tigaBulanBelumKembali)}</strong> {t('dari {n} member.', { n: tigaBulanMember })}
            </p>
          )}

          <section aria-labelledby="renewal-reasons" className="space-y-3">
            <h2 id="renewal-reasons" className="m-0 text-[22px] font-semibold text-dd-ink">
              {t('Dua alasan paket berhenti terpakai')}
            </h2>
            <div className="flex flex-wrap gap-4">
              <KartuAlasan
                lencana="HOT"
                tegas
                ringkas={kohort.segments.hot}
                belumKembali={belumKembaliPer(kohort.rows, 'HOT') }
                keterangan={t('Sesi habis lebih cepat dari masa berlaku. Member paling rajin latihan, peluang renewal paling besar. Hubungi duluan.')}
              />
              <KartuAlasan
                lencana={t('Lewat tanggal')}
                ringkas={kohort.segments.expired}
                belumKembali={belumKembaliPer(kohort.rows, 'EXPIRED')}
                keterangan={t('Masa berlaku habis, sesi masih tersisa. Biasanya sudah lama tidak datang, perlu alasan untuk kembali.')}
              />
            </div>
          </section>

          <section aria-labelledby="renewal-list" className="space-y-3">
            <h2 id="renewal-list" className="m-0 text-[22px] font-semibold text-dd-ink">
              {t('Daftar member, HOT lebih dulu')}
            </h2>
            <div className="overflow-x-auto rounded-dd-md border border-dd-border-interactive bg-white">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-dd-line text-[15px] font-bold text-dd-muted">
                    <th className="px-4 py-3 font-bold">{t('Member')}</th>
                    <th className="px-4 py-3 font-bold">{t('Segmen')}</th>
                    <th className="px-4 py-3 font-bold">{t('Habis')}</th>
                    <th className="px-4 py-3 text-right font-bold">{t('Dibayar')}</th>
                    <th className="px-4 py-3 font-bold">{t('Status')}</th>
                    <th className="px-4 py-3 text-right font-bold">{t('Tindakan')}</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDaftar.map((r) => {
                    const wa = nomorWhatsApp(r.phone);
                    const pesan = `Halo ${r.customerName ?? ''}, paket ${r.packageName ?? 'Anda'} di Daily Dose sudah habis. Mau kami bantu perpanjang?`;
                    return (
                      <tr
                        key={r.customerPackageId}
                        className="border-b border-dd-line/70 last:border-b-0"
                      >
                        <td className="px-4 py-3">
                          <span className="block text-base font-bold text-dd-ink">
                            {r.customerName ?? t('Member')}
                          </span>
                          <span className="block text-sm text-dd-muted">{r.packageName}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-[6px] px-2 py-0.5 text-[13px] font-bold ${
                              r.endReason === 'HOT'
                                ? 'bg-dd-forest text-white'
                                : 'border border-dd-border-interactive text-dd-ink'
                            }`}
                          >
                            {/* i18n-abaikan: HOT adalah nama segmen tetap */}
                            {r.endReason === 'HOT' ? 'HOT' : t('Lewat tanggal')}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="block text-base text-dd-ink">
                            {tanggal(r.validUntil)}
                          </span>
                          <span className="block text-sm text-dd-muted">
                            {hariLalu(r.validUntil, now)}
                            {r.endReason === 'EXPIRED' && r.remainingSessions > 0
                              ? ` · ${t('sisa {n} sesi', { n: r.remainingSessions })}`
                              : ''}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-base text-dd-ink">
                          {r.paidRp === null ? '—' : rp(r.paidRp)}
                        </td>
                        <td className="px-4 py-3 text-[15px] font-bold">
                          {r.renewed ? (
                            <span className="text-dd-forest">
                              {t('Sudah renew')}{r.renewedAt ? ` ${tanggal(r.renewedAt)}` : ''}
                            </span>
                          ) : (
                            <span className="text-dd-danger">{t('Belum renew')}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!r.renewed && r.endReason === 'EXPIRED' && r.remainingSessions > 0 && (
                            <a
                              href={`/ledger/${encodeURIComponent(r.customerPackageId)}?perpanjang=1`}
                              className="mr-2 inline-flex min-h-11 items-center rounded-dd-sm border border-dd-border-interactive bg-white px-3 text-[15px] font-bold text-dd-forest no-underline hover:border-dd-forest"
                            >
                              {t('Perpanjang berbayar')}
                            </a>
                          )}
                          {r.renewed ? (
                            <span className="text-[15px] text-dd-muted">{t('Selesai')}</span>
                          ) : wa ? (
                            <a
                              href={`https://wa.me/${wa}?text=${encodeURIComponent(pesan)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-11 items-center rounded-dd-sm bg-dd-forest px-4 text-[15px] font-bold text-white no-underline hover:bg-dd-forest-dark"
                            >
                              WhatsApp
                            </a>
                          ) : (
                            <span className="text-sm text-dd-muted">{t('Nomor belum ada')}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {daftar.length > ADMIN_PAGE_SIZE && (
              <div className="pt-2">
                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
                  totalItems={daftar.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  hasPrevious={page > 1}
                  hasNext={page < totalPages}
                  onPrevious={() => setPage((p) => Math.max(1, p - 1))}
                  onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
                  onPageChange={(targetPage) => setPage(targetPage)}
                />
              </div>
            )}
            <p className="m-0 text-sm text-dd-muted">
              {t('Paket yang dibekukan tidak dihitung karena masa berlakunya masih ditambah saat dibuka.')}
            </p>
          </section>

          {tren.length > 1 && (
            <section aria-labelledby="renewal-trend" className="space-y-3">
              <h2 id="renewal-trend" className="m-0 text-[22px] font-semibold text-dd-ink">
                {t('{n} bulan terakhir', { n: tren.length })}
              </h2>
              <div className="flex flex-wrap gap-4">
                {tren.map((c) => (
                  <div
                    key={c.period}
                    className={`min-w-0 flex-[1_1_220px] rounded-dd-md border bg-white p-5 ${
                      c.period === bulanIni
                        ? 'border-2 border-dd-forest'
                        : 'border-dd-border-interactive'
                    }`}
                  >
                    <p
                      className={`m-0 text-[15px] font-bold ${c.period === bulanIni ? 'text-dd-forest' : 'text-dd-muted'}`}
                    >
                      {namaBulan(c.period)}
                      {c.period === bulanIni ? `, ${t('berjalan')}` : ''}
                    </p>
                    <p className="m-0 mt-1 font-display text-[28px] font-semibold text-dd-ink">
                      {c.renewalRatePct === null ? '—' : `${Math.round(c.renewalRatePct)}%`}
                    </p>
                    <p className="m-0 text-sm text-dd-muted">
                      {t('{a} dari {b} member', { a: c.renewed.customers, b: c.total.customers })}
                      {c.period === bulanIni
                        ? `, ${t('jendela {n} hari belum tutup', { n: kohort.renewalWindowDays })}`
                        : ''}
                    </p>
                    {c.potentialLoss.paidRp > 0 && (
                      <p className="m-0 mt-1 text-sm font-bold text-dd-danger">
                        {t('Belum kembali {nominal}', { nominal: rp(c.potentialLoss.paidRp) })}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}

function BagianKembali({ kohort, periode }: { kohort: ExpiryCohort; periode: string }) {
  const total = kohort.total.paidRp;
  const kembali = kohort.renewed.paidRp;
  const { t } = useBahasa();
  const persen = total > 0 ? Math.round((kembali / total) * 100) : 0;
  return (
    <section
      aria-labelledby="renewal-share"
      className="rounded-dd-md border border-dd-border-interactive bg-white p-5"
    >
      <h2 id="renewal-share" className="m-0 font-sans text-lg font-bold text-dd-ink">
        {t('Berapa bagian yang sudah kembali')}
      </h2>
      <p className="m-0 mt-1 text-[15px] text-dd-muted">
        {t('Dari total {nominal} nilai paket yang habis pada {bulan}.', { nominal: rp(total), bulan: namaBulan(periode) })}
      </p>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={persen}
        aria-label={t('{persen}% nilai sudah kembali', { persen })}
        className="mt-4 h-4 overflow-hidden rounded-full border border-dd-border-interactive bg-[#c9ced6]"
      >
        <div className="h-full bg-dd-forest" style={{ width: `${persen}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap gap-6 text-[15px]">
        <span>
          <strong className="text-dd-ink">{t('Sudah kembali, {persen}%', { persen })}</strong>
          <span className="block text-sm text-dd-muted">
            {t('{nominal} dari {n} member', { nominal: rp(kembali), n: kohort.renewed.customers })}
          </span>
        </span>
        <span>
          <strong className="text-dd-danger">{t('Belum kembali, {persen}%', { persen: 100 - persen })}</strong>
          <span className="block text-sm text-dd-muted">
            {t('{nominal} dari {n} member', { nominal: rp(kohort.potentialLoss.paidRp), n: kohort.potentialLoss.customers })}
          </span>
        </span>
      </div>
    </section>
  );
}

function KartuAlasan({
  lencana,
  tegas = false,
  ringkas,
  belumKembali,
  keterangan,
}: {
  lencana: string;
  tegas?: boolean;
  ringkas: { customers: number; paidRp: number };
  belumKembali: number;
  keterangan: string;
}) {
  const { t } = useBahasa();
  return (
    <div
      className={`min-w-0 flex-[1_1_300px] rounded-dd-md border p-5 ${
        tegas ? 'border-dd-forest bg-dd-success-soft' : 'border-dd-border-interactive bg-white'
      }`}
    >
      <span
        className={`inline-block rounded-[6px] px-2 py-0.5 text-[13px] font-bold ${
          tegas ? 'bg-dd-forest text-white' : 'border border-dd-border-interactive text-dd-ink'
        }`}
      >
        {lencana}
      </span>
      <p className="m-0 mt-3 font-display text-2xl font-semibold text-dd-ink">
        {t('{n} member', { n: ringkas.customers })} · {rp(ringkas.paidRp)}
      </p>
      <p className="m-0 mt-1 font-display text-xl font-semibold text-dd-danger">
        {t('{nominal} belum kembali', { nominal: rp(belumKembali) })}
      </p>
      <p className="m-0 mt-2 text-[15px] text-dd-ink">{keterangan}</p>
    </div>
  );
}
