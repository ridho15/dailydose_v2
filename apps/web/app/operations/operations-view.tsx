'use client';
import { useEffect, useState } from 'react';
import {
  browserOperationsClient,
  operationsFailure,
  type NotificationOccurrence,
  type NotificationOccurrencePage,
  type OperationsClient,
} from '@/api-clients/operations-client';
import { reminderClient, type AutoCancelResult } from '@/api-clients/reminder-client';
import { EmptyState, Feedback, Skeleton, StatusBadge } from '../ui';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { useSessionContext } from '../session-context';
import { Button } from '../components/actions';
import { useAppFeedback } from '../components/app-feedback';
import {
  Badge,
  DataTable,
  FilterBar,
  Pagination,
  Panel,
  StatCard,
} from '../components/admin/admin-ui';
import { SelectInput, TextInput } from '../components/forms';
import { pageOffset } from '../lib/pagination';
import { useBahasa, localeIntl, bahasaAktif } from '../lib/bahasa';

const statusLabel: Record<string, string> = {
  PENDING: 'Menunggu',
  SENDING: 'Sedang dikirim',
  ACCEPTED_BY_SMTP: 'Diterima server email',
  FAILED_RETRYABLE: 'Gagal—dapat dicoba lagi',
  FAILED_TERMINAL: 'Gagal permanen',
  EXPIRED: 'Kedaluwarsa',
  FALLBACK_IN_APP: 'Dialihkan ke notifikasi aplikasi',
};

const formatStart = (value: string) =>
  new Intl.DateTimeFormat(localeIntl(bahasaAktif()), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export function OperationsView({
  client = browserOperationsClient,
  evaluator = reminderClient,
  access,
}: {
  client?: OperationsClient;
  evaluator?: { triggerAutoCancel(): Promise<AutoCancelResult> };
  /** Menimpa izin dari sesi (dipakai tes): pemulihan email dan menjalankan evaluasi kuota. */
  access?: { canRecover?: boolean; canRunEvaluation?: boolean };
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [emailPage, setEmailPage] = useState<NotificationOccurrencePage>();
  const [emailStatusFilter, setEmailStatusFilter] = useState('');
  const [emailCursor, setEmailCursor] = useState<string>();
  const [emailCursorHistory, setEmailCursorHistory] = useState<(string | undefined)[]>([]);
  const [emailRetryReason, setEmailRetryReason] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<AutoCancelResult>();
  const [evaluationFailure, setEvaluationFailure] = useState<string>();
  const sessionContext = useSessionContext();
  const session = sessionContext?.status === 'authenticated' ? sessionContext : undefined;
  const canRecover = access?.canRecover ?? session?.hasCapability('operations:recover') ?? false;
  const canRunEvaluation =
    access?.canRunEvaluation ?? session?.hasCapability('automation:run') ?? false;
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await action();
      setMessage(success);
    } catch (error) {
      setFailure(operationsFailure(error));
    } finally {
      setBusy(false);
    }
  };
  const runEvaluation = async () => {
    const accepted = await feedback.confirm({
      tone: 'warning',
      title: t('Jalankan evaluasi kuota H-24?'),
      message:
        t('Kelas yang kuotanya belum terpenuhi akan dibatalkan, reservasi pesertanya dilepas, dan peserta serta instruktur diberi tahu lewat WhatsApp. Tindakan ini tidak dapat dibatalkan.'),
      confirmLabel: t('Jalankan evaluasi'),
    });
    if (!accepted) return;
    setEvaluating(true);
    setEvaluationFailure(undefined);
    try {
      setEvaluation(await evaluator.triggerAutoCancel());
    } catch (error) {
      setEvaluation(undefined);
      setEvaluationFailure(operationsFailure(error));
    } finally {
      setEvaluating(false);
    }
  };
  useEffect(() => {
    if (!client.listEmails) return;
    let active = true;
    setBusy(true);
    setFailure(undefined);
    client
      .listEmails(emailStatusFilter || undefined, emailCursor)
      .then((email) => {
        if (active) setEmailPage(email);
      })
      .catch((error) => {
        if (active) setFailure(operationsFailure(error));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [client, emailCursor, emailStatusFilter]);
  return (
    <section className="space-y-6" aria-labelledby="operations-title">
      <AdminPageHeader
        title={t('Operasional')}
        titleId="operations-title"
        description={t('Jalankan evaluasi kuota H-24 dan pantau pengiriman email transaksional.')}
        badges={<StatusBadge tone="info">{t('Ops / Super Owner')}</StatusBadge>}
      />
      <Panel className="space-y-4 p-6 sm:p-8">
        <div>
          <p className="text-[13px] font-bold text-dd-muted">{t('Kelas')}</p>
          <h2 className="mt-2 text-2xl font-semibold text-dd-ink">{t('Evaluasi kuota H-24')}</h2>
          <p className="mt-2 text-sm text-dd-muted">
            {t('Kelas yang sudah masuk batas konfirmasi diperiksa: kuota terpenuhi → dikonfirmasi; kurang dari minimum → dibatalkan otomatis, reservasi dilepas, dan peserta serta instruktur diberi tahu lewat WhatsApp. Evaluasi dijalankan manual dari sini atau dari halaman Reminder.')}
          </p>
        </div>
        {canRunEvaluation ? (
          <div>
            <Button loading={evaluating} disabled={evaluating} onClick={() => void runEvaluation()}>
              {t('Jalankan evaluasi sekarang')}
            </Button>
          </div>
        ) : (
          <Feedback kind="info">
            {t('Anda dapat melihat halaman ini, tetapi menjalankan evaluasi memerlukan izin otomasi.')}
          </Feedback>
        )}
        {evaluationFailure && <Feedback kind="error">{evaluationFailure}</Feedback>}
        {evaluation?.skipped && (
          <Feedback kind="warning">
            {t('Evaluasi otomatis dinonaktifkan di lingkungan ini, jadi tidak ada kelas yang diperiksa. Hubungi administrator sistem bila ini tidak diharapkan.')}
          </Feedback>
        )}
        {evaluation && !evaluation.skipped && (
          <div className="space-y-3" role="status" aria-live="polite">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label={t('Kelas diperiksa')} value={String(evaluation.evaluatedSlotsCount)} />
              <StatCard
                label={t('Dikonfirmasi')}
                value={String(evaluation.confirmedSlotsCount)}
                tone="success"
              />
              <StatCard
                label={t('Dibatalkan')}
                value={String(evaluation.cancelledSlotsCount)}
                tone={evaluation.cancelledSlotsCount > 0 ? 'warning' : undefined}
              />
            </div>
            {evaluation.cancelledSlots.length === 0 ? (
              <p className="m-0 text-sm text-dd-muted">{t('Tidak ada kelas yang dibatalkan pada evaluasi ini.')}</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0">
                {evaluation.cancelledSlots.map((item) => (
                  <li
                    key={item.slotId}
                    className="rounded-dd-md border border-dd-line bg-dd-surface-muted p-3 text-sm"
                  >
                    <strong>{item.className}</strong> · {item.branchName} · {formatStart(item.startAt)}
                    <span className="block text-xs text-dd-muted">
                      {t('{bookedCount} dari minimum {minQuota} peserta · {refundedBookingsCount} reservasi dilepas', { bookedCount: item.bookedCount, minQuota: item.minQuota, refundedBookingsCount: item.refundedBookingsCount })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Panel>
      {busy && <Skeleton label={t('Memuat pengiriman email')} />}
      {failure && <Feedback kind="error">{failure}</Feedback>}
      {message && !busy && <Feedback kind="status">{message}</Feedback>}
      <Panel className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[13px] font-bold text-dd-muted">
              {t('Email transaksional')}
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-dd-ink">{t('Pengiriman email')}</h2>
            <p className="mt-2 text-sm text-dd-muted">
              {t('Penerima tetap dimasking dan percobaan ulang manual selalu masuk audit.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone="info">{t('SMTP terkonfigurasi')}</StatusBadge>
            <StatusBadge tone="warning">{t('Kegagalan terlihat')}</StatusBadge>
          </div>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label={t('Tertunda')} value={String(emailPage?.metrics.pendingCount ?? 0)} />
          <StatCard
            label={t('Diterima')}
            value={`${((emailPage?.metrics.acceptedRateBasisPoints ?? 0) / 100).toFixed(2)}%`}
            tone="success"
          />
          <StatCard
            label={t('Gagal permanen')}
            value={String(emailPage?.metrics.terminalFailureCount ?? 0)}
            tone="warning"
          />
          <StatCard label={t('Percobaan ulang')} value={String(emailPage?.metrics.retryCount ?? 0)} />
          <StatCard
            label={t('Usia antrean')}
            value={`${emailPage?.metrics.queueAgeSeconds ?? 0}s`}
            helper={t('Menunggu batas kirim: {jumlah}', { jumlah: emailPage?.metrics.rateLimitWaitCount ?? 0 })}
          />
        </div>
      </Panel>
      <FilterBar>
        <SelectInput
          label={t('Filter status email')}
          aria-label={t('Filter status email')}
          value={emailStatusFilter}
          onChange={(event) => {
            setEmailStatusFilter(event.target.value);
            setEmailCursor(undefined);
            setEmailCursorHistory([]);
          }}
        >
          <option value="">{t('Semua status')}</option>
          {[
            'PENDING',
            'SENDING',
            'ACCEPTED_BY_SMTP',
            'FAILED_RETRYABLE',
            'FAILED_TERMINAL',
            'EXPIRED',
            'FALLBACK_IN_APP',
          ].map((status) => (
            <option key={status} value={status}>
              {t(statusLabel[status] ?? '')}
            </option>
          ))}
        </SelectInput>
        <TextInput
          label={t('Alasan mencoba kembali')}
          aria-label={t('Alasan mencoba kembali pengiriman email')}
          value={emailRetryReason}
          onChange={(event) => setEmailRetryReason(event.target.value)}
          placeholder={t('Contoh: konfigurasi email sudah diperbaiki')}
        />
      </FilterBar>
      {emailPage && emailPage.items.length === 0 ? (
        <EmptyState
          title={t('Belum ada delivery email')}
          description={t('Ubah filter atau muat ulang antrean.')}
        />
      ) : emailPage ? (
        <DataTable
          rowNumberOffset={pageOffset(emailCursorHistory.length)}
          items={emailPage.items}
          rowKey={(item) => item.id}
          columns={[
            {
              id: 'status',
              header: t('Status'),
              cell: (item) => (
                <Badge
                  tone={
                    item.status === 'ACCEPTED_BY_SMTP'
                      ? 'success'
                      : ['FAILED_TERMINAL', 'FALLBACK_IN_APP', 'EXPIRED'].includes(item.status)
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {t(statusLabel[item.status] ?? 'Status tidak dikenal')}
                </Badge>
              ),
            },
            {
              id: 'recipient',
              header: t('Penerima'),
              cell: (item) => item.recipientMasked,
            },
            { id: 'event', header: t('Peristiwa'), cell: (item) => humanizeEvent(item.eventType) },
            {
              id: 'attempt',
              header: t('Percobaan'),
              cell: (item) => `${item.attemptCount}/${item.maxAttempts}`,
            },
            {
              id: 'action',
              header: t('Pemulihan'),
              cell: (item) => (
                <Button
                  variant="secondary"
                  disabled={
                    busy ||
                    !canRecover ||
                    !client.retryEmail ||
                    emailRetryReason.trim().length < 3 ||
                    !['FAILED_TERMINAL', 'FAILED_RETRYABLE', 'FALLBACK_IN_APP'].includes(
                      item.status,
                    )
                  }
                  onClick={() =>
                    void run(async () => {
                      if (!client.retryEmail) return;
                      const result = await client.retryEmail(item.id, emailRetryReason.trim());
                      setEmailPage((current) =>
                        current
                          ? {
                              ...current,
                              items: current.items.map((delivery) =>
                                delivery.id === item.id
                                  ? ({
                                      ...delivery,
                                      status: result.status,
                                      nextAttemptAt: result.nextAttemptAt,
                                    } as NotificationOccurrence)
                                  : delivery,
                              ),
                            }
                          : current,
                      );
                    }, t('Pengiriman ulang email dijadwalkan.'))
                  }
                >
                  {t('Coba kirim kembali')}
                </Button>
              ),
            },
          ]}
          mobileCard={(item) => (
            <div>
              <div className="flex items-center justify-between gap-3">
                <Badge tone={item.status === 'ACCEPTED_BY_SMTP' ? 'success' : 'warning'}>
                  {t(statusLabel[item.status] ?? 'Status tidak dikenal')}
                </Badge>
                <span className="text-xs text-dd-muted">{item.recipientMasked}</span>
              </div>
              <p className="mt-3 break-all text-sm">{humanizeEvent(item.eventType)}</p>
              <p className="mt-1 text-xs text-dd-muted">
                {t('{attemptCount}/{maxAttempts} percobaan · {rateLimitWaitCount} jeda', { attemptCount: item.attemptCount, maxAttempts: item.maxAttempts, rateLimitWaitCount: item.rateLimitWaitCount })}
              </p>
            </div>
          )}
        />
      ) : null}
      {emailPage && (
        <Pagination
          hasPrevious={emailCursorHistory.length > 0}
          hasNext={Boolean(emailPage.page.nextCursor)}
          currentPage={emailCursorHistory.length + 1}
          onPrevious={() => {
            const history = [...emailCursorHistory];
            setEmailCursor(history.pop());
            setEmailCursorHistory(history);
          }}
          onNext={() => {
            const next = emailPage.page.nextCursor;
            if (!next) return;
            setEmailCursorHistory((current) => [...current, emailCursor]);
            setEmailCursor(next);
          }}
        />
      )}
    </section>
  );
}

function humanizeEvent(value: string) {
  return value.replace(/[._-]+/gu, ' ').replace(/\b\w/gu, (character) => character.toUpperCase());
}
