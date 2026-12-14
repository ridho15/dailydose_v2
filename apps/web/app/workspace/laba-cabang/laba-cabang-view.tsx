'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, TriangleAlert } from 'lucide-react';
import { AdminPageHeader } from '../../components/admin/admin-page-header';
import { DataTable, Panel } from '../../components/admin/admin-ui';
import { Button } from '../../components/actions';
import { SearchSelect } from '../../components/forms';
import { useSessionContext } from '../../session-context';
import { formatRupiah } from '../../lib/formatters';
import { useBahasa } from '../../lib/bahasa';

interface BarisPaket {
  packageId: string;
  nama: string;
  transaksi: number;
  sesi: number;
  pendapatanRp: number;
  pendapatanPerSesiRp: number | null;
  sesiModal: number;
  modalRp: number;
}

interface BarisPengeluaran {
  id: string;
  tanggal: string;
  kategori: string;
  keterangan: string;
  amountRp: number;
}

interface SesiFee {
  slotId: string;
  mulai: string;
  kelas: string;
  instruktur: string;
  jam: number;
  feePerJamRp: number;
  feeRp: number;
}

export interface RincianLaba {
  period: string;
  cabang: { id: string; name: string };
  laba: {
    pendapatanPaketRp: number;
    penjualanMinumanRp: number;
    modalSesiRp: number;
    pengeluaranRp: number;
    labaRp: number;
  };
  cocok: boolean;
  paket: BarisPaket[];
  modal: {
    metode: 'PEMAKAIAN' | 'PAKET_TERJUAL' | 'CAMPURAN';
    sesiTerjual: number;
    modalTerjualRp: number;
    modalBalikRp: number;
    sesiTerpakai: number;
    sesiTanpaModal: number;
    modalSesiRp: number;
  };
  pengeluaranPerKategori: { kategori: string; jumlah: number; amountRp: number }[];
  pengeluaran: BarisPengeluaran[];
  feeInstruktur: { totalRp: number; koreksiJamRp: number; kelasTarifBelumDipasang: number; sesi: SesiFee[] };
}

const bulanIni = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).format(new Date());

const PESAN_GALAT: Record<number, string> = {
  403: 'Akun Anda tidak punya akses ke keuangan cabang ini. Pilih cabang Anda sendiri, atau minta Super Owner memeriksa cabang akun Anda.',
  422: 'Pilih cabang dan bulan yang valid, lalu coba lagi.',
};

function Baris({ label, nilai, tanda, tebal }: { label: string; nilai: number; tanda?: '+' | '−'; tebal?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${tebal ? 'border-t border-dd-line pt-3 font-bold text-dd-ink' : 'text-dd-ink'}`}>
      <dt className="text-sm">{label}</dt>
      <dd className="text-right text-sm tabular-nums">
        {tanda ? `${tanda} ` : ''}
        {formatRupiah(nilai)}
      </dd>
    </div>
  );
}

export function LabaCabangView() {
  const { t } = useBahasa();
  const context = useSessionContext();
  const branches = context?.session?.branches ?? [];
  const [branchId, setBranchId] = useState(() => context?.activeBranchId || branches[0]?.id || '');
  const [period, setPeriod] = useState(bulanIni);
  const [data, setData] = useState<RincianLaba | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!branchId && (context?.activeBranchId || branches[0]?.id))
      setBranchId(context?.activeBranchId || branches[0]?.id || '');
  }, [branchId, context?.activeBranchId, branches]);

  const muat = useCallback(async () => {
    if (!branchId || !/^\d{4}-\d{2}$/.test(period)) return;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ branchId, period });
      const res = await fetch(`/api/v1/finance/reports/branch-profit-detail?${query.toString()}`);
      if (!res.ok) {
        setData(null);
        setError(
          t(PESAN_GALAT[res.status] ?? 'Rincian laba gagal dimuat karena server sedang bermasalah. Coba lagi beberapa saat lagi.'),
        );
        return;
      }
      setData((await res.json()) as RincianLaba);
    } catch {
      setData(null);
      setError(t('Tidak bisa terhubung ke server. Periksa koneksi internet, lalu klik Perbarui.'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t hanya menerjemahkan pesan
  }, [branchId, period]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const metodeLama = data?.modal.metode === 'PEMAKAIAN';

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t('Laba cabang')}
        description={t('Laba satu cabang per bulan beserta rincian angka yang membentuknya.')}
        actions={
          <Button
            variant="secondary"
            leadingIcon={<RefreshCw className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />}
            onClick={() => void muat()}
            disabled={loading}
          >
            {t('Perbarui')}
          </Button>
        }
      />

      <div className="flex flex-wrap items-end gap-4 rounded-dd-lg border border-dd-line bg-dd-surface p-4">
        {branches.length > 1 ? (
          <div className="w-full sm:w-72">
            <SearchSelect
              label={t('Cabang')}
              value={branchId}
              onChange={(val) => val && setBranchId(val)}
              options={branches.map((b) => ({ id: b.id, label: b.name }))}
              placeholder={t('Pilih cabang...')}
              clearable={false}
              compact
            />
          </div>
        ) : (
          <p className="text-sm font-bold text-dd-ink">{branches[0]?.name ?? data?.cabang.name ?? ''}</p>
        )}
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-dd-muted">
          {t('Bulan')}
          <input
            type="month"
            value={period}
            max={bulanIni()}
            onChange={(e) => e.target.value && setPeriod(e.target.value)}
            className="min-h-11 rounded-dd-sm border border-dd-line bg-dd-surface px-3 text-sm font-medium text-dd-ink focus:outline-none focus:ring-2 focus:ring-dd-forest"
          />
        </label>
      </div>

      {error && (
        <div role="alert" className="rounded-dd-lg border border-dd-danger/30 bg-dd-danger-soft p-4 text-sm font-medium text-dd-danger">
          {error}
        </div>
      )}

      {data && (
        <>
          <Panel>
            <div className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-dd-ink">
                  {t('Laba {cabang} bulan {bulan}', { cabang: data.cabang.name, bulan: data.period })}
                </h2>
                {data.cocok ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-dd-forest">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    {t('Rincian cocok dengan laba')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-dd-danger">
                    <TriangleAlert className="size-4" aria-hidden="true" />
                    {t('Rincian tidak cocok dengan laba. Laporkan ke Super Owner.')}
                  </span>
                )}
              </div>
              <dl className="mt-3 divide-y divide-dd-line/60">
                <Baris label={t('Pendapatan paket')} nilai={data.laba.pendapatanPaketRp} />
                <Baris label={t('Penjualan minuman')} nilai={data.laba.penjualanMinumanRp} tanda="+" />
                <Baris label={t('Modal sesi')} nilai={data.laba.modalSesiRp} tanda="−" />
                <Baris label={t('Pengeluaran')} nilai={data.laba.pengeluaranRp} tanda="−" />
                <Baris label={t('Laba')} nilai={data.laba.labaRp} tebal />
              </dl>
              <p className="mt-3 text-xs leading-5 text-dd-muted">
                {t('Fee instruktur tidak mengurangi laba: dibayar dari kas payroll yang diisi modal sesi. Rinciannya ada di bagian paling bawah.')}
              </p>
            </div>
          </Panel>

          <Panel>
            <div className="border-b border-dd-line p-4">
              <h3 className="text-base font-bold text-dd-ink">{t('Pendapatan dan modal per paket')}</h3>
              <p className="text-xs text-dd-muted">
                {metodeLama
                  ? t('Bulan sebelum November 2026: modal dihitung dari sesi terpakai, bukan per paket.')
                  : t('Modal paket = sesi terjual x modal per sesi. Total modal paket {terjual}, dikurangi pembalikan (batal/refund) {balik}, menjadi modal sesi {modal}.', {
                      terjual: formatRupiah(data.modal.modalTerjualRp),
                      balik: formatRupiah(data.modal.modalBalikRp),
                      modal: formatRupiah(data.modal.modalSesiRp),
                    })}
              </p>
              {data.modal.sesiTanpaModal > 0 && (
                <p className="mt-1 text-xs font-semibold text-dd-brass">
                  {t('{n} sesi belum punya modal per sesi (dihitung Rp0)', { n: data.modal.sesiTanpaModal })}
                </p>
              )}
            </div>
            <DataTable
              columns={[
                { id: 'nama', header: t('Paket'), cell: (b: BarisPaket) => <span className="font-semibold text-dd-ink">{b.nama}</span> },
                { id: 'transaksi', header: t('Terjual'), cell: (b: BarisPaket) => b.transaksi },
                { id: 'sesi', header: t('Sesi'), cell: (b: BarisPaket) => b.sesi },
                { id: 'pendapatan', header: t('Pendapatan'), cell: (b: BarisPaket) => formatRupiah(b.pendapatanRp) },
                {
                  id: 'perSesi',
                  header: t('Per sesi'),
                  cell: (b: BarisPaket) => (b.pendapatanPerSesiRp === null ? '-' : formatRupiah(b.pendapatanPerSesiRp)),
                },
                { id: 'modal', header: t('Modal'), cell: (b: BarisPaket) => (metodeLama ? '-' : formatRupiah(b.modalRp)) },
              ]}
              items={data.paket}
              rowKey={(b) => b.packageId}
              emptyTitle={t('Belum ada paket terjual')}
              emptyDescription={t('Tidak ada pembelian paket yang lunas di cabang ini pada bulan tersebut.')}
              mobileCard={(b: BarisPaket) => (
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between gap-3">
                    <strong className="text-sm text-dd-ink">{b.nama}</strong>
                    <strong className="text-sm text-dd-forest">{formatRupiah(b.pendapatanRp)}</strong>
                  </div>
                  <p className="text-dd-muted">
                    {t('{n} terjual, {sesi} sesi', { n: b.transaksi, sesi: b.sesi })}
                    {b.pendapatanPerSesiRp !== null ? ` · ${t('{nominal}/sesi', { nominal: formatRupiah(b.pendapatanPerSesiRp) })}` : ''}
                    {metodeLama ? '' : ` · ${t('modal {nominal}', { nominal: formatRupiah(b.modalRp) })}`}
                  </p>
                </div>
              )}
            />
          </Panel>

          <Panel>
            <div className="border-b border-dd-line p-4">
              <h3 className="text-base font-bold text-dd-ink">{t('Pengeluaran')}</h3>
              {data.pengeluaranPerKategori.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                  {data.pengeluaranPerKategori.map((k) => (
                    <li key={k.kategori} className="rounded-dd-sm bg-dd-surface-muted px-2 py-1 text-dd-ink">
                      {k.kategori}: <strong>{formatRupiah(k.amountRp)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <DataTable
              columns={[
                { id: 'tanggal', header: t('Tanggal'), cell: (p: BarisPengeluaran) => p.tanggal },
                { id: 'kategori', header: t('Kategori'), cell: (p: BarisPengeluaran) => p.kategori },
                { id: 'keterangan', header: t('Keterangan'), cell: (p: BarisPengeluaran) => p.keterangan },
                { id: 'nominal', header: t('Nominal'), cell: (p: BarisPengeluaran) => formatRupiah(p.amountRp) },
              ]}
              items={data.pengeluaran}
              rowKey={(p) => p.id}
              emptyTitle={t('Belum ada pengeluaran')}
              emptyDescription={t('Tidak ada pengeluaran yang dicatat di cabang ini pada bulan tersebut.')}
              mobileCard={(p: BarisPengeluaran) => (
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between gap-3">
                    <strong className="text-sm text-dd-ink">{p.kategori}</strong>
                    <strong className="text-sm text-dd-ink">{formatRupiah(p.amountRp)}</strong>
                  </div>
                  <p className="text-dd-muted">
                    {p.tanggal} · {p.keterangan}
                  </p>
                </div>
              )}
            />
          </Panel>

          <Panel>
            <div className="border-b border-dd-line p-4">
              <h3 className="text-base font-bold text-dd-ink">{t('Fee instruktur per sesi')}</h3>
              <p className="text-xs text-dd-muted">
                {t('Total fee {total}, termasuk koreksi jam {koreksi}. Hanya informasi, tidak mengurangi laba.', {
                  total: formatRupiah(data.feeInstruktur.totalRp),
                  koreksi: formatRupiah(data.feeInstruktur.koreksiJamRp),
                })}
              </p>
              {data.feeInstruktur.kelasTarifBelumDipasang > 0 && (
                <p className="mt-1 text-xs font-semibold text-dd-brass">
                  {t('{n} kelas tarif belum diset', { n: data.feeInstruktur.kelasTarifBelumDipasang })}
                </p>
              )}
            </div>
            <DataTable
              columns={[
                {
                  id: 'mulai',
                  header: t('Tanggal'),
                  cell: (s: SesiFee) =>
                    new Date(s.mulai).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }),
                },
                { id: 'kelas', header: t('Kelas'), cell: (s: SesiFee) => s.kelas },
                { id: 'instruktur', header: t('Instruktur'), cell: (s: SesiFee) => s.instruktur },
                { id: 'jam', header: t('Jam'), cell: (s: SesiFee) => s.jam },
                { id: 'fee', header: t('Fee'), cell: (s: SesiFee) => formatRupiah(s.feeRp) },
              ]}
              items={data.feeInstruktur.sesi}
              rowKey={(s) => s.slotId}
              emptyTitle={t('Belum ada catatan mengajar')}
              emptyDescription={t('Belum ada kelas selesai di cabang ini pada bulan tersebut.')}
              mobileCard={(s: SesiFee) => (
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between gap-3">
                    <strong className="text-sm text-dd-ink">{s.kelas}</strong>
                    <strong className="text-sm text-dd-ink">{formatRupiah(s.feeRp)}</strong>
                  </div>
                  <p className="text-dd-muted">
                    {new Date(s.mulai).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                    {s.instruktur}
                  </p>
                </div>
              )}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
