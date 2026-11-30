'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  DollarSign,
  Download,
  FileSpreadsheet,
  PieChart,
  RefreshCw,
  Scale,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useSessionContext } from '../session-context';
import { Feedback } from '../ui';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { ReasonDialog } from '../components/admin/reason-dialog';
import {
  AdminEmptyState,
  Badge,
  DataTable,
  FilterBar,
  Pagination,
  Panel,
  StatCard,
} from '../components/admin/admin-ui';
import { Button } from '../components/actions';
import { useAppFeedback } from '../components/app-feedback';
import { SearchSelect } from '../components/forms';
import {
  browserFinanceClient,
  financeFailureMessage,
  type FinanceClient,
  type FinanceData,
  type OmsetReportData,
  type OmsetTransaction,
  type InstructorCostRealtimeData,
  type InstructorCostBreakdown,
  type InstructorSessionItem,
  type OtherCostReportData,
  type OtherCostItem,
  type ProfitData,
} from './finance-client';
import { OtherCostEditDialog } from './other-cost-edit-dialog';
import {
  browserKeuanganClient,
  type KasPayrollSimpanan,
  type KeuanganClient,
} from '../api-clients/keuangan-client';
import { KasPayrollSimpananTabel } from '../workspace/kas-payroll-simpanan';
import { OtherCostForm } from './other-cost-form';
import { formatDay, presetRange, RANGE_PRESETS, rangeProblem } from './report-range';
import { formatRupiah, formatTanggalSingkat } from '../lib/formatters';
import { pageOffset } from '../lib/pagination';
import { formatAnomalyType, formatSeverity, formatStudioName } from '../lib/system-dictionary';
import { localeIntl, tr, useBahasa } from '../lib/bahasa';

const date = (value: Date) => value.toISOString().slice(0, 10);

type MainTab = 'FINANCIAL_REPORTS' | 'RECONCILIATION';
type ReportSubTab =
  | 'PROFIT'
  | 'OMSET'
  | 'INSTRUCTOR_REALTIME'
  | 'OTHER_COST';

/** Label modal laporan laba: paket terjual mulai November 2026, sesi terpakai sebelumnya. */
export function labelModalLaporan(p: ProfitData): string {
  return p.metodeModal === 'PEMAKAIAN' ? tr('Modal Sesi Terpakai') : tr('Modal Paket Terjual');
}

export function dasarModalLaporan(p: ProfitData): string {
  const balik = p.modalBalikRp ? ` · ${tr('dikurangi pembatalan/refund {nominal}', { nominal: formatRupiah(p.modalBalikRp) })}` : '';
  if (p.metodeModal === 'PEMAKAIAN') return tr('{n} sesi terpakai x modal per sesi', { n: p.sesiTerpakai ?? 0 });
  if (p.metodeModal === 'CAMPURAN')
    return `${tr('{terpakai} sesi terpakai sebelum 1 Nov 2026 + {terjual} sesi terjual', { terpakai: p.sesiTerpakai ?? 0, terjual: p.sesiTerjual ?? 0 })}${balik}`;
  return `${tr('{n} sesi terjual x modal per sesi', { n: p.sesiTerjual ?? 0 })}${balik}`;
}

/** Kas payroll simpanan satu cabang saja bila laporan difilter ke cabang itu. */
export function kasUntukCabang(kas: KasPayrollSimpanan, branchId: string): KasPayrollSimpanan {
  if (!branchId || branchId === 'ALL') return kas;
  const baris = kas.cabang.filter((c) => c.branchId === branchId);
  const satu = baris[0];
  return {
    berlaku: kas.berlaku,
    cabang: baris,
    total: satu
      ? {
          saldoAwalRp: satu.saldoAwalRp,
          masukRp: satu.masukRp,
          keluarPayrollRp: satu.keluarPayrollRp,
          keluarBalikRp: satu.keluarBalikRp,
          saldoAkhirRp: satu.saldoAkhirRp,
        }
      : { saldoAwalRp: 0, masukRp: 0, keluarPayrollRp: 0, keluarBalikRp: 0, saldoAkhirRp: 0 },
  };
}

export function FinanceView({
  client = browserFinanceClient,
  kasClient = browserKeuanganClient,
  initialTab,
}: {
  client?: FinanceClient;
  kasClient?: Pick<KeuanganClient, 'ringkasanBulanan'>;
  initialTab?: MainTab;
}) {
  const { t, bahasa } = useBahasa();
  const locale = localeIntl(bahasa);
  const context = useSessionContext();
  const searchParams = useSearchParams();
  const session = context?.session;
  const branches = session?.branches ?? [];
  const feedback = useAppFeedback();

  const queryTab = searchParams?.get('tab')?.toUpperCase();
  const defaultTab: MainTab =
    queryTab === 'RECONCILIATION'
      ? 'RECONCILIATION'
      : (initialTab || 'FINANCIAL_REPORTS');
  const [mainTab, setMainTab] = useState<MainTab>(defaultTab);
  const [reportTab, setReportTab] = useState<ReportSubTab>('PROFIT');
  const [instructorViewMode, setInstructorViewMode] = useState<'SUMMARY' | 'SESSIONS'>('SUMMARY');

  // Filter states
  const [reportRange, setReportRange] = useState(() => presetRange('THIS_MONTH'));
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  // Reconciliation / Legacy states
  const [from, setFrom] = useState(() => date(new Date(Date.now() - 29 * 86_400_000)));
  const [until, setUntil] = useState(() => date(new Date()));
  const [reconData, setReconData] = useState<FinanceData>();
  const [reconLoading, setReconLoading] = useState(false);
  const [reconFailed, setReconFailed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [anomalyCursor, setAnomalyCursor] = useState<string>();
  const [anomalyCursorHistory, setAnomalyCursorHistory] = useState<string[]>([]);
  const [legacyCursor, setLegacyCursor] = useState<string>();
  const [legacyCursorHistory, setLegacyCursorHistory] = useState<string[]>([]);

  // 5 Laporan Finansial states
  const [profitData, setProfitData] = useState<ProfitData | null>(null);
  const [kasPayroll, setKasPayroll] = useState<{ period: string; kas: KasPayrollSimpanan } | null>(null);
  const [kasGagal, setKasGagal] = useState(false);
  const [omsetData, setOmsetData] = useState<OmsetReportData | null>(null);
  const [instructorRealtimeData, setInstructorRealtimeData] =
    useState<InstructorCostRealtimeData | null>(null);
  const [otherCostData, setOtherCostData] = useState<OtherCostReportData | null>(null);
  const [editingCost, setEditingCost] = useState<OtherCostItem | null>(null);
  const [costToDelete, setCostToDelete] = useState<OtherCostItem | null>(null);
  const canManageCosts = Boolean(context?.hasCapability('finance:manage'));
  const [reportLoading, setReportLoading] = useState(false);
  const [menyelesaikan, setMenyelesaikan] = useState(false);
  const [hasilSelesai, setHasilSelesai] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);

  const allowed = context?.hasCapability('finance:reconcile');

  // Inisialisasi cabang
  useEffect(() => {
    if (branches.length > 0 && !selectedBranchId) {
      const active = branches.find((b) => b.id === context?.activeBranchId) || branches[0];
      if (active) setSelectedBranchId(active.id);
    }
  }, [branches, context?.activeBranchId, selectedBranchId]);

  // Load Rekonsiliasi data
  const loadReconciliation = useCallback(async () => {
    if (!allowed) return;
    setReconLoading(true);
    setReconFailed(false);
    try {
      const input = { branchId: context?.activeBranchId || undefined, from, until };
      const [overview, anomalies, legacyCashflow] = await Promise.all([
        client.overview(input),
        client.anomalies(input),
        client.legacyCashflow(input),
      ]);
      setReconData({ overview, anomalies, legacyCashflow });
      setAnomalyCursor(undefined);
      setAnomalyCursorHistory([]);
      setLegacyCursor(undefined);
      setLegacyCursorHistory([]);
    } catch {
      setReconFailed(true);
    } finally {
      setReconLoading(false);
    }
  }, [allowed, client, context?.activeBranchId, from, until]);

  // Load Laporan Finansial
  const loadReports = useCallback(async () => {
    if (
      !selectedBranchId ||
      !client.getProfit ||
      !client.getOmsetReport ||
      !client.getInstructorCostRealtime ||
      !client.getOtherCostReport
    )
      return;
    const problem = rangeProblem(reportRange);
    if (problem) {
      setReportError(problem);
      return;
    }
    setReportLoading(true);
    setReportError(null);
    try {
      const [profit, omset, realtime, other] = await Promise.all([
        client.getProfit(selectedBranchId, reportRange),
        client.getOmsetReport(selectedBranchId, reportRange),
        client.getInstructorCostRealtime(selectedBranchId, reportRange),
        client.getOtherCostReport(selectedBranchId, reportRange),
      ]);
      setProfitData(profit);
      setOmsetData(omset);
      setInstructorRealtimeData(realtime);
      setOtherCostData(other);
    } catch (err: any) {
      setReportError(t(financeFailureMessage(err)));
    } finally {
      setReportLoading(false);
    }
    // Kas payroll simpanan per bulan: bulan dari tanggal akhir laporan. Gagal dimuat tidak
    // menghalangi laporan laba; pesannya tampil di bagian kas.
    const period = reportRange.until.slice(0, 7);
    try {
      const ringkasan = await kasClient.ringkasanBulanan(period);
      setKasPayroll(ringkasan.kasPayroll ? { period, kas: ringkasan.kasPayroll } : null);
      setKasGagal(false);
    } catch {
      setKasPayroll(null);
      setKasGagal(true);
    }
  }, [client, kasClient, selectedBranchId, reportRange]);

  useEffect(() => {
    void loadReconciliation();
  }, [loadReconciliation]);

  useEffect(() => {
    if (selectedBranchId) {
      void loadReports();
    }
  }, [selectedBranchId, loadReports]);

  const loadAnomalyPage = async (cursor?: string) => {
    if (!allowed || !reconData) return false;
    setReconLoading(true);
    setReconFailed(false);
    try {
      const anomalies = await client.anomalies(
        { branchId: context?.activeBranchId || undefined, from, until },
        cursor,
      );
      setReconData({ ...reconData, anomalies });
      setAnomalyCursor(cursor);
      return true;
    } catch {
      setReconFailed(true);
      return false;
    } finally {
      setReconLoading(false);
    }
  };

  const loadLegacyPage = async (cursor?: string) => {
    if (!allowed || !reconData) return false;
    setReconLoading(true);
    setReconFailed(false);
    try {
      const legacyCashflow = await client.legacyCashflow(
        { branchId: context?.activeBranchId || undefined, from, until },
        cursor,
      );
      setReconData({ ...reconData, legacyCashflow });
      setLegacyCursor(cursor);
      return true;
    } catch {
      setReconFailed(true);
      return false;
    } finally {
      setReconLoading(false);
    }
  };

  const exportCsv = async () => {
    if (!reconData || !client.exportReport || !context?.hasCapability('finance:export')) return;
    setExporting(true);
    setReconFailed(false);
    try {
      const result = await client.exportReport({
        branchId: context.activeBranchId || undefined,
        from,
        until,
      });
      const blob = new Blob([result.content], { type: String(result.mimeType) });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setReconFailed(true);
    } finally {
      setExporting(false);
    }
  };

  if (!allowed)
    return (
      <Feedback kind="error">
        {t('Anda tidak memiliki izin finance:reconcile untuk membuka modul finansial.')}
      </Feedback>
    );

  const metrics = reconData?.overview.metrics;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t('Keuangan')}
        description={t('Omzet, honor instruktur aktual, biaya lain, dan laba bersih untuk rentang tanggal yang Anda pilih, serta rekonsiliasi transaksi.')}
        actions={
          <div className="flex gap-2">
            {context?.hasCapability('finance:export') && (
              <Button
                variant="secondary"
                leadingIcon={<Download className="h-4 w-4" />}
                disabled={exporting || !reconData || !client.exportReport}
                onClick={() => void exportCsv()}
              >
                {exporting ? t('Mengekspor…') : t('Ekspor CSV')}
              </Button>
            )}
            <Button
              variant="secondary"
              leadingIcon={
                <RefreshCw
                  className={`h-4 w-4 ${reconLoading || reportLoading ? 'animate-spin' : ''}`}
                />
              }
              disabled={reconLoading || reportLoading}
              onClick={() => {
                void loadReconciliation();
                void loadReports();
              }}
            >
              {t('Segarkan')}
            </Button>
          </div>
        }
      />

      {reportError && <Feedback kind="error">{reportError}</Feedback>}
      {reconFailed && (
        <Feedback kind="error">
          {t('Gagal memuat atau mengekspor data finansial server. Silakan coba kembali.')}
        </Feedback>
      )}

      {/* TABS UTAMA: LAPORAN KEUANGAN vs REKONSILIASI */}
      <div className="flex gap-6 border-b border-dd-line">
        <button
          type="button"
          onClick={() => setMainTab('FINANCIAL_REPORTS')}
          className={`-mb-px flex items-center gap-2 pb-3 text-sm sm:text-base font-semibold transition-colors ${
            mainTab === 'FINANCIAL_REPORTS'
              ? 'border-b-2 border-dd-forest text-dd-forest'
              : 'border-b-2 border-transparent text-dd-muted hover:text-dd-ink'
          }`}
        >
          <PieChart className="h-5 w-5" />
          {t('Laporan Keuangan & Honor Instruktur')}
        </button>

        <button
          type="button"
          onClick={() => setMainTab('RECONCILIATION')}
          className={`-mb-px flex items-center gap-2 pb-3 text-sm sm:text-base font-semibold transition-colors ${
            mainTab === 'RECONCILIATION'
              ? 'border-b-2 border-dd-forest text-dd-forest'
              : 'border-b-2 border-transparent text-dd-muted hover:text-dd-ink'
          }`}
        >
          <Scale className="h-5 w-5" />
          {t('Rekonsiliasi Transaksi & Anomali (Opsional)')}
        </button>
      </div>

      {/* ========================================================================= */}
      {/* SECTION: LAPORAN KEUANGAN MENURUT RENTANG TANGGAL                        */}
      {/* ========================================================================= */}
      {mainTab === 'FINANCIAL_REPORTS' && (
        <div className="space-y-6">
          {/* FILTER: CABANG & RENTANG TANGGAL */}
          <Panel className="flex flex-wrap items-end gap-4 p-4">
            <div className="w-64">
              <SearchSelect
                label={t('Cabang Studio')}
                value={selectedBranchId}
                onChange={(val) => setSelectedBranchId(val)}
                options={branches.map((b) => ({ id: b.id, label: `${b.code} - ${b.name}` }))}
                placeholder={t('Pilih Cabang...')}
              />
            </div>

            <label className="grid gap-1 text-[13px] font-bold text-dd-muted">
              {t('Dari tanggal')}
              <input
                type="date"
                value={reportRange.from}
                max={reportRange.until || undefined}
                onChange={(e) => setReportRange((range) => ({ ...range, from: e.target.value }))}
                className="rounded-dd-sm border border-dd-line bg-dd-surface px-3 py-2 text-sm text-dd-ink outline-none transition focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
              />
            </label>
            <label className="grid gap-1 text-[13px] font-bold text-dd-muted">
              {t('Sampai tanggal')}
              <input
                type="date"
                value={reportRange.until}
                min={reportRange.from || undefined}
                onChange={(e) => setReportRange((range) => ({ ...range, until: e.target.value }))}
                className="rounded-dd-sm border border-dd-line bg-dd-surface px-3 py-2 text-sm text-dd-ink outline-none transition focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
              />
            </label>

            <div className="flex flex-wrap gap-2" role="group" aria-label={t('Rentang cepat')}>
              {RANGE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  variant="secondary"
                  onClick={() => setReportRange(presetRange(preset.id))}
                >
                  {t(preset.label)}
                </Button>
              ))}
            </div>
          </Panel>

          {/* SUB-TABS 5 LAPORAN */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setReportTab('PROFIT')}
              className={`flex items-center gap-2 rounded-dd-sm px-4 py-2 text-sm font-semibold transition-colors ${
                reportTab === 'PROFIT'
                  ? 'bg-dd-forest text-white shadow-dd-soft'
                  : 'text-dd-muted hover:bg-dd-surface-muted hover:text-dd-ink'
              }`}
            >
              <PieChart className="h-4 w-4" />
              {t('1. Laba Bersih')}
            </button>

            <button
              type="button"
              onClick={() => setReportTab('OMSET')}
              className={`flex items-center gap-2 rounded-dd-sm px-4 py-2 text-sm font-semibold transition-colors ${
                reportTab === 'OMSET'
                  ? 'bg-dd-forest text-white shadow-dd-soft'
                  : 'text-dd-muted hover:bg-dd-surface-muted hover:text-dd-ink'
              }`}
            >
              <TrendingUp className="h-4 w-4" />
              {t('2. Omset Penjualan')}
            </button>

            <button
              type="button"
              onClick={() => setReportTab('INSTRUCTOR_REALTIME')}
              className={`flex items-center gap-2 rounded-dd-sm px-4 py-2 text-sm font-semibold transition-colors ${
                reportTab === 'INSTRUCTOR_REALTIME'
                  ? 'bg-dd-forest text-white shadow-dd-soft'
                  : 'text-dd-muted hover:bg-dd-surface-muted hover:text-dd-ink'
              }`}
            >
              <Users className="h-4 w-4" />
              {t('3. Biaya Instruktur Aktual')}
            </button>

            <button
              type="button"
              onClick={() => setReportTab('OTHER_COST')}
              className={`flex items-center gap-2 rounded-dd-sm px-4 py-2 text-sm font-semibold transition-colors ${
                reportTab === 'OTHER_COST'
                  ? 'bg-dd-forest text-white shadow-dd-soft'
                  : 'text-dd-muted hover:bg-dd-surface-muted hover:text-dd-ink'
              }`}
            >
              <DollarSign className="h-4 w-4" />
              {t('4. Biaya Operasional Lain')}
            </button>
          </div>

          {(() => {
            // Kelas yang jamnya lewat tetapi belum Selesai tidak masuk honor maupun sesi terpakai.
            const belum = instructorRealtimeData?.kelasBelumSelesai ?? profitData?.kelasBelumSelesai ?? 0;
            if (!belum) return null;
            const bolehSelesaikan = Boolean(
              context?.hasCapability('master:manage') && client.selesaikanKelasLampau,
            );
            return (
              <Feedback kind="warning">
                <span className="block">
                  {t('{n} kelas di periode ini sudah lewat jamnya tetapi belum berstatus Selesai, sehingga honor instruktur dan sesi terpakainya belum masuk laporan ini.', { n: belum })}
                </span>
                {bolehSelesaikan && (
                  <span className="mt-2 block">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={menyelesaikan}
                      onClick={async () => {
                        setMenyelesaikan(true);
                        try {
                          const hasil = await client.selesaikanKelasLampau!({
                            sejak: reportRange.from,
                            branchId:
                              selectedBranchId && selectedBranchId !== 'ALL' ? selectedBranchId : undefined,
                          });
                          setHasilSelesai(
                            t('{n} kelas diselesaikan', { n: hasil.selesai }) +
                              (hasil.dilewati ? `, ${t('{n} dilewati karena belum ada presensi peserta (selesaikan manual setelah dicek)', { n: hasil.dilewati })}` : '') +
                              (hasil.gagal ? `, ${t('{n} gagal', { n: hasil.gagal })}` : '') +
                              '.',
                          );
                          await loadReports();
                        } catch (error) {
                          setHasilSelesai(t(error instanceof Error ? error.message : 'Gagal menyelesaikan kelas.'));
                        } finally {
                          setMenyelesaikan(false);
                        }
                      }}
                    >
                      {menyelesaikan ? t('Menyelesaikan…') : t('Selesaikan kelas yang sudah lewat')}
                    </Button>
                  </span>
                )}
              </Feedback>
            );
          })()}
          {hasilSelesai && <Feedback kind="info">{hasilSelesai}</Feedback>}

          {/* TAB 1: LABA BERSIH */}
          {reportTab === 'PROFIT' && profitData && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label={t('Total Omset Penjualan')}
                  value={formatRupiah(profitData.omsetRp)}
                  tone="success"
                />
                <StatCard
                  label={labelModalLaporan(profitData)}
                  value={formatRupiah(profitData.modalSesiRp ?? 0)}
                  helper={dasarModalLaporan(profitData)}
                  tone="neutral"
                />
                <StatCard
                  label={t('Laba Kotor (Gross Profit)')}
                  value={formatRupiah(profitData.grossProfitRp)}
                  helper={t('Margin {persen}%', { persen: profitData.grossMarginPercent ?? 0 })}
                  tone="success"
                />
                <StatCard
                  label={t('Laba Bersih Aktual')}
                  value={formatRupiah(profitData.netProfitRealtimeRp)}
                  helper={t('Margin {persen}%', { persen: profitData.netMarginPercent ?? (profitData.omsetRp > 0 ? Math.round((profitData.netProfitRealtimeRp / profitData.omsetRp) * 1000) / 10 : 0) })}
                  tone={profitData.netProfitRealtimeRp >= 0 ? 'success' : 'danger'}
                />
              </div>

              <div className="grid gap-6">
                <Panel className="space-y-4 p-5">
                  <div className="flex items-center justify-between border-b border-dd-line/60 pb-3">
                    <h3 className="text-base font-semibold">{t('Laporan Laba Rugi Berjenjang (P&L)')}</h3>
                    <Badge tone={profitData.netProfitRealtimeRp >= 0 ? 'success' : 'danger'}>
                      {t('Margin Bersih: {persen}%', { persen: profitData.netMarginPercent ?? 0 })}
                    </Badge>
                  </div>
                  <div className="space-y-3 divide-y divide-dd-line text-sm">
                    <div className="flex justify-between pt-2">
                      <span className="text-dd-muted">{t('Omzet Penjualan Bersih ({dari} – {sampai}):', { dari: formatDay(profitData.from), sampai: formatDay(profitData.until) })}</span>
                      <span className="font-semibold">{formatRupiah(profitData.omsetRp)}</span>
                    </div>
                    <div className="flex justify-between pt-2 text-dd-warning">
                      <span>
                        (-) {labelModalLaporan(profitData)} ({dasarModalLaporan(profitData)}):
                      </span>
                      <span className="font-semibold">
                        - {formatRupiah(profitData.modalSesiRp ?? 0)}
                      </span>
                    </div>
                    {(profitData.penjualanMinumanRp ?? 0) > 0 && (
                      <div className="flex justify-between pt-2">
                        <span>(+) {t('Penjualan minuman:')}</span>
                        <span className="font-semibold">{formatRupiah(profitData.penjualanMinumanRp ?? 0)}</span>
                      </div>
                    )}
                    <div className="flex justify-between pt-2 font-medium bg-dd-forest/5 px-2 py-1.5 rounded-dd-sm">
                      <span className="text-dd-forest">(=) {t('Laba Kotor (Gross Profit):')}</span>
                      <span className="font-bold text-dd-forest">
                        {formatRupiah(profitData.grossProfitRp)}
                        <span className="ml-1.5 text-xs text-dd-forest/80">({profitData.grossMarginPercent ?? 0}%)</span>
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 text-dd-danger">
                      <span>(-) {t('Beban Operasional Lain:')}</span>
                      <span className="font-semibold">
                        - {formatRupiah(profitData.otherCostRp)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 font-medium bg-dd-surface-muted/50 px-2 py-1.5 rounded-dd-sm">
                      <span className="text-dd-ink">(=) {t('Laba Bersih Operasional:')}</span>
                      <span className="font-bold text-dd-forest">
                        {formatRupiah(profitData.netProfitRealtimeRp)}
                        <span className="ml-1.5 text-xs text-dd-muted">({profitData.netMarginPercent ?? 0}%)</span>
                      </span>
                    </div>
                    <p className="m-0 pt-3 text-dd-muted">
                      {t('Honor instruktur yang dibayar periode ini {nominal} (kelas ter-scan QR, tab 3)', { nominal: formatRupiah(profitData.costRealtimeRp) })}{' '}
                      {profitData.metodeModal === 'PEMAKAIAN'
                        ? t('tidak mengurangi laba di atas.')
                        : t('dibayar dari kas payroll simpanan · tidak mengurangi laba.')}
                      {(profitData.sesiTanpaModal ?? 0) > 0 &&
                        ` ${t('{n} sesi belum punya modal per sesi dan dihitung Rp0; atur di Master Data.', { n: profitData.sesiTanpaModal ?? 0 })}`}
                    </p>
                  </div>
                </Panel>
              </div>

              {kasGagal && (
                <Feedback kind="warning">
                  {t('Kas payroll simpanan belum dapat dimuat. Tekan Segarkan untuk mencoba lagi.')}
                </Feedback>
              )}
              {kasPayroll?.kas.berlaku && (
                <KasPayrollSimpananTabel
                  kas={kasUntukCabang(kasPayroll.kas, selectedBranchId)}
                  judul={`${t('Kas payroll simpanan')} · ${new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${kasPayroll.period}-01T00:00:00Z`))}`}
                  judulId="finance-kas-payroll-title"
                />
              )}
            </div>
          )}

          {/* TAB 2: OMSET */}
          {reportTab === 'OMSET' && omsetData && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label={t('Total Omset Paket PAID')}
                  value={formatRupiah(omsetData.totalOmsetRp)}
                  tone="success"
                />
                <StatCard
                  label={t('Jumlah Transaksi Terbayar')}
                  value={t('{n} Transaksi', { n: omsetData.totalTransactionCount })}
                  tone="neutral"
                />
                <StatCard
                  label={t('Rata-rata Transaksi')}
                  value={
                    omsetData.totalTransactionCount > 0
                      ? formatRupiah(
                          Math.round(omsetData.totalOmsetRp / omsetData.totalTransactionCount),
                        )
                      : 'Rp 0'
                  }
                  tone="neutral"
                />
              </div>

              <Panel className="p-5 space-y-4">
                <h3 className="text-sm font-bold text-dd-muted">
                  {t('Distribusi Metode Pembayaran')}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
                  {Object.entries(omsetData.byPaymentMethod).map(([method, val]) => (
                    <div key={method} className="rounded-dd-md border border-dd-line p-3">
                      <span className="text-[13px] font-bold text-dd-muted">{method}</span>
                      <p className="mt-1 text-base font-semibold">{formatRupiah(val.amountRp)}</p>
                      <p className="text-xs text-dd-muted">{t('{n} pembayaran', { n: val.count })}</p>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel className="space-y-4 p-5">
                <h3 className="text-base font-semibold">{t('Daftar Transaksi Pembelian Paket')}</h3>
                {omsetData.transactions.length === 0 ? (
                  <AdminEmptyState
                    title={t('Tidak Ada Transaksi')}
                    description={t('Belum ada transaksi paket terbayar (PAID) pada rentang tanggal ini.')}
                  />
                ) : (
                  <DataTable<OmsetTransaction>
                    items={omsetData.transactions}
                    rowKey={(tx) => tx.id}
                    mobileCard={(tx) => (
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-dd-muted">{tx.orderNumber}</span>
                          <span className="font-semibold text-dd-success">{formatRupiah(tx.totalAmountRp)}</span>
                        </div>
                        <div className="font-medium text-dd-ink text-sm">{tx.customerName}</div>
                        <div className="text-dd-muted">{tx.packageName} · {tx.paymentMethod}</div>
                        <div className="text-[11px] text-dd-muted">{new Date(tx.paidAt).toLocaleDateString(locale)}</div>
                      </div>
                    )}
                    columns={[
                      { id: 'orderNumber', header: t('Nomor Invoice'), cell: (tx) => tx.orderNumber },
                      { id: 'customerName', header: t('Pelanggan'), cell: (tx) => tx.customerName },
                      { id: 'packageName', header: t('Paket'), cell: (tx) => tx.packageName },
                      {
                        id: 'totalAmountRp',
                        header: t('Total Nominal'),
                        cell: (tx) => (
                          <span className="font-semibold text-dd-success">
                            {formatRupiah(tx.totalAmountRp)}
                          </span>
                        ),
                      },
                      { id: 'paymentMethod', header: t('Metode'), cell: (tx) => tx.paymentMethod },
                      {
                        id: 'paidAt',
                        header: t('Waktu Bayar'),
                        cell: (tx) => new Date(tx.paidAt).toLocaleDateString(locale),
                      },
                    ]}
                  />
                )}
              </Panel>
            </div>
          )}

          {/* TAB 3: COST INSTRUKTUR REALTIME */}
          {reportTab === 'INSTRUCTOR_REALTIME' && instructorRealtimeData && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label={t('Total Beban Instruktur Aktual')}
                  value={formatRupiah(instructorRealtimeData.totalInstructorCostRp)}
                  tone="success"
                />
                <StatCard
                  label={t('Belum Terverifikasi Presensi')}
                  value={formatRupiah(instructorRealtimeData.totalUnverifiedFeeRp)}
                  helper={t('{n} kelas', { n: instructorRealtimeData.unverifiedClassCount })}
                  tone={instructorRealtimeData.unverifiedClassCount > 0 ? 'warning' : 'neutral'}
                />
                <StatCard
                  label={t('Total Jam Mengajar Aktual')}
                  value={t('{n} Jam', { n: instructorRealtimeData.totalTeachingHours })}
                  tone="neutral"
                />
                <StatCard
                  label={t('Jumlah Instruktur Aktif')}
                  value={t('{n} Orang', { n: instructorRealtimeData.instructorCount })}
                  tone="neutral"
                />
              </div>

              <Panel className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dd-line/60 pb-3">
                  <div>
                    <h3 className="text-base font-semibold">
                      {instructorViewMode === 'SUMMARY'
                        ? t('Rekapitulasi Biaya per Instruktur')
                        : t('Audit Detail Presensi & Honor per Sesi Kelas')}
                    </h3>
                    <p className="text-xs text-dd-muted">
                      {instructorViewMode === 'SUMMARY'
                        ? t('Ringkasan jam mengajar, tarif kategori, dan status verifikasi presensi per instruktur.')
                        : t('Daftar audit seluruh kelas selesai dengan verifikasi QR, lokasi geofence/GPS, dan honor modal.')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-dd-md border border-dd-line bg-dd-surface-muted/40 p-1">
                    <button
                      type="button"
                      onClick={() => setInstructorViewMode('SUMMARY')}
                      className={`rounded-dd-sm px-3 py-1.5 text-xs font-semibold transition ${
                        instructorViewMode === 'SUMMARY'
                          ? 'bg-white text-dd-forest shadow-xs'
                          : 'text-dd-muted hover:text-dd-ink'
                      }`}
                    >
                      {t('Rekap Instruktur ({n})', { n: instructorRealtimeData.instructors.length })}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstructorViewMode('SESSIONS')}
                      className={`rounded-dd-sm px-3 py-1.5 text-xs font-semibold transition ${
                        instructorViewMode === 'SESSIONS'
                          ? 'bg-white text-dd-forest shadow-xs'
                          : 'text-dd-muted hover:text-dd-ink'
                      }`}
                    >
                      {t('Rincian per Sesi ({n})', { n: instructorRealtimeData.sessions?.length ?? 0 })}
                    </button>
                  </div>
                </div>

                {instructorRealtimeData.unverifiedClassCount > 0 && (
                  <Feedback kind="warning">
                    {t('{n} kelas senilai {nominal} belum punya presensi instruktur. Verifikasi dari detail kelas di menu Kelas sebelum honor dibayarkan.', {
                      n: instructorRealtimeData.unverifiedClassCount,
                      nominal: formatRupiah(instructorRealtimeData.totalUnverifiedFeeRp),
                    })}
                  </Feedback>
                )}

                {instructorViewMode === 'SUMMARY' ? (
                  instructorRealtimeData.instructors.length === 0 ? (
                    <AdminEmptyState
                      title={t('Belum Ada Aktivitas Kelas')}
                      description={t('Tidak ada slot kelas berstatus COMPLETED pada rentang tanggal ini.')}
                    />
                  ) : (
                    <DataTable<InstructorCostBreakdown>
                      items={instructorRealtimeData.instructors}
                      rowKey={(r) => r.instructorId}
                      mobileCard={(r) => (
                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm text-dd-ink">{r.instructorName}</span>
                            <span className="font-bold text-sm text-dd-forest">{formatRupiah(r.totalFeeRp)}</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1 py-1 text-[11px] text-dd-muted border-y border-dd-line/40">
                            <div>{t('Group: {jam}j ({nominal})', { jam: r.groupHours, nominal: formatRupiah(r.groupFeeRp) })}</div>
                            <div>{t('Semi: {jam}j ({nominal})', { jam: r.semiPrivateHours, nominal: formatRupiah(r.semiPrivateFeeRp) })}</div>
                            <div>{t('Priv: {jam}j ({nominal})', { jam: r.privateHours, nominal: formatRupiah(r.privateFeeRp) })}</div>
                          </div>
                          <div className="flex items-center justify-between text-dd-muted">
                            <span>{t('Total durasi:')} <strong>{t('{n} jam', { n: r.totalHours })}</strong></span>
                            {r.unverifiedClassCount > 0 && (
                              <Badge tone="warning">{t('{n} kelas belum verifikasi', { n: r.unverifiedClassCount })}</Badge>
                            )}
                          </div>
                        </div>
                      )}
                      columns={[
                        {
                          id: 'instructorName',
                          header: t('Nama Instruktur'),
                          cell: (r) => <span className="font-bold">{r.instructorName}</span>,
                        },
                        {
                          id: 'groupFeeRp',
                          header: t('Group Class'),
                          cell: (r) => (
                            <div>
                              <span>{formatRupiah(r.groupFeeRp)}</span>
                              <span className="block text-xs text-dd-muted">({t('{n} jam', { n: r.groupHours })})</span>
                            </div>
                          ),
                        },
                        {
                          id: 'semiPrivateFeeRp',
                          header: t('Semi Private'),
                          cell: (r) => (
                            <div>
                              <span>{formatRupiah(r.semiPrivateFeeRp)}</span>
                              <span className="block text-xs text-dd-muted">
                                ({t('{n} jam', { n: r.semiPrivateHours })})
                              </span>
                            </div>
                          ),
                        },
                        {
                          id: 'privateFeeRp',
                          header: t('Private Class'),
                          cell: (r) => (
                            <div>
                              <span>{formatRupiah(r.privateFeeRp)}</span>
                              <span className="block text-xs text-dd-muted">
                                ({t('{n} jam', { n: r.privateHours })})
                              </span>
                            </div>
                          ),
                        },
                        {
                          id: 'totalFeeRp',
                          header: t('Total Honorarium'),
                          cell: (r) => (
                            <div>
                              <span className="font-bold text-dd-forest">
                                {formatRupiah(r.totalFeeRp)}
                              </span>
                              <span className="block text-xs font-semibold text-dd-muted">
                                {t('{n} jam total', { n: r.totalHours })}
                              </span>
                              {r.unverifiedClassCount > 0 && (
                                <span className="mt-1 block">
                                  <Badge tone="warning">
                                    {t('{n} kelas belum terverifikasi', { n: r.unverifiedClassCount })}
                                  </Badge>
                                </span>
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  )
                ) : (
                  (instructorRealtimeData.sessions?.length ?? 0) === 0 ? (
                    <AdminEmptyState
                      title={t('Belum Ada Sesi Kelas')}
                      description={t('Tidak ada slot kelas berstatus COMPLETED pada rentang tanggal ini.')}
                    />
                  ) : (
                    <DataTable<InstructorSessionItem>
                      items={instructorRealtimeData.sessions ?? []}
                      rowKey={(s) => s.slotId}
                      mobileCard={(s) => (
                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <div>
                              <strong className="block text-sm text-dd-ink">{s.classTypeName}</strong>
                              <span className="text-xs text-dd-muted">{s.instructorName} · {s.branchName}</span>
                            </div>
                            <div className="text-right">
                              <strong className="block text-sm text-dd-forest">{formatRupiah(s.feeRp)}</strong>
                              {s.isManualFee ? (
                                <Badge tone="warning">{t('Tarif Tetap Manual')}</Badge>
                              ) : (
                                <span className="text-[11px] text-dd-muted">{formatRupiah(s.feePerJamRp)}/{t('j')}</span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-dd-muted pt-1 border-t border-dd-line/40">
                            <span>
                              {formatTanggalSingkat(s.startAt)} ·{' '}
                              {new Date(s.startAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} -{' '}
                              {new Date(s.endAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} ({t('{n} jam', { n: s.teachingHours })})
                            </span>
                            <Badge tone={s.attendanceVerified ? 'success' : 'warning'}>
                              {s.attendanceVerified ? t('Terverifikasi') : t('Belum Verifikasi')}
                            </Badge>
                          </div>
                        </div>
                      )}
                      columns={[
                        {
                          id: 'time',
                          header: t('Waktu Kelas'),
                          cell: (s) => (
                            <div>
                              <strong className="block text-xs font-semibold text-dd-ink">
                                {new Date(s.startAt).toLocaleDateString(locale, {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </strong>
                              <span className="text-xs text-dd-muted">
                                {new Date(s.startAt).toLocaleTimeString(locale, {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}{' '}
                                -{' '}
                                {new Date(s.endAt).toLocaleTimeString(locale, {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}{' '}
                                ({t('{n} jam', { n: s.teachingHours })})
                              </span>
                            </div>
                          ),
                        },
                        {
                          id: 'classType',
                          header: t('Jenis Kelas & Cabang'),
                          cell: (s) => (
                            <div>
                              <span className="font-semibold text-dd-ink">{s.classTypeName}</span>
                              <span className="block text-xs text-dd-muted">{s.branchName}</span>
                            </div>
                          ),
                        },
                        {
                          id: 'instructor',
                          header: t('Instruktur'),
                          cell: (s) => <span className="font-medium text-dd-ink">{s.instructorName}</span>,
                        },
                        {
                          id: 'fee',
                          header: t('Honor Sesi (Modal)'),
                          cell: (s) => (
                            <div>
                              <span className="font-bold text-dd-forest">{formatRupiah(s.feeRp)}</span>
                              {s.isManualFee ? (
                                <span className="ml-1.5 inline-block text-[10px]">
                                  <Badge tone="warning">{t('Tarif Tetap Manual')}</Badge>
                                </span>
                              ) : (
                                <span className="block text-xs text-dd-muted">
                                  {formatRupiah(s.feePerJamRp)}/{t('jam')}
                                </span>
                              )}
                            </div>
                          ),
                        },
                        {
                          id: 'attendance',
                          header: t('Status Presensi & Geofence'),
                          cell: (s) => (
                            <div className="space-y-1">
                              {s.attendanceVerified ? (
                                <>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge tone="success">{t('Terverifikasi QR')}</Badge>
                                    {s.distanceMeters !== null && (
                                      <Badge tone={s.isWithinGeofence ? 'success' : 'warning'}>
                                        {s.isWithinGeofence ? t('Dalam Area') : t('Di Luar Area')} ({s.distanceMeters}m)
                                      </Badge>
                                    )}
                                  </div>
                                  {s.attendanceTime && (
                                    <span className="block text-[11px] text-dd-muted">
                                      {t('Scan:')}{' '}
                                      {new Date(s.attendanceTime).toLocaleTimeString(locale, {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <Badge tone="danger">{t('Belum Presensi')}</Badge>
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  )
                )}
              </Panel>
            </div>
          )}



          {/* TAB 5: OTHER COST */}
          {reportTab === 'OTHER_COST' && otherCostData && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label={t('Total Biaya Operasional')}
                  value={formatRupiah(otherCostData.totalOtherCostRp)}
                  tone="danger"
                />
                <StatCard
                  label={t('Jumlah Pengeluaran')}
                  value={t('{n} Item', { n: otherCostData.items.length })}
                  tone="neutral"
                />
                <StatCard
                  label={t('Rentang Tanggal')}
                  value={`${formatDay(otherCostData.from ?? reportRange.from)} – ${formatDay(otherCostData.until ?? reportRange.until)}`}
                  tone="neutral"
                />
              </div>

              {canManageCosts && selectedBranchId && (
                <OtherCostForm
                  client={client}
                  branchId={selectedBranchId}
                  onCreated={() => void loadReports()}
                />
              )}

              <Panel className="p-5 space-y-3">
                <h3 className="text-sm font-bold text-dd-muted">
                  {t('Distribusi Kategori Beban')}
                </h3>
                <div className="grid gap-4 sm:grid-cols-3 md:grid-cols-6">
                  {Object.entries(otherCostData.byCategory).map(([cat, val]) => (
                    <div key={cat} className="rounded-dd-md border border-dd-line p-3">
                      <span className="text-[13px] font-bold text-dd-muted">{cat}</span>
                      <p className="mt-1 text-sm font-semibold">{formatRupiah(val.amountRp)}</p>
                      <p className="text-xs text-dd-muted">{t('{n} transaksi', { n: val.count })}</p>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel className="space-y-4 p-5">
                <h3 className="text-base font-semibold">{t('Daftar Pengeluaran Operasional')}</h3>
                {otherCostData.items.length === 0 ? (
                  <AdminEmptyState
                    title={t('Belum Ada Biaya Operasional')}
                    description={t('Belum ada biaya operasional pada rentang tanggal ini.')}
                  />
                ) : (
                  <DataTable<OtherCostItem>
                    items={otherCostData.items}
                    rowKey={(c) => c.id}
                    mobileCard={(c) => (
                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <Badge tone="neutral">{c.category}</Badge>
                          <span className="font-bold text-sm text-dd-danger">{formatRupiah(c.amountRp)}</span>
                        </div>
                        <div className="font-medium text-dd-ink">{c.description}</div>
                        <div className="flex items-center justify-between text-[11px] text-dd-muted pt-1 border-t border-dd-line/40">
                          <span>{formatDay(c.incurredOn)} · {c.createdByName}</span>
                          <div className="flex gap-2">
                            {canManageCosts && client.updateOtherCost && (
                              <button
                                type="button"
                                className="text-dd-forest font-semibold hover:underline"
                                onClick={() => setEditingCost(c)}
                              >
                                {t('Ubah')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="text-dd-danger font-semibold hover:underline flex items-center gap-0.5"
                              onClick={() => setCostToDelete(c)}
                            >
                              {t('Hapus')}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    columns={[
                      { id: 'incurredOn', header: t('Tanggal'), cell: (c) => formatDay(c.incurredOn) },
                      { id: 'category', header: t('Kategori'), cell: (c) => c.category },
                      { id: 'description', header: t('Deskripsi'), cell: (c) => c.description },
                      {
                        id: 'amountRp',
                        header: t('Nominal'),
                        cell: (c) => (
                          <span className="font-semibold text-dd-danger">
                            {formatRupiah(c.amountRp)}
                          </span>
                        ),
                      },
                      { id: 'createdByName', header: t('Dicatat Oleh'), cell: (c) => c.createdByName },
                      {
                        id: 'id',
                        header: t('Aksi'),
                        cell: (c) => (
                          <div className="flex flex-wrap gap-1">
                            {canManageCosts && client.updateOtherCost && (
                              <Button variant="ghost" onClick={() => setEditingCost(c)}>
                                {t('Ubah')}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              leadingIcon={<Trash2 className="h-4 w-4 text-dd-danger" />}
                              onClick={() => setCostToDelete(c)}
                            >
                              {t('Hapus')}
                            </Button>
                          </div>
                        ),
                      },
                    ]}
                  />
                )}
              </Panel>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION: REKONSILIASI TRANSAKSI & ANOMALI (LEGACY VIEW)                   */}
      {/* ========================================================================= */}
      {mainTab === 'RECONCILIATION' && (
        <div className="space-y-6">
          <Panel className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold">{t('Rekonsiliasi transaksi')}</h2>
              <p className="text-sm text-dd-muted">
                {t('Ringkasan pembayaran pesanan yang diharapkan dan yang diterima per periode.')}
              </p>
            </div>
            <FilterBar>
              <div className="flex flex-wrap gap-3">
                <label className="grid gap-1 text-xs font-bold text-dd-muted">
                  {t('Dari tanggal')}
                  <input
                    className="rounded-dd-sm border border-dd-line bg-dd-surface px-3 py-2 text-sm text-dd-ink outline-none transition focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
                    type="date"
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-xs font-bold text-dd-muted">
                  {t('Sampai tanggal')}
                  <input
                    className="rounded-dd-sm border border-dd-line bg-dd-surface px-3 py-2 text-sm text-dd-ink outline-none transition focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
                    type="date"
                    value={until}
                    onChange={(event) => setUntil(event.target.value)}
                  />
                </label>
              </div>
            </FilterBar>
          </Panel>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label={t('Ekspektasi Pembayaran')}
              value={formatRupiah(metrics?.expectedRp ?? 0)}
              tone="neutral"
            />
            <StatCard
              label={t('Diterima Rekening')}
              value={formatRupiah(metrics?.receivedRp ?? 0)}
              tone="neutral"
            />
            <StatCard
              label={t('Disetujui Manual / Gateway')}
              value={formatRupiah(metrics?.approvedRp ?? 0)}
              tone="success"
            />
          </div>

          {/* Anomali Table: tampil hanya jika ada hasil pemeriksaan */}
          {((reconData?.anomalies.items.length ?? 0) > 0 || anomalyCursorHistory.length > 0) && (
          <Panel className="space-y-4 p-5">
            <h3 className="text-base font-semibold">{t('Deteksi Anomali Rekonsiliasi')}</h3>
            <DataTable
              rowNumberOffset={pageOffset(anomalyCursorHistory.length)}
              items={reconData?.anomalies.items ?? []}
              loading={reconLoading}
              rowKey={(item) => item.purchaseId}
              emptyTitle={t('Tidak Ada Anomali Rekonsiliasi')}
              emptyDescription={t('Tidak ada pembayaran tertahan dan tidak ada instruktur yang terlambat check-in.')}
              mobileCard={(item: any) => (
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge tone={item.severity === 'ERROR' ? 'danger' : 'warning'}>
                      {formatSeverity(item.severity)}
                    </Badge>
                    <span className="font-bold text-dd-ink">{item.code === 'INSTRUKTUR_TERLAMBAT' ? '—' : formatRupiah(item.amountRp)}</span>
                  </div>
                  <div className="font-semibold text-dd-ink">
                    {formatAnomalyType(item.code)}
                  </div>
                  {item.message && <div className="text-dd-muted">{t(item.message)}</div>}
                  <div className="flex items-center justify-between text-[11px] text-dd-muted pt-1 border-t border-dd-line/40">
                    <span>{branches.find((b) => b.code === item.branchCode)?.name || formatStudioName(item.branchCode, 'short')} · {new Date(item.submittedAt).toLocaleDateString(locale)}</span>
                    <Link href={item.href || '#'} className="font-semibold text-dd-forest hover:underline">
                      {item.code === 'INSTRUKTUR_TERLAMBAT' ? `${t('Buka Jadwal')} →` : `${t('Buka Pembayaran')} →`}
                    </Link>
                  </div>
                </div>
              )}
              columns={[
                {
                  id: 'branch',
                  header: t('Studio/Cabang'),
                  cell: (item: any) =>
                    branches.find((b) => b.code === item.branchCode)?.name || formatStudioName(item.branchCode, 'short'),
                },
                {
                  id: 'severity',
                  header: t('Tingkat Urgensi'),
                  cell: (item: any) => (
                    <Badge tone={item.severity === 'ERROR' ? 'danger' : 'warning'}>
                      {formatSeverity(item.severity)}
                    </Badge>
                  ),
                },
                {
                  id: 'code',
                  header: t('Jenis Anomali'),
                  cell: (item: any) => (
                    <span className="text-xs font-medium text-dd-ink">
                      {formatAnomalyType(item.code)}
                      {item.message && <span className="block font-normal text-dd-muted">{t(item.message)}</span>}
                    </span>
                  ),
                },
                {
                  id: 'amount',
                  header: t('Nominal'),
                  cell: (item: any) => (item.code === 'INSTRUKTUR_TERLAMBAT' ? '—' : formatRupiah(item.amountRp)),
                },
                {
                  id: 'date',
                  header: t('Waktu'),
                  cell: (item: any) =>
                    new Date(item.submittedAt).toLocaleDateString(locale),
                },
                {
                  id: 'action',
                  header: t('Aksi'),
                  cell: (item: any) => (
                    <Link
                      href={item.href || '#'}
                      className="text-xs font-semibold text-dd-forest hover:underline"
                    >
                      {item.code === 'INSTRUKTUR_TERLAMBAT' ? t('Buka Jadwal') : t('Buka Pembayaran')}
                    </Link>
                  ),
                },
              ]}
            />
            {reconData && (
              <div className="border-t border-dd-line p-4">
                <Pagination
                  hasPrevious={anomalyCursorHistory.length > 0 && !reconLoading}
                  hasNext={Boolean(reconData.anomalies.page.nextCursor) && !reconLoading}
                  currentPage={anomalyCursorHistory.length + 1}
                  onPrevious={() => {
                    const previous = anomalyCursorHistory.at(-1) ?? '';
                    void loadAnomalyPage(previous || undefined).then((loaded) => {
                      if (loaded) setAnomalyCursorHistory((current) => current.slice(0, -1));
                    });
                  }}
                  onNext={() => {
                    const next = reconData.anomalies.page.nextCursor;
                    if (!next) return;
                    void loadAnomalyPage(next).then((loaded) => {
                      if (loaded)
                        setAnomalyCursorHistory((current) => [...current, anomalyCursor ?? '']);
                    });
                  }}
                />
              </div>
            )}
          </Panel>
          )}

          {/* Arus kas lama: tampil hanya jika ada datanya */}
          {((reconData?.legacyCashflow.items.length ?? 0) > 0 || legacyCursorHistory.length > 0) && (
          <Panel className="space-y-4 p-5">
            <h3 className="text-base font-semibold">{t('Entri arus kas lama (v1)')}</h3>
            <DataTable
              rowNumberOffset={pageOffset(legacyCursorHistory.length)}
              items={reconData?.legacyCashflow.items ?? []}
              loading={reconLoading}
              rowKey={(item) => item.id}
              emptyTitle={t('Arus kas lama (v1) belum terhubung')}
              emptyDescription={t('Belum ada data v1 yang dapat ditampilkan.')}
              mobileCard={(item: any) => (
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge tone={item.type === 'INCOME' ? 'success' : 'warning'}>
                      {item.type === 'INCOME' ? t('Pemasukan') : t('Pengeluaran')}
                    </Badge>
                    <span className="font-bold text-sm text-dd-ink">{formatRupiah(item.amountRp)}</span>
                  </div>
                  <div className="font-medium text-dd-ink">{item.description ?? '—'}</div>
                  <div className="text-[11px] text-dd-muted pt-1 border-t border-dd-line/40">
                    {item.branch?.name ?? t('Global')} · {new Date(item.occurredAt).toLocaleDateString(locale)}
                  </div>
                </div>
              )}
              columns={[
                {
                  id: 'date',
                  header: t('Tanggal'),
                  cell: (item) => new Date(item.occurredAt).toLocaleDateString(locale),
                },
                {
                  id: 'type',
                  header: t('Tipe'),
                  cell: (item) => (
                    <Badge tone={item.type === 'INCOME' ? 'success' : 'warning'}>
                      {item.type === 'INCOME' ? t('Pemasukan') : t('Pengeluaran')}
                    </Badge>
                  ),
                },
                {
                  id: 'description',
                  header: t('Deskripsi'),
                  cell: (item) => item.description ?? '—',
                },
                {
                  id: 'branch',
                  header: t('Studio/Cabang'),
                  cell: (item) => item.branch?.name ?? t('Global'),
                },
                { id: 'amount', header: t('Nominal'), cell: (item) => formatRupiah(item.amountRp) },
              ]}
            />
            {reconData && (
              <div className="border-t border-dd-line p-4">
                <Pagination
                  previousAriaLabel={t('Arus kas lama (v1) sebelumnya')}
                  nextAriaLabel={t('Arus kas lama (v1) berikutnya')}
                  hasPrevious={legacyCursorHistory.length > 0 && !reconLoading}
                  hasNext={Boolean(reconData.legacyCashflow.page.nextCursor) && !reconLoading}
                  currentPage={legacyCursorHistory.length + 1}
                  onPrevious={() => {
                    const previous = legacyCursorHistory.at(-1) ?? '';
                    void loadLegacyPage(previous || undefined).then((loaded) => {
                      if (loaded) setLegacyCursorHistory((current) => current.slice(0, -1));
                    });
                  }}
                  onNext={() => {
                    const next = reconData.legacyCashflow.page.nextCursor;
                    if (!next) return;
                    void loadLegacyPage(next).then((loaded) => {
                      if (loaded) setLegacyCursorHistory((current) => [...current, legacyCursor ?? '']);
                    });
                  }}
                />
              </div>
            )}
          </Panel>
          )}
        </div>
      )}
      <ReasonDialog
        open={Boolean(costToDelete)}
        title={t('Hapus biaya operasional?')}
        description={
          costToDelete
            ? `${costToDelete.category} · ${costToDelete.description}. ${t('Biaya ini dihapus permanen dan tidak dapat dipulihkan.')}`
            : undefined
        }
        confirmLabel={t('Hapus biaya')}
        tone="danger"
        maxLength={500}
        onCancel={() => setCostToDelete(null)}
        onConfirm={(reason) => {
          const cost = costToDelete;
          if (!cost) return;
          setCostToDelete(null);
          void (async () => {
            try {
              await client.deleteOtherCost?.(cost.id, reason);
              void loadReports();
            } catch (error) {
              feedback.showToast({
                tone: 'danger',
                title: t('Biaya belum dapat dihapus'),
                message: t(financeFailureMessage(error)),
              });
            }
          })();
        }}
      />
      <OtherCostEditDialog
        cost={editingCost}
        onSave={(id, input) => client.updateOtherCost?.(id, input) ?? Promise.resolve()}
        onClose={() => setEditingCost(null)}
        onSaved={() => void loadReports()}
      />
    </div>
  );
}
