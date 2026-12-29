'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  browserClassSlotClient,
  classSlotFailure,
  type ClassSlotClient,
  type RiwayatKelasItem,
} from '../../../api-clients/class-slot-client';
import { AdminPageHeader } from '../../../components/admin/admin-page-header';
import { Badge, DataTable, FilterBar, Panel } from '../../../components/admin/admin-ui';
import { Button, ButtonLink } from '../../../components/actions';
import { Modal, useAppFeedback } from '../../../components/app-feedback';
import { CheckboxInput, SelectInput, Textarea, TextInput } from '../../../components/forms';
import { formatBranchDay, formatBranchTime, localDateKey, zonedLocalDateTime } from '../../../lib/class-time';
import { useSessionContext } from '../../../session-context';
import { useBahasa } from '../../../lib/bahasa';
import { Feedback } from '../../../ui';
import {
  cancellationLabels,
  statusLabels,
  type CancellationReason,
} from '../../../classes/class-slot-presenters';

const DAY_MS = 86_400_000;
const STATUS_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  COMPLETED: 'success',
  PUBLISHED: 'warning',
  CONFIRMED: 'warning',
  CANCELLED: 'danger',
  AUTO_CANCELLED: 'danger',
};
const BISA_DISELESAIKAN = ['PUBLISHED', 'CONFIRMED'];

/**
 * Riwayat kelas yang sudah lewat untuk staf: siapa hadir, apakah instruktur tercatat hadir, dan
 * apakah honornya terhitung. Dua aksi langsung dari baris: catat presensi instruktur dan selesaikan
 * kelas, supaya kelas yang tertinggal tidak perlu dicari satu per satu di timetable.
 */
export function ClassHistoryView({
  client = browserClassSlotClient,
  initialNow,
}: {
  client?: ClassSlotClient;
  initialNow?: Date;
}) {
  const feedback = useAppFeedback();
  const { t } = useBahasa();
  const sessionContext = useSessionContext();
  const branch =
    sessionContext?.activeBranch ??
    (sessionContext?.session?.branches?.length === 1 ? sessionContext.session.branches[0] : null);
  const timezone = branch?.timezone ?? 'Asia/Jakarta';
  const now = useMemo(() => initialNow ?? new Date(), [initialNow]);
  const canManage = Boolean(sessionContext?.hasCapability('class-slot:manage'));
  const canAttend = Boolean(sessionContext?.hasCapability('attendance:manage'));
  const isSuperOwner = Boolean(sessionContext?.session?.roles?.includes('SUPER_OWNER'));

  const [from, setFrom] = useState(() => localDateKey(new Date(now.getTime() - 30 * DAY_MS), timezone));
  const [until, setUntil] = useState(() => localDateKey(now, timezone));
  const [status, setStatus] = useState('');
  const [tanpaPresensi, setTanpaPresensi] = useState(false);
  const [items, setItems] = useState<RiwayatKelasItem[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<RiwayatKelasItem | null>(null);
  const [cancelReason, setCancelReason] = useState<CancellationReason | ''>('');
  const [cancelNote, setCancelNote] = useState('');
  const [notifyParticipants, setNotifyParticipants] = useState(false);
  const [overridePaidPayroll, setOverridePaidPayroll] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [payrollBlocked, setPayrollBlocked] = useState(false);

  const openCancelModal = (item: RiwayatKelasItem) => {
    setCancelTarget(item);
    setCancelReason('');
    setCancelNote('');
    setNotifyParticipants(false);
    setOverridePaidPayroll(false);
    setCancelError('');
    setPayrollBlocked(false);
  };

  const closeCancelModal = () => {
    if (busyId) return;
    setCancelTarget(null);
    setCancelError('');
    setPayrollBlocked(false);
  };

  const submitCancel = async () => {
    if (!cancelTarget || !cancelReason) return;
    const isCompleted = cancelTarget.status === 'COMPLETED';
    const noteRequired = isCompleted || cancelReason === 'OTHER_REVIEW_REQUIRED';
    if (noteRequired && cancelNote.trim().length < 3) {
      setCancelError(t('Catatan alasan wajib diisi minimal 3 karakter.'));
      return;
    }
    const expectedVersion = cancelTarget.version ?? 1;
    setBusyId(cancelTarget.id);
    setCancelError('');
    try {
      const hasil = await client.cancel(
        cancelTarget.id,
        cancelReason,
        expectedVersion,
        noteRequired ? cancelNote.trim() : cancelNote.trim() || undefined,
        {
          notifyParticipants,
          ...(isCompleted && overridePaidPayroll ? { overridePaidPayroll: true } : {}),
        },
      );
      setCancelTarget(null);
      setPayrollBlocked(false);
      feedback.showToast({
        tone: 'success',
        title: t('Kelas berhasil dibatalkan'),
        message:
          (hasil.sessionsRestored ?? 0) > 0
            ? t('{kelas} dibatalkan dan {n} sesi paket peserta telah dipulihkan.', {
                kelas: cancelTarget.classTypeName,
                n: hasil.sessionsRestored!,
              })
            : t('{kelas} telah dibatalkan.', { kelas: cancelTarget.classTypeName }),
      });
      await load();
    } catch (error) {
      const code =
        (error as { code?: string; response?: { data?: { error?: { code?: string } } } })?.code ??
        (error as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;
      if (code === 'CLASS_CANCEL_PAYROLL_ALREADY_PAID') {
        setPayrollBlocked(true);
      }
      setCancelError(classSlotFailure(error));
    } finally {
      setBusyId(null);
    }
  };

  const load = useCallback(async () => {
    if (!client.riwayat) return;
    setLoading(true);
    setFailure('');
    try {
      const result = await client.riwayat({
        branchId: branch?.id,
        from: zonedLocalDateTime(from, '00:00', timezone).toISOString(),
        until: zonedLocalDateTime(until, '23:59', timezone).toISOString(),
        status,
        tanpaPresensi,
      });
      setItems(result.items);
      setTruncated(result.truncated);
    } catch (error) {
      setFailure(classSlotFailure(error) ?? '');
    } finally {
      setLoading(false);
    }
  }, [client, branch?.id, from, until, status, tanpaPresensi, timezone]);

  useEffect(() => {
    void load();
  }, [load]);

  const aksi = async (item: RiwayatKelasItem, kerja: () => Promise<boolean>) => {
    setBusyId(item.id);
    try {
      if (await kerja()) await load();
    } catch (error) {
      feedback.showToast({ tone: 'danger', title: t('Gagal memproses kelas'), message: classSlotFailure(error) });
    } finally {
      setBusyId(null);
    }
  };

  const catatPresensi = (item: RiwayatKelasItem) =>
    aksi(item, async () => {
      const ok = await feedback.confirm({
        tone: 'warning',
        title: t('Catat presensi instruktur?'),
        message: t('{nama} dicatat hadir pada kelas ini dan honornya dihitung terverifikasi. Tercatat atas nama Anda.', { nama: item.instructorName ?? t('Instruktur') }),
        confirmLabel: t('Catat hadir'),
      });
      if (!ok) return false;
      await client.verifyInstructorAttendance!(item.id, 'Dicatat dari riwayat kelas');
      return true;
    });

  const selesaikan = (item: RiwayatKelasItem) =>
    aksi(item, async () => {
      const control = await client.completionControl(item.id);
      const ok = await feedback.confirm({
        tone: 'danger',
        title: t('Selesaikan kelas?'),
        message: t('{hadir} hadir dan {absen} tidak hadir akan dicatat. {reservasi} reservasi aktif akan dipakai satu kali.', {
          hadir: control.attendanceCount,
          absen: control.noShowCount,
          reservasi: control.activeReservationCount,
        }),
        confirmLabel: t('Selesaikan kelas'),
      });
      if (!ok) return false;
      await client.complete(item.id, control.expectedVersion, control.controlHash, 'Diselesaikan dari riwayat kelas');
      return true;
    });

  const belumSelesai = items.filter((i) => BISA_DISELESAIKAN.includes(i.status)).length;
  const tanpaPresensiCount = items.filter(
    (i) => i.instructorId && !i.instructorAttendance && i.status !== 'CANCELLED' && i.status !== 'AUTO_CANCELLED',
  ).length;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('Riwayat kelas')}
        description={t('Kelas yang sudah lewat: kehadiran peserta, presensi instruktur, dan honor. Pakai filter untuk menemukan kelas yang belum beres.')}
        actions={
          <ButtonLink href="/workspace/classes" variant="secondary">
            <ArrowLeft className="size-4" aria-hidden="true" /> {t('Kembali ke timetable')}
          </ButtonLink>
        }
      />

      <FilterBar
        label={t('Filter riwayat kelas')}
        onApply={() => void load()}
        applying={loading}
        showReset={false}
      >
        <TextInput label={t('Dari tanggal')} type="date" value={from} max={until} onChange={(e) => setFrom(e.target.value)} />
        <TextInput label={t('Sampai tanggal')} type="date" value={until} min={from} onChange={(e) => setUntil(e.target.value)} />
        <SelectInput label={t('Status kelas')} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('Semua status')}</option>
          {Object.entries(statusLabels)
            .filter(([value]) => value !== 'DRAFT')
            .map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
        </SelectInput>
        <CheckboxInput
          label={t('Hanya tanpa presensi instruktur')}
          checked={tanpaPresensi}
          onChange={(e) => setTanpaPresensi(e.target.checked)}
        />
      </FilterBar>

      {failure && <Feedback kind="error">{failure}</Feedback>}
      {!loading && !failure && (belumSelesai > 0 || tanpaPresensiCount > 0) && (
        <Feedback kind="status">
          {belumSelesai > 0 && `${t('Dari kelas yang tampil: {n} belum diselesaikan.', { n: belumSelesai })} `}
          {tanpaPresensiCount > 0 &&
            t('{n} belum punya presensi instruktur, honornya belum terverifikasi.', { n: tanpaPresensiCount })}
        </Feedback>
      )}
      {truncated && (
        <Feedback kind="status">{t('Hanya 200 kelas terbaru yang tampil. Persempit rentang tanggal untuk melihat sisanya.')}</Feedback>
      )}

      <Panel className="p-0">
        <DataTable
          items={items}
          loading={loading}
          rowKey={(item) => item.id}
          emptyTitle={t('Tidak ada kelas pada rentang ini')}
          emptyDescription={t('Ubah rentang tanggal atau lepas filter untuk melihat kelas lain.')}
          columns={[
            {
              id: 'waktu',
              header: t('Waktu'),
              cell: (item) => (
                <div className="grid">
                  <span className="font-semibold text-dd-ink">
                    {formatBranchDay(localDateKey(new Date(item.startAt), item.timezone), item.timezone, now)}
                  </span>
                  <span className="text-dd-muted">
                    {t('{mulai} sampai {selesai}', {
                      mulai: formatBranchTime(new Date(item.startAt), item.timezone),
                      selesai: formatBranchTime(new Date(item.endAt), item.timezone),
                    })}
                  </span>
                </div>
              ),
            },
            {
              id: 'kelas',
              header: t('Kelas'),
              cell: (item) => (
                <div className="grid">
                  <span className="font-semibold text-dd-ink">{item.classTypeName}</span>
                  <span className="text-dd-muted">
                    {[item.branchName, item.instructorName ?? t('Tanpa instruktur')].join(' · ')}
                  </span>
                </div>
              ),
            },
            {
              id: 'status',
              header: t('Status'),
              cell: (item) => (
                <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>
                  {item.status === 'COMPLETED'
                    ? t('Selesai')
                    : BISA_DISELESAIKAN.includes(item.status)
                      ? t('Belum diselesaikan')
                      : t(statusLabels[item.status] ?? item.status)}
                </Badge>
              ),
            },
            {
              id: 'peserta',
              header: t('Peserta'),
              cell: (item) => (
                <span className="whitespace-nowrap">
                  {t('{hadir} hadir, {absen} tidak hadir', { hadir: item.attendedCount, absen: item.noShowCount })}
                  {item.bookedCount > 0 && t(', {n} belum dicatat', { n: item.bookedCount })}
                  {item.cancelledCount > 0 && t(', {n} batal', { n: item.cancelledCount })}
                  <span className="block text-dd-muted">{t('Kapasitas {n}', { n: item.capacity })}</span>
                </span>
              ),
            },
            {
              id: 'presensi',
              header: t('Presensi instruktur'),
              cell: (item) => {
                if (!item.instructorId) return <span className="text-dd-muted">{t('Tanpa instruktur')}</span>;
                if (item.instructorAttendance)
                  return (
                    <span>
                      {t('Hadir pk {jam}', { jam: formatBranchTime(new Date(item.instructorAttendance.checkedInAt), item.timezone) })}
                      <span className="block text-dd-muted">
                        {item.instructorAttendance.method === 'QR_SCAN' ? t('Scan QR') : t('Verifikasi manual')}
                      </span>
                    </span>
                  );
                if (item.status === 'CANCELLED' || item.status === 'AUTO_CANCELLED')
                  return <span className="text-dd-muted">{t('Kelas batal')}</span>;
                return <Badge tone="warning">{t('Belum tercatat')}</Badge>;
              },
            },
            {
              id: 'honor',
              header: t('Honor'),
              cell: (item) =>
                item.status !== 'COMPLETED' ? (
                  <span className="text-dd-muted">{t('Menunggu kelas selesai')}</span>
                ) : !item.instructorAttendance ? (
                  <span className="text-dd-muted">{t('Belum terverifikasi')}</span>
                ) : (
                  <Badge tone="success">{t('Masuk payroll')}</Badge>
                ),
            },
            {
              id: 'aksi',
              header: t('Tindakan'),
              cell: (item) => (
                <div className="flex flex-wrap gap-2">
                  {canAttend && item.instructorId && !item.instructorAttendance && item.status !== 'CANCELLED' && item.status !== 'AUTO_CANCELLED' && (
                    <Button size="sm" variant="secondary" disabled={busyId === item.id} onClick={() => void catatPresensi(item)}>
                      {t('Catat presensi')}
                    </Button>
                  )}
                  {canManage && BISA_DISELESAIKAN.includes(item.status) && (
                    <Button size="sm" disabled={busyId === item.id} onClick={() => void selesaikan(item)}>
                      {t('Selesaikan')}
                    </Button>
                  )}
                  {isSuperOwner && item.status !== 'CANCELLED' && item.status !== 'AUTO_CANCELLED' && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === item.id}
                      onClick={() => openCancelModal(item)}
                    >
                      {t('Batalkan')}
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Panel>

      <Modal
        open={Boolean(cancelTarget)}
        title={
          cancelTarget?.status === 'COMPLETED'
            ? t('Batalkan kelas yang sudah selesai?')
            : t('Batalkan kelas yang sudah lewat?')
        }
        description={
          cancelTarget
            ? t('{kelas} · {cabang} ({tanggal}). {dampak}', {
                kelas: cancelTarget.classTypeName,
                cabang: cancelTarget.branchName,
                tanggal: formatBranchDay(localDateKey(new Date(cancelTarget.startAt), cancelTarget.timezone), cancelTarget.timezone, now),
                dampak:
                  cancelTarget.status === 'COMPLETED'
                    ? t('Sesi paket peserta yang sudah terpotong (non-V1, belum pernah dikembalikan) akan dipulihkan otomatis dan kelas keluar dari hitungan honor instruktur.')
                    : t('Reservasi peserta yang masih ditahan akan dilepaskan dan tindakan dicatat dalam audit.'),
              })
            : undefined
        }
        onClose={closeCancelModal}
      >
        <div className="space-y-4">
          {cancelError && <Feedback kind="error">{cancelError}</Feedback>}
          <SelectInput
            label={t('Alasan pembatalan')}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value as CancellationReason | '')}
          >
            <option value="">{t('Pilih alasan')}</option>
            {Object.entries(cancellationLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </SelectInput>
          <Textarea
            label={
              cancelTarget?.status === 'COMPLETED' || cancelReason === 'OTHER_REVIEW_REQUIRED'
                ? t('Jelaskan alasan pembatalan')
                : t('Catatan tambahan (opsional)')
            }
            required={cancelTarget?.status === 'COMPLETED' || cancelReason === 'OTHER_REVIEW_REQUIRED'}
            maxLength={500}
            placeholder={t('Minimal 3 karakter')}
            value={cancelNote}
            onChange={(e) => setCancelNote(e.target.value)}
          />
          <CheckboxInput
            label={t('Kirim notifikasi WhatsApp ke peserta & instruktur')}
            description={t('Default tidak dikirim untuk kelas yang sudah lewat agar peserta tidak menerima pesan mendadak.')}
            checked={notifyParticipants}
            onChange={(e) => setNotifyParticipants(e.target.checked)}
          />
          {(cancelTarget?.status === 'COMPLETED' || payrollBlocked) && (
            <CheckboxInput
              label={t('Tetap batalkan jika honor instruktur bulan ini sudah dibayar')}
              description={t('Secara bawaan pembatalan ditolak jika honor bulan kelas sudah ditransfer. Aktifkan hanya setelah berkoordinasi dengan tim keuangan; override ini dicatat dalam audit.')}
              checked={overridePaidPayroll}
              onChange={(e) => setOverridePaidPayroll(e.target.checked)}
            />
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={Boolean(busyId)} onClick={closeCancelModal}>
              {t('Tutup')}
            </Button>
            <Button
              variant="danger"
              disabled={
                !cancelTarget ||
                Boolean(busyId) ||
                !cancelReason ||
                ((cancelTarget.status === 'COMPLETED' || cancelReason === 'OTHER_REVIEW_REQUIRED') &&
                  cancelNote.trim().length < 3) ||
                (payrollBlocked && !overridePaidPayroll)
              }
              onClick={() => void submitCancel()}
            >
              {busyId ? t('Membatalkan…') : t('Ya, batalkan kelas')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
