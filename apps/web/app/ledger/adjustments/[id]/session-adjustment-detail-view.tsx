'use client';

import { ArrowLeft, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserLedgerClient, ledgerFailure, type Adjustment } from '@/api-clients/ledger-client';
import { Button, ButtonLink } from '../../../components/actions';
import { Modal, useAppFeedback } from '../../../components/app-feedback';
import { SelectInput, Textarea } from '../../../components/forms';
import { Badge, Panel, StatCard } from '../../../components/admin/admin-ui';
import { EmptyState, Feedback, Skeleton } from '../../../ui';
import { AdminPageHeader } from '../../../components/admin/admin-page-header';
import { useSessionContext } from '../../../session-context';
import { useBahasa, localeIntl, bahasaAktif } from '../../../lib/bahasa';

const statusCopy = {
  PENDING: { label: 'Menunggu keputusan', tone: 'warning' as const },
  POSTED: { label: 'Diposting ke ledger', tone: 'success' as const },
  REJECTED: { label: 'Ditolak', tone: 'danger' as const },
};

const reasonCopy: Record<string, string> = {
  MIGRATION_CORRECTION: 'Koreksi migrasi',
  ATTENDANCE_CORRECTION: 'Koreksi kehadiran',
  PACKAGE_COMPENSATION: 'Kompensasi paket',
  SUPPORT_RECONCILIATION: 'Rekonsiliasi bantuan',
  // Pembatalan booking setelah batas H-12, diajukan admin dari timetable.
  LATE_CANCELLATION: 'Pembatalan terlambat',
  LATE_CANCELLATION_APPROVED: 'Pembatalan terlambat disetujui',
  LATE_CANCELLATION_REJECTED: 'Pembatalan terlambat ditolak',
  CORRECTION_VERIFIED: 'Koreksi telah diverifikasi',
  INVALID_EVIDENCE: 'Bukti tidak valid',
  DUPLICATE_REQUEST: 'Permintaan duplikat',
  OUT_OF_SCOPE: 'Di luar cakupan',
};

const formatDate = (value?: Date | null) =>
  value
    ? new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      }).format(value)
    : '—';

export function SessionAdjustmentDetailView({ id }: { id: string }) {
  const { t } = useBahasa();
  const searchParams = useSearchParams();
  const requestedReturnTo = searchParams.get('returnTo');
  const returnTo =
    requestedReturnTo?.startsWith('/ledger/adjustments') && !requestedReturnTo.startsWith('//')
      ? requestedReturnTo
      : '/ledger/adjustments';
  const session = useSessionContext();
  const feedback = useAppFeedback();
  const [item, setItem] = useState<Adjustment>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [decisionIntent, setDecisionIntent] = useState<'approve' | 'reject'>();
  const [decisionReason, setDecisionReason] = useState('CORRECTION_VERIFIED');
  const [decisionNote, setDecisionNote] = useState('');
  const decisionKeys = useRef(new Map<string, string>());
  const canDecide = Boolean(session?.hasCapability('ledger:adjust:decide'));

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItem(await browserLedgerClient.getAdjustment(id));
    } catch (cause) {
      setError(await ledgerFailure(cause));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => void load(), [load]);

  const decide = async () => {
    if (!item || !decisionIntent) return;
    const decision = decisionIntent;
    const reasonCode = decisionReason;
    const accepted = await feedback.confirm({
      tone: decision === 'approve' ? 'warning' : 'danger',
      title: decision === 'approve' ? t('Setujui penyesuaian sesi?') : t('Tolak penyesuaian sesi?'),
      message: t('{nama} · perubahan {quantity} sesi · saldo tersedia diproyeksikan menjadi {proyeksi} sesi. Keputusan dicatat pada audit trail.', { nama: item.customer?.displayName ?? t('Pelanggan'), quantity: `${item.quantity > 0 ? '+' : ''}${item.quantity}`, proyeksi: item.projectedAvailable ?? '—' }),
      confirmLabel: decision === 'approve' ? t('Setujui dan posting') : t('Tolak permintaan'),
    });
    if (!accepted) return;
    setBusy(true);
    setError('');
    try {
      const signature = `${item.id}:${decision}:${item.version}:${reasonCode}`;
      const key = decisionKeys.current.get(signature) ?? crypto.randomUUID();
      decisionKeys.current.set(signature, key);
      await browserLedgerClient.decideAdjustment(
        item.id,
        decision,
        { reasonCode, note: decisionNote.trim() || undefined, expectedVersion: item.version },
        key,
      );
      decisionKeys.current.delete(signature);
      setDecisionIntent(undefined);
      setDecisionNote('');
      await load();
      feedback.showToast({
        tone: 'success',
        title: decision === 'approve' ? t('Penyesuaian diposting') : t('Permintaan ditolak'),
        message: t('Saldo dan status terbaru telah dimuat ulang.'),
      });
    } catch (cause) {
      setError(await ledgerFailure(cause));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !item) return <Skeleton label={t('Memuat detail penyesuaian sesi')} />;
  if (!item)
    return (
      <div className="space-y-4">
        <EmptyState
          title={t('Penyesuaian tidak tersedia')}
          description={error || t('Data tidak ditemukan atau berada di luar cakupan cabang Anda.')}
        />
        <div className="text-center">
          <Button onClick={() => void load()}>{t('Coba lagi')}</Button>
        </div>
      </div>
    );

  const status = statusCopy[item.status];
  return (
    <section className="space-y-6" aria-labelledby="adjustment-detail-title">
      <ButtonLink
        href={returnTo}
        variant="ghost"
        leadingIcon={<ArrowLeft className="size-4" aria-hidden="true" />}
      >
        {t('Kembali ke Penyesuaian Sesi')}
      </ButtonLink>
      <AdminPageHeader
        title={item.customer?.displayName ?? t('Pelanggan')}
        titleId="adjustment-detail-title"
        description={`${item.package?.name ?? t('Paket')} · ${item.branch?.name ?? t('Cabang')} · ${item.classType?.name ?? t('Tipe kelas')}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{t(status.label)}</Badge>
            <Button
              variant="secondary"
              loading={loading}
              leadingIcon={<RefreshCw className="size-4" aria-hidden="true" />}
              onClick={() => void load()}
            >
              {t('Perbarui')}
            </Button>
          </div>
        }
      />
      {error && <Feedback kind="error">{error}</Feedback>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Dampak penyesuaian')}>
        <StatCard label={t('Saldo saat diminta')} value={String(item.ledgerBalanceAtRequest ?? '—')} />
        <StatCard
          label={t('Perubahan')}
          value={`${item.quantity > 0 ? '+' : ''}${item.quantity}`}
          tone="warning"
        />
        <StatCard label={t('Saldo sekarang')} value={String(item.currentBalance ?? '—')} />
        <StatCard
          label={t('Proyeksi tersedia')}
          value={String(item.projectedAvailable ?? '—')}
          tone="success"
        />
      </section>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel className="p-5 sm:p-6">
          <h2 className="text-lg font-bold text-dd-ink">{t('Rincian permintaan')}</h2>
          <dl className="mt-5 grid gap-4 sm:grid-cols-2">
            <Detail label={t('Alasan')} value={t(reasonCopy[item.reasonCode] ?? 'Alasan tercatat')} />
            <Detail label={t('Diminta oleh')} value={item.requestedBy?.displayName ?? t('Data legacy')} />
            <Detail label={t('Waktu permintaan')} value={formatDate(item.createdAt)} />
            <Detail label={t('Sesi tertahan')} value={String(item.currentReserved ?? '—')} />
            <Detail
              label={t('Diputuskan oleh')}
              value={item.decidedBy?.displayName ?? t('Belum diputuskan')}
            />
            <Detail label={t('Waktu keputusan')} value={formatDate(item.decidedAt)} />
            <Detail
              label={t('Alasan keputusan')}
              value={item.decisionCode ? t(reasonCopy[item.decisionCode] ?? 'Alasan tercatat') : '—'}
            />
            <Detail label={t('Catatan keputusan')} value={item.decisionNote || t('Tidak ada catatan')} />
            <Detail label={t('Referensi audit')} value={item.auditReference || t('Belum tersedia')} />
          </dl>
        </Panel>
        <Panel className="self-start p-5 sm:p-6">
          <h2 className="text-lg font-bold text-dd-ink">{t('Keputusan')}</h2>
          {item.status !== 'PENDING' ? (
            <p className="mt-3 text-sm leading-6 text-dd-muted">
              {t('Permintaan telah diputuskan dan tidak dapat dimutasi kembali.')}
            </p>
          ) : !canDecide ? (
            <p className="mt-3 text-sm leading-6 text-dd-muted">
              {t('Akun Anda memiliki akses baca. Keputusan dilakukan Manager atau Super Owner.')}
            </p>
          ) : (
            <div className="mt-4 grid gap-2">
              {Boolean(item.requestedBy?.id && session?.session?.id && item.requestedBy.id === session.session.id) && (
                <div className="rounded-dd-md border border-dd-warning/30 bg-dd-warning-soft p-3 text-xs text-dd-warning mb-2">
                  <strong className="block font-semibold">{t('Pemeriksaan Silang Staf:')}</strong>
                  {t('Anda mengajukan permohonan ini. Untuk menjaga transparansi, persetujuan harus dilakukan oleh staf atau manajer lain.')}
                </div>
              )}
              {item.status === 'PENDING' && item.eligibleForApproval === false && (
                <div className="rounded-dd-md border border-dd-danger/30 bg-dd-danger-soft p-3 text-xs text-dd-danger mb-2">
                  <strong className="block font-semibold">{t('Tidak Dapat Disetujui:')}</strong>
                  {t('Saldo paket saat ini tidak mencukupi untuk pengurangan sesi yang diminta (atau masih ada sesi yang tertahan/direservasi).')}
                </div>
              )}
              <Button
                loading={busy}
                disabled={item.eligibleForApproval === false || Boolean(item.requestedBy?.id && session?.session?.id && item.requestedBy.id === session.session.id)}
                leadingIcon={<CheckCircle2 className="size-4" aria-hidden="true" />}
                onClick={() => {
                  setDecisionReason('CORRECTION_VERIFIED');
                  setDecisionIntent('approve');
                }}
              >
                {t('Setujui dan posting')}
              </Button>
              <Button
                variant="danger"
                disabled={busy || Boolean(item.requestedBy?.id && session?.session?.id && item.requestedBy.id === session.session.id)}
                leadingIcon={<XCircle className="size-4" aria-hidden="true" />}
                onClick={() => {
                  setDecisionReason('INVALID_EVIDENCE');
                  setDecisionIntent('reject');
                }}
              >
                {t('Tolak permintaan')}
              </Button>
            </div>
          )}
        </Panel>
      </div>
      <Modal
        open={Boolean(decisionIntent)}
        title={decisionIntent === 'approve' ? t('Setujui penyesuaian sesi') : t('Tolak penyesuaian sesi')}
        description={t('Pilih alasan dan tinjau dampak saldo sebelum mengonfirmasi.')}
        busy={busy}
        dirty={Boolean(decisionNote)}
        onClose={() => {
          setDecisionIntent(undefined);
          setDecisionNote('');
        }}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setDecisionIntent(undefined)}
            >
              {t('Batal')}
            </Button>
            <Button
              variant={decisionIntent === 'reject' ? 'danger' : 'primary'}
              loading={busy}
              onClick={() => void decide()}
            >
              {t('Konfirmasi keputusan')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-4">
          <SelectInput
            label={t('Alasan keputusan')}
            value={decisionReason}
            onChange={(event) => setDecisionReason(event.target.value)}
          >
            {(decisionIntent === 'approve'
              ? ['CORRECTION_VERIFIED']
              : ['INVALID_EVIDENCE', 'DUPLICATE_REQUEST', 'OUT_OF_SCOPE']
            ).map((code) => (
              <option key={code} value={code}>
                {t(reasonCopy[code] ?? '')}
              </option>
            ))}
          </SelectInput>
          <Textarea
            label={t('Catatan keputusan (opsional)')}
            value={decisionNote}
            maxLength={500}
            onChange={(event) => setDecisionNote(event.target.value)}
          />
        </div>
      </Modal>
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-dd-md bg-dd-surface-muted p-4">
      <dt className="text-[13px] font-bold text-dd-muted">{label}</dt>
      <dd className="mt-2 text-sm font-semibold text-dd-ink">{value}</dd>
    </div>
  );
}
