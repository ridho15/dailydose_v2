'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, MessageSquare, Plus, ReceiptText, ScanLine, ShoppingCart, UserPlus } from 'lucide-react';
import { WalkInDrawer } from './walk-in-drawer';
import { WhatsAppReminderDialog } from './whatsapp-reminder-dialog';
import type { WhatsAppReminderContext, WhatsAppPreset } from './whatsapp-reminder-presets';
import {
  browserClassSlotClient,
  type ClassSlot,
  type ClassSlotClient,
  type ClassWorkspace,
} from '../api-clients/class-slot-client';
import {
  browserBookingClient,
  type BookingClient,
  type CustomerBookingRecord,
} from '../api-clients/booking-client';
import {
  browserCheckInDeskClient,
  type CheckInDeskClient,
} from '../api-clients/check-in-desk-client';
import { browserKeuanganClient, type KeuanganClient } from '../api-clients/keuangan-client';
import type { WorkQueueClient } from '../api-clients/work-queue-client';
import { AssistedSaleDrawer } from '../purchases/assisted-sale-drawer';
import { BatalkanPeserta } from '../classes/batalkan-peserta';
import { TambahPeserta } from '../classes/timetable-roster-panel';
import { ActionInbox } from './action-inbox';
import { PembelianBaruCard } from './pembelian-baru';
import { PengingatWhatsAppAdmin } from '../account/profile/whatsapp-otomatis';
import type { PembelianBaruClient } from '../api-clients/pembelian-baru-client';
import type { WaTertautClient } from '../api-clients/wa-tertaut-client';
import { DURASI_HASIL_MS, PemindaiMeja } from './check-in/pemindai-meja';
import { FormPengeluaran } from './kas/kas-view';
import { useSessionContext } from '../session-context';
import { localeIntl, tr, useBahasa } from '../lib/bahasa';
import { EmptyWeeksNotice } from './empty-weeks-notice';
import { TargetCabang, ambilTargetCabang, type PaceCabang } from '../components/target-cabang';
import { Button, ButtonLink } from '../components/actions';
import { Modal, useAppFeedback } from '../components/app-feedback';
import { Textarea } from '../components/forms';
import { Feedback, Skeleton, StatusBadge } from '../ui';
import { formatBranchTime, localDateKey, zonedLocalDateTime } from '../lib/class-time';
import {
  ATTENDANCE_REASON_PRESETS,
  attendanceWindow,
  formatAttendanceTime,
  liveSlots,
  nextClassLabel,
  pickLastEnded,
  pickExpiringToday,
  pickRunningAndNext,
  slotPhase,
} from './front-desk-today';

export interface FrontDeskTodayViewProps {
  client?: ClassSlotClient;
  bookingClient?: BookingClient;
  checkInClient?: CheckInDeskClient;
  keuanganClient?: KeuanganClient;
  /** Pembelian baru (kirim Syarat & Ketentuan lewat WhatsApp); tes mengganti kliennya. */
  pembelianBaruClient?: PembelianBaruClient;
  /** Status WhatsApp otomatis Admin; tes mengganti kliennya. */
  waTertautClient?: WaTertautClient;
  queueClient?: WorkQueueClient;
  /** Hanya untuk tes: jam acuan. */
  initialNow?: Date;
  /** Target cabang dari pusat; tes mengganti pemuatnya. */
  muatTarget?: (branchId: string) => Promise<PaceCabang>;
}

/**
 * Halaman "Hari Ini" petugas meja depan:
 * - Jam digital real-time di header
 * - Dua kartu utama di atas (Berjalan sekarang & Berikutnya / Mulai X menit lagi)
 * - Daftar hadir in-place dengan jam kehadiran dan modal alasan cepat
 * - Sisa kelas hari ini dengan deteksi kelebihan kapasitas (overcapacity)
 * - Tiga aksi besar (min-h-14)
 * - Masalah yang perlu dibereskan di cabang ini (hangat/krem, tanpa kartu statistik pasif)
 */
export function FrontDeskTodayView({
  client = browserClassSlotClient,
  bookingClient = browserBookingClient,
  checkInClient = browserCheckInDeskClient,
  keuanganClient = browserKeuanganClient,
  pembelianBaruClient,
  waTertautClient,
  queueClient,
  initialNow,
  muatTarget = ambilTargetCabang,
}: FrontDeskTodayViewProps) {
  const feedback = useAppFeedback();
  const { t, bahasa } = useBahasa();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  const branch =
    sessionContext?.activeBranch ?? (session?.branches?.length === 1 ? session.branches[0] : null);
  const timezone = branch?.timezone ?? 'Asia/Jakarta';
  const canMark = Boolean(sessionContext?.hasCapability('attendance:manage'));

  const [now, setNow] = useState(() => initialNow ?? new Date());
  const [workspace, setWorkspace] = useState<ClassWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [attendees, setAttendees] = useState<CustomerBookingRecord[]>([]);
  const [attendeesLoading, setAttendeesLoading] = useState(false);
  const [attendeesError, setAttendeesError] = useState<string | null>(null);
  const [markTarget, setMarkTarget] = useState<CustomerBookingRecord | null>(null);
  const [reason, setReason] = useState('');
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState('');
  const [whatsAppModal, setWhatsAppModal] = useState<{
    context: WhatsAppReminderContext;
    defaultPresetId?: WhatsAppPreset['id'];
  } | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [verifyingInstructor, setVerifyingInstructor] = useState(false);

  useEffect(() => {
    if (initialNow) return;
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [initialNow]);

  const todayKey = localDateKey(now, timezone);

  const loadClasses = useCallback(async () => {
    if (!branch?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setWorkspace(
        await client.discover({
          branchId: branch.id,
          branches: [{ id: branch.id, timezone }],
          timezone,
          from: zonedLocalDateTime(todayKey, '00:00', timezone),
          until: zonedLocalDateTime(todayKey, '23:59', timezone),
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tr('Jadwal hari ini belum dapat dimuat.'));
      setWorkspace(null);
    } finally {
      setLoading(false);
    }
  }, [branch?.id, client, timezone, todayKey]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const slots = useMemo(() => liveSlots(workspace?.slots ?? []), [workspace?.slots]);
  const { running, next } = useMemo(() => pickRunningAndNext(slots, now), [slots, now]);
  const selected =
    slots.find((slot) => slot.id === selectedSlotId) ??
    running ??
    next ??
    pickLastEnded(slots, now);

  const overcapacitySlots = useMemo(
    () => slots.filter((slot) => slot.bookedCount > slot.capacity),
    [slots],
  );

  const loadAttendees = useCallback(async () => {
    if (!selected) {
      setAttendees([]);
      return;
    }
    setAttendeesLoading(true);
    setAttendeesError(null);
    try {
      setAttendees((await bookingClient.list({ classSlotId: selected.id, limit: 50 })).items);
    } catch (cause) {
      setAttendees([]);
      setAttendeesError(
        cause instanceof Error ? cause.message : tr('Daftar peserta belum dapat dimuat.'),
      );
    } finally {
      setAttendeesLoading(false);
    }
  }, [bookingClient, selected]);

  useEffect(() => {
    void loadAttendees();
  }, [loadAttendees]);

  // Member yang datang hari ini dengan paket hampir habis: kesempatan menawarkan perpanjangan
  // saat orangnya ada di depan meja, bukan lewat WhatsApp setelah paketnya habis.
  const [expiring, setExpiring] = useState<CustomerBookingRecord[] | null>(null);
  useEffect(() => {
    if (!branch?.id) return;
    let cancelled = false;
    setExpiring(null);
    Promise.resolve()
      .then(() =>
        bookingClient.list({
          branchId: branch.id,
          from: zonedLocalDateTime(todayKey, '00:00', timezone).toISOString(),
          until: zonedLocalDateTime(todayKey, '23:59', timezone).toISOString(),
          limit: 100,
        }),
      )
      .then((page) => {
        if (!cancelled) setExpiring(pickExpiringToday(page.items));
      })
      .catch(() => {
        if (!cancelled) setExpiring([]);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingClient, branch?.id, timezone, todayKey]);

  const className = (slot: ClassSlot) =>
    workspace?.classTypes.find((type) => type.id === slot.classTypeId)?.name ?? t('Kelas Pilates');
  const studioName = (slot: ClassSlot) =>
    workspace?.studios.find((studio) => studio.id === slot.studioId)?.name ??
    branch?.name ??
    t('Studio');
  const instructorName = (slot: ClassSlot) =>
    (slot as { instructor?: { displayName?: string | null } | null }).instructor?.displayName ??
    workspace?.instructors.find((instructor) => instructor.id === slot.instructorUserId)
      ?.displayName ??
    t('Belum ada instruktur');
  const time = (slot: ClassSlot) =>
    `${formatBranchTime(slot.startAt, timezone)} – ${formatBranchTime(slot.endAt, timezone)}`;

  const confirmVerifyInstructor = async (slot: ClassSlot) => {
    if (!client.verifyInstructorAttendance) return;
    const accepted = await feedback.confirm({
      tone: 'warning',
      title: t('Verifikasi presensi instruktur?'),
      message: t(
        'Instruktur dicatat hadir pada kelas ini dan honornya dihitung sebagai terverifikasi. Tindakan ini tercatat atas nama Anda.',
      ),
      confirmLabel: t('Verifikasi'),
    });
    if (!accepted) return;
    setVerifyingInstructor(true);
    try {
      const result = await client.verifyInstructorAttendance(slot.id);
      setWorkspace((current) => {
        if (!current) return current;
        return {
          ...current,
          slots: current.slots.map((s) =>
            s.id === slot.id
              ? {
                  ...s,
                  instructorAttendance: {
                    checkedInAt: result.checkedInAt,
                    method: result.method,
                  },
                }
              : s,
          ),
        };
      });
      feedback.showToast({
        tone: 'success',
        title: t('Presensi dicatat'),
        message: t('Presensi instruktur berhasil diverifikasi.'),
        // Sama dengan hasil pindai di meja, supaya konfirmasi tidak hilang sebelum terbaca.
        durationMs: DURASI_HASIL_MS,
      });
    } catch (err) {
      feedback.showToast({
        tone: 'danger',
        title: t('Gagal mencatat presensi'),
        message: err instanceof Error ? err.message : t('Terjadi kendala saat memverifikasi.'),
      });
    } finally {
      setVerifyingInstructor(false);
    }
  };

  const window = selected ? attendanceWindow(selected, now) : { open: false };

  const confirmMark = async () => {
    if (!markTarget || !bookingClient.backfillAttendance) return;
    setMarking(true);
    setMarkError('');
    try {
      await bookingClient.backfillAttendance(
        markTarget.id,
        reason.trim(),
        markTarget.version,
        crypto.randomUUID(),
      );
      feedback.showToast({
        tone: 'success',
        title: t('Kehadiran dicatat'),
        message: t('{nama} ditandai hadir.', { nama: markTarget.customer?.displayName ?? t('Pelanggan') }),
      });
      setMarkTarget(null);
      setReason('');
      await loadAttendees();
    } catch {
      setMarkError(
        t('Kehadiran belum bisa dicatat. Periksa batas waktu 2 jam setelah kelas selesai, lalu coba lagi.'),
      );
    } finally {
      setMarking(false);
    }
  };

  if (!branch)
    return (
      <div className="space-y-4 font-sans text-dd-ink">
        <Feedback kind="info">
          {t('Pilih cabang aktif di bagian atas supaya jadwal dan daftar hadir cabang itu tampil.')}
        </Feedback>
        {session?.branches && session.branches.length > 0 && (
          <div className="rounded-dd-lg border border-dd-line bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-dd-ink">
              {t('Atau pilih cabang bertugas Anda hari ini:')}
            </h2>
            <div className="flex flex-wrap gap-2.5">
              {session.branches.map((b) => (
                <Button
                  key={b.id}
                  type="button"
                  variant="secondary"
                  className="font-semibold text-dd-forest hover:border-dd-forest"
                  onClick={() => sessionContext?.setActiveBranchId(b.id)}
                >
                  {b.name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    );

  const labelBerikutnya = (slot: ClassSlot) => {
    const label = nextClassLabel(slot, now);
    const menit = /^Mulai (\d+) menit lagi$/.exec(label)?.[1];
    return menit ? t('Mulai {n} menit lagi', { n: menit }) : t(label);
  };
  const selectedLabel = selected
    ? selected.id === running?.id
      ? t('Berjalan sekarang')
      : slotPhase(selected, now) === 'Selesai'
        ? t('Sudah selesai')
        : labelBerikutnya(selected)
    : '';
  const upcoming = slots.filter(
    (slot) => slot.id !== selected?.id && slotPhase(slot, now) !== 'Selesai',
  );
  const finished = slots.filter(
    (slot) => slot.id !== selected?.id && slotPhase(slot, now) === 'Selesai',
  );
  const canReadRenewal = Boolean(sessionContext?.hasCapability('package:read'));
  const canManageAttendance = Boolean(sessionContext?.hasCapability('attendance:manage'));
  const canSell = Boolean(sessionContext?.hasCapability('purchase:record'));
  const canExpense = Boolean(
    sessionContext?.hasCapability('expense:create') || sessionContext?.hasCapability('finance:manage'),
  );
  const canAddMember = Boolean(sessionContext?.hasCapability('booking:create:assisted'));
  const canCancelBooking = Boolean(sessionContext?.hasCapability('booking:cancel:assisted'));
  /** Kursi yang sudah dipakai tiap member di kelas terpilih, untuk aturan kursi teman. */
  const kursiMember = new Map<string, number>();
  for (const item of attendees)
    if (item.status !== 'CANCELLED')
      kursiMember.set(item.customerUserId, (kursiMember.get(item.customerUserId) ?? 0) + 1);

  const slotRow = (slot: ClassSlot) => {
    const ended = slotPhase(slot, now) === 'Selesai';
    const belowQuota = slot.minimumQuota > 0 && slot.bookedCount < slot.minimumQuota;
    const isOvercapacity = slot.bookedCount > slot.capacity;
    return (
      <li key={slot.id}>
        <button
          type="button"
          aria-pressed={selected?.id === slot.id}
          aria-label={t('Lihat peserta {kelas} {jam}', { kelas: className(slot), jam: time(slot) })}
          onClick={() => setSelectedSlotId(slot.id)}
          className="w-full rounded-dd-lg border border-dd-line bg-white px-5 py-4 text-left transition hover:border-dd-forest"
        >
          <span className="block text-lg font-semibold tabular-nums text-dd-ink">{time(slot)}</span>
          <span className="block font-semibold text-dd-ink">{className(slot)}</span>
          <span className="block text-sm text-dd-muted">
            {studioName(slot)} · {t('{terisi} dari {kapasitas} peserta', { terisi: slot.bookedCount, kapasitas: slot.capacity })}
            {ended ? t(' · Selesai') : ''}
          </span>
          <div className="mt-1 flex items-center justify-between gap-1 text-xs text-dd-muted">
            <span className="truncate">{instructorName(slot)}</span>
            {slot.instructorAttendance?.checkedInAt ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-dd-success-soft px-1.5 py-0.5 text-[11px] font-semibold text-dd-forest">
                <Check className="size-3 stroke-[3]" aria-hidden="true" />
                {t('Hadir')}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-dd-surface-sunken px-1.5 py-0.5 text-[11px] font-medium text-dd-muted">
                <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                {t('Belum check-in')}
              </span>
            )}
          </div>
          {belowQuota && !ended && (
            <span className="mt-1 block text-sm font-semibold text-dd-warning">
              {t('Di bawah kuota minimum ({terisi} dari {minimum}). Diputuskan di meja check-in saat kelas mulai bila peserta tidak bertambah.', { terisi: slot.bookedCount, minimum: slot.minimumQuota })}
            </span>
          )}
          {isOvercapacity && (
            <span className="mt-1 flex items-center gap-1 text-sm font-semibold text-dd-danger">
              <AlertTriangle className="size-4" aria-hidden="true" />
              {t('Kelebihan kapasitas ({terisi}/{kapasitas})', { terisi: slot.bookedCount, kapasitas: slot.capacity })}
            </span>
          )}
        </button>
      </li>
    );
  };

  const formattedDate = new Intl.DateTimeFormat(localeIntl(bahasa), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: timezone,
  }).format(now);

  return (
    <div className="space-y-6 font-sans text-dd-ink">
      <header className="space-y-3">
        <p className="m-0 text-sm font-semibold text-dd-forest">{formattedDate}</p>
        <h1 className="m-0 text-[28px] font-semibold tracking-[-0.02em] sm:text-[32px]">
          {t('Hari ini di meja depan')}
        </h1>
        <p className="m-0 text-[17px] text-dd-muted">
          {t('Kelas yang berjalan, presensi peserta, dan antrean yang perlu Anda putuskan.')}
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <Button
            type="button"
            variant="primary"
            leadingIcon={<UserPlus className="size-4" aria-hidden="true" />}
            onClick={() => setWalkInOpen(true)}
          >
            {t('Walk-in')}
          </Button>
          {canSell && (
            <Button
              type="button"
              variant="secondary"
              leadingIcon={<ShoppingCart className="size-4" aria-hidden="true" />}
              onClick={() => setSaleOpen(true)}
            >
              {t('Jual paket')}
            </Button>
          )}
          {canExpense && (
            <Button
              type="button"
              variant="secondary"
              leadingIcon={<ReceiptText className="size-4" aria-hidden="true" />}
              onClick={() => setExpenseOpen(true)}
            >
              {t('Catat pengeluaran')}
            </Button>
          )}
        </div>
      </header>

      {canManageAttendance && (
        <div className="space-y-2">
          <PemindaiMeja
            pindai={(pass) => checkInClient.pindai(branch.id, pass)}
            onTercatat={() => {
              void loadAttendees();
              void loadClasses();
            }}
          />
          <ButtonLink href="/workspace/check-in" variant="ghost" size="sm" leadingIcon={<ScanLine className="size-4" aria-hidden="true" />}>
            {t('Layar check-in dengan foto member')}
          </ButtonLink>
        </div>
      )}

      <ActionInbox branchId={branch.id} queueClient={queueClient} now={now.getTime()} />

      {session?.roles?.includes('ADMIN') && <PengingatWhatsAppAdmin client={waTertautClient} />}

      <PembelianBaruCard branchId={branch.id} now={now.getTime()} client={pembelianBaruClient} />

      <TargetCabang branchId={branch?.id} muat={muatTarget} />

      <EmptyWeeksNotice
        branchId={branch.id}
        timezone={timezone}
        client={client}
        initialNow={initialNow}
        canFill={Boolean(sessionContext?.hasCapability('class-slot:manage'))}
      />

      {error && (
        <Feedback kind="error" onDismiss={() => setError('')}>
          {error}{' '}
          <button
            type="button"
            onClick={() => void loadClasses()}
            className="ml-1 font-semibold underline"
          >
            {t('Coba lagi')}
          </button>
        </Feedback>
      )}

      {loading ? (
        <Skeleton label={t('Memuat jadwal hari ini')} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            {slots.length === 0 && !error ? (
              <section className="space-y-3 rounded-dd-lg border border-dd-line bg-white p-6">
                <p className="m-0 text-base font-medium">
                  {t('Tidak ada kelas hari ini di {cabang}.', { cabang: branch.name })}
                </p>
                <ButtonLink href="/workspace/classes" variant="secondary">
                  {t('Buka jadwal kelas')}
                </ButtonLink>
              </section>
            ) : (
              selected && (
                <section
                  aria-label={selectedLabel}
                  className={`rounded-dd-lg border bg-white p-5 sm:p-6 ${
                    selected.id === running?.id ? 'border-dd-forest' : 'border-dd-line'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="m-0 text-lg font-semibold text-dd-ink">{selectedLabel}</p>
                    <span className="rounded-full border border-dd-forest/40 bg-dd-success-soft px-2.5 py-0.5 text-sm font-semibold tabular-nums text-dd-forest">
                      {time(selected)}
                    </span>
                  </div>
                  <h2 className="m-0 mt-3 text-2xl font-semibold text-dd-ink">
                    {className(selected)}
                  </h2>
                  <p className="m-0 mt-1 text-[15px] text-dd-muted">
                    {t('{studio} · bersama {instruktur} · Terisi {terisi} dari {kapasitas}', { studio: studioName(selected), instruktur: instructorName(selected), terisi: selected.bookedCount, kapasitas: selected.capacity })}
                    {selected.bookedCount >= selected.capacity ? t(' (penuh)') : ''}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-dd-muted">{t('Status instruktur:')}</span>
                    {selected.instructorAttendance?.checkedInAt ? (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full bg-dd-success-soft px-2.5 py-0.5 text-xs font-semibold text-dd-forest"
                        title={t('Metode: {metode}', { metode: selected.instructorAttendance.method === 'QR_SCAN' ? t('Scan QR') : t('Verifikasi Manual') })}
                      >
                        <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                        <span>
                          {t('Hadir pk {jam} ({metode})', {
                            jam: formatBranchTime(new Date(selected.instructorAttendance.checkedInAt), timezone),
                            metode: selected.instructorAttendance.method === 'QR_SCAN' ? t('scan QR') : t('manual'),
                          })}
                        </span>
                      </span>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-dd-surface-sunken px-2 py-0.5 text-xs font-medium text-dd-muted">
                          <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                          {t('Belum check-in')}
                        </span>
                        {canManageAttendance && Boolean(client.verifyInstructorAttendance) && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[30px] px-2.5 py-0.5 text-xs font-medium"
                            disabled={verifyingInstructor}
                            onClick={() => void confirmVerifyInstructor(selected)}
                          >
                            {verifyingInstructor ? t('Memverifikasi...') : t('Tandai hadir')}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                    <h3 id="attendance-heading" className="m-0 text-[15px] font-semibold">
                      {t('Presensi peserta')}
                    </h3>
                    {canAddMember &&
                      selected.status === 'PUBLISHED' &&
                      slotPhase(selected, now) !== 'Selesai' && (
                        <Button
                          size="sm"
                          variant={addOpen ? 'secondary' : 'primary'}
                          aria-expanded={addOpen}
                          leadingIcon={<Plus className="size-4" aria-hidden="true" />}
                          onClick={() => setAddOpen((v) => !v)}
                        >
                          {addOpen ? t('Tutup pencarian') : t('Tambah member')}
                        </Button>
                      )}
                  </div>
                  {addOpen && canAddMember && (
                    <div className="mt-3 rounded-dd-lg border border-dd-line bg-dd-surface p-4">
                      <TambahPeserta
                        slot={selected}
                        client={bookingClient}
                        kursiMember={kursiMember}
                        inputId="fd-tambah"
                        label={t('Tambah member ke {kelas}', { kelas: className(selected) })}
                        autoFocus
                        disabled={selected.bookedCount >= selected.capacity}
                        onAdded={async () => {
                          feedback.showToast({ tone: 'success', title: t('Member masuk kelas'), durationMs: 8000 });
                          await loadAttendees();
                          await loadClasses();
                        }}
                      />
                    </div>
                  )}
                  {!window.open && 'reason' in window && window.reason && (
                    <p className="m-0 mt-1 text-sm text-dd-muted" role="note">
                      {t(window.reason)}
                    </p>
                  )}
                  {attendeesError && <Feedback kind="error" onDismiss={() => setAttendeesError('')}>{attendeesError}</Feedback>}
                  {attendeesLoading ? (
                    <Skeleton label={t('Memuat daftar peserta')} />
                  ) : attendees.length === 0 ? (
                    <p className="m-0 mt-2 text-sm text-dd-muted">
                      {t('Belum ada peserta terdaftar di kelas ini.')}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table
                        aria-labelledby="attendance-heading"
                        className="mt-2 w-full min-w-[420px] text-left text-[15px]"
                      >
                        <thead className="text-sm text-dd-muted">
                          <tr className="border-b border-dd-line">
                            <th className="py-2 pr-3 font-medium">{t('Peserta')}</th>
                            <th className="py-2 pr-3 font-medium">{t('Status')}</th>
                            <th className="py-2 text-right font-medium">{t('Tindakan')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-dd-line">
                          {attendees.map((booking) => {
                            const present =
                              Boolean(booking.attendance) || booking.status === 'ATTENDED';
                            const cancelled = booking.status === 'CANCELLED';
                            return (
                              <tr key={booking.id}>
                                <td className="py-3 pr-3">
                                  <span className="block font-medium text-dd-ink">
                                    {booking.customer?.displayName ?? t('Pelanggan')}
                                  </span>
                                  <span className="block text-sm text-dd-muted">
                                    {booking.package?.name ?? t('Paket')}
                                    {booking.sessionBalance
                                      ? t(' · sisa {n} sesi', { n: booking.sessionBalance.available })
                                      : ''}
                                  </span>
                                </td>
                                <td className="py-3 pr-3 text-sm font-semibold">
                                  {present ? (
                                    <span className="text-dd-forest">
                                      {t('Hadir')}
                                      {booking.attendance?.checkedInAt
                                        ? `, ${formatAttendanceTime(booking.attendance.checkedInAt, timezone)}`
                                        : ''}
                                    </span>
                                  ) : cancelled ? (
                                    <span className="text-dd-muted">{t('Dibatalkan')}</span>
                                  ) : (
                                    <span className="text-dd-muted">{t('Belum hadir')}</span>
                                  )}
                                </td>
                                <td className="py-3 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    {!cancelled && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        title={t('Kirim pesan pengingat WhatsApp')}
                                        aria-label={t('Kirim WhatsApp ke {nama}', { nama: booking.customer?.displayName ?? t('peserta') })}
                                        onClick={() => {
                                          const cleanPhone =
                                            booking.customer?.phoneMasked?.replace(/\*/g, '') || '';
                                          setWhatsAppModal({
                                            context: {
                                              customerName: booking.customer?.displayName ?? 'Member',
                                              phone: cleanPhone,
                                              className: selected ? className(selected) : undefined,
                                              branchName: branch?.name,
                                              classTime: selected ? time(selected) : undefined,
                                              instructorName: selected ? instructorName(selected) : undefined,
                                              remainingSessions: booking.sessionBalance?.available,
                                              checkInUrl:
                                                typeof globalThis !== 'undefined' && 'location' in globalThis
                                                  ? `${(globalThis as any).location.origin}/check-in`
                                                  : 'https://dailydosepilates.com/check-in',
                                            },
                                            defaultPresetId: 'class_reminder',
                                          });
                                        }}
                                        className="inline-flex items-center gap-1 text-xs font-medium text-dd-forest hover:bg-dd-forest/10"
                                      >
                                        <MessageSquare className="size-3.5 text-dd-forest" aria-hidden="true" />
                                        <span>{t('Kirim WA')}</span>
                                      </Button>
                                    )}
                                    {canCancelBooking && !cancelled && (
                                      <BatalkanPeserta
                                        booking={booking}
                                        kelasMulai={selected.startAt}
                                        client={bookingClient}
                                        onBerubah={() => {
                                          void loadAttendees();
                                          void loadClasses();
                                        }}
                                      />
                                    )}
                                    {present ? (
                                      <span className="text-sm text-dd-muted">{t('Sudah tercatat')}</span>
                                    ) : canMark && window.open && booking.status === 'BOOKED' ? (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => {
                                          setMarkError('');
                                          setReason('');
                                          setMarkTarget(booking);
                                        }}
                                      >
                                        {t('Tandai hadir')}
                                      </Button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )
            )}

            {upcoming.length > 0 && (
              <section aria-labelledby="upcoming-heading" className="space-y-3">
                <h2 id="upcoming-heading" className="m-0 text-xl font-semibold">
                  {t('Berikutnya hari ini')}
                </h2>
                <ul className="m-0 grid list-none gap-3 p-0">{upcoming.map(slotRow)}</ul>
              </section>
            )}

            {finished.length > 0 && (
              <details className="rounded-dd-lg border border-dd-line bg-white px-5 py-3">
                <summary className="cursor-pointer font-semibold text-dd-ink">
                  {t('Sudah selesai hari ini ({n} kelas)', { n: finished.length })}
                </summary>
                <p className="m-0 mt-2 text-sm text-dd-muted">
                  {t('Kehadiran masih bisa dicatat sampai 2 jam setelah kelas selesai.')}
                </p>
                <ul className="m-0 mt-3 grid list-none gap-2 p-0">{finished.map(slotRow)}</ul>
              </details>
            )}
          </div>

          <aside aria-labelledby="expiring-heading" className="space-y-4">
            <h2 id="expiring-heading" className="m-0 text-xl font-semibold">
              {t('Paketnya akan habis')}
            </h2>
            {expiring === null ? (
              <Skeleton label={t('Memuat paket member hari ini')} />
            ) : expiring.length > 0 ? (
              <section className="rounded-dd-lg border-2 border-dd-forest bg-white p-5">
                <p className="m-0 text-sm font-semibold text-dd-forest">
                  {t('Datang hari ini, jangan sampai terlewat')}
                </p>
                <ul className="m-0 mt-3 list-none divide-y divide-dd-line p-0">
                  {expiring.map((item) => (
                    <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="block font-semibold text-dd-ink">
                            {item.customer?.displayName ?? t('Member')}
                          </span>
                          <span className="block text-sm text-dd-muted">
                            {t('Kelas')}{' '}
                            {item.classSlot ? formatBranchTime(item.classSlot.startAt, timezone) : ''}
                            {item.package ? ` · ${item.package.name}` : ''}
                          </span>
                          <span className="block text-sm font-semibold text-dd-warning">
                            {item.sessionBalance && item.sessionBalance.available > 0
                              ? t('Sisa {n} sesi', { n: item.sessionBalance.available })
                              : t('Ini sesi terakhirnya')}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          title={t('Kirim pengingat perpanjangan via WhatsApp')}
                          aria-label={t('Ingatkan perpanjangan ke {nama}', { nama: item.customer?.displayName ?? t('member') })}
                          onClick={() => {
                            const cleanPhone = item.customer?.phoneMasked?.replace(/\*/g, '') || '';
                            setWhatsAppModal({
                              context: {
                                customerName: item.customer?.displayName ?? 'Member',
                                phone: cleanPhone,
                                className:
                                  item.classSlot?.classType?.name ??
                                  (item.classSlot && workspace?.classTypes
                                    ? workspace.classTypes.find((ct) => ct.id === (item.classSlot as any)?.classTypeId)?.name
                                    : 'Pilates'),
                                branchName: branch?.name,
                                remainingSessions: item.sessionBalance?.available ?? 0,
                              },
                              defaultPresetId: 'package_renewal',
                            });
                          }}
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-dd-forest hover:bg-dd-forest/10"
                        >
                          <MessageSquare className="size-3.5 text-dd-forest" aria-hidden="true" />
                          <span>{t('Ingatkan WA')}</span>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <p className="m-0 text-sm text-dd-muted">
                {t('Tidak ada member yang datang hari ini dengan paket hampir habis.')}
              </p>
            )}
            {canReadRenewal && (
              <section className="rounded-dd-lg border border-dd-line bg-white p-5">
                <p className="m-0 text-[15px] text-dd-ink">
                  {t('Member yang paketnya sudah habis dan belum memperpanjang ada di daftar renewal, lengkap dengan tombol WhatsApp.')}
                </p>
                <ButtonLink
                  href="/workspace/renewal"
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                >
                  {t('Lihat daftarnya')}
                </ButtonLink>
              </section>
            )}
          </aside>
        </div>
      )}

      {/* Modal Catat Kehadiran Manual */}
      <Modal
        open={markTarget !== null}
        title={t('Tandai hadir')}
        description={
          markTarget
            ? t('{nama} · alasan dicatat di audit', { nama: markTarget.customer?.displayName ?? t('Pelanggan') })
            : undefined
        }
        busy={marking}
        onClose={() => setMarkTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={marking} onClick={() => setMarkTarget(null)}>
              {t('Batal')}
            </Button>
            <Button
              loading={marking}
              disabled={reason.trim().length < 3}
              onClick={() => void confirmMark()}
            >
              {t('Catat kehadiran')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <p className="text-sm text-dd-muted">{t('Pilih alasan, atau tulis sendiri di bawah.')}</p>
          <div className="flex flex-wrap gap-2">
            {ATTENDANCE_REASON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={reason === preset}
                onClick={() => setReason(preset)}
                className={`rounded-dd-md border px-3 py-2 text-left text-sm ${
                  reason === preset
                    ? 'border-dd-forest bg-dd-forest/10 font-semibold'
                    : 'border-dd-border-interactive bg-white'
                }`}
              >
                {t(preset)}
              </button>
            ))}
          </div>
          <Textarea
            label={t('Alasan')}
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
          {markError && <Feedback kind="error" onDismiss={() => setMarkError('')}>{markError}</Feedback>}
        </div>
      </Modal>

      {/* Modal Preset Pesan Pengingat WhatsApp */}
      <WhatsAppReminderDialog
        open={whatsAppModal !== null}
        onClose={() => setWhatsAppModal(null)}
        context={whatsAppModal?.context ?? null}
        defaultPresetId={whatsAppModal?.defaultPresetId}
      />

      {canSell && (
        <AssistedSaleDrawer
          open={saleOpen}
          branch={branch}
          onClose={() => setSaleOpen(false)}
          onRecorded={() => {
            setSaleOpen(false);
            feedback.showToast({
              tone: 'success',
              title: t('Penjualan tercatat'),
              message: t('Paket aktif setelah Manager atau Super Owner menyetujuinya.'),
              durationMs: 8000,
            });
          }}
        />
      )}

      <Modal
        open={expenseOpen}
        title={t('Catat pengeluaran')}
        description={t('Untuk {cabang}', { cabang: branch.name })}
        onClose={() => setExpenseOpen(false)}
      >
        <FormPengeluaran
          client={keuanganClient}
          branchId={branch.id}
          branchName={branch.name}
          now={now.getTime()}
          onSaved={() => {
            setExpenseOpen(false);
            feedback.showToast({ tone: 'success', title: t('Pengeluaran tercatat'), durationMs: 8000 });
          }}
        />
      </Modal>

      {/* Drawer Alur Cepat Walk-In & Booking Kasir (Fase 3) */}
      {branch && (
        <WalkInDrawer
          open={walkInOpen}
          onClose={() => setWalkInOpen(false)}
          branch={branch}
          slots={slots}
          workspace={workspace}
          bookingClient={bookingClient}
          now={now}
          onSuccess={() => {
            void loadClasses();
            void loadAttendees();
          }}
        />
      )}
    </div>
  );
}
