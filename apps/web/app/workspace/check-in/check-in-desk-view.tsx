'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import {
  browserCheckInDeskClient,
  checkInDeskFailure,
  type BarisTidakHadir,
  type CheckInDeskClient,
  type KelasMeja,
  type MejaCheckIn,
  type TercatatMeja,
} from '@/api-clients/check-in-desk-client';
import {
  browserClassSlotClient,
  classSlotFailure,
  type ClassSlotClient,
} from '@/api-clients/class-slot-client';
import {
  bookingFailure,
  browserBookingClient,
  type BookingClient,
  type CustomerBookingRecord,
} from '@/api-clients/booking-client';
import { resolvePublicImageUrl } from '@/lib/public-image-url';
import { Button } from '../../components/actions';
import { Drawer, useAppFeedback } from '../../components/app-feedback';
import { SelectInput, Textarea } from '../../components/forms';
import { EmptyState, Feedback, Skeleton } from '../../ui';
import { PemindaiMeja } from './pemindai-meja';
import { useSessionContext } from '../../session-context';
import { tr, useBahasa } from '../../lib/bahasa';

/** Lama kartu "sudah check-in" tampil sebelum menutup sendiri, seperti mockup. */
export const DURASI_KARTU_MS = 8_000;
/** Seberapa sering layar menanyakan kehadiran baru ke server. */
const SELANG_PERBARUI_MS = 5_000;
const SELANG_TIDAK_HADIR_MS = 30_000;
const MIN_ALASAN = 10;

const SELESAI = new Set(['COMPLETED', 'CANCELLED', 'AUTO_CANCELLED']);

function jam(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/**
 * Kartu check-in yang muncul untuk orang yang baru tercatat.
 *
 * Isi pertama yang dimuat tidak memunculkan kartu: kehadiran yang sudah tercatat sebelum layar
 * dibuka bukan "baru", dan memunculkannya akan membuat staf mencocokkan wajah orang yang sudah
 * lama masuk. Hanya yang muncul sesudahnya yang dianggap baru.
 */
export function pilihKartuBaru(
  tercatat: readonly TercatatMeja[],
  sudahTerlihat: ReadonlySet<string>,
): TercatatMeja | null {
  return tercatat.find((item) => item.jenis === 'MEMBER' && !sudahTerlihat.has(item.id)) ?? null;
}

export function CheckInDeskView({
  client = browserCheckInDeskClient,
  classClient = browserClassSlotClient,
  bookingClient = browserBookingClient,
  branchIdOverride,
}: {
  client?: CheckInDeskClient;
  classClient?: Pick<ClassSlotClient, 'cancel' | 'completionControl' | 'complete' | 'verifyInstructorAttendance'>;
  bookingClient?: Pick<BookingClient, 'list' | 'backfillAttendance'>;
  branchIdOverride?: string;
}) {
  const session = useSessionContext();
  const feedback = useAppFeedback();
  const { t } = useBahasa();
  const branchId = branchIdOverride ?? session?.activeBranchId ?? '';
  // Petugas Check-in (`attendance:desk` saja) hanya memindai dan mencatat manual: keputusan kuota,
  // menutup kelas, dan laporan tidak hadir disembunyikan (server juga menolaknya).
  const bolehKelola = session ? session.hasCapability('attendance:manage') : true;

  const [meja, setMeja] = useState<MejaCheckIn | null>(null);
  const [tidakHadir, setTidakHadir] = useState<BarisTidakHadir[]>([]);
  const [failure, setFailure] = useState('');
  const [message, setMessage] = useState('');
  const [kartu, setKartu] = useState<TercatatMeja | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const terlihat = useRef<Set<string> | null>(null);
  const timerKartu = useRef<number | undefined>(undefined);
  const tidakHadirPada = useRef<{ tanggal: string; pada: number }>({ tanggal: '', pada: 0 });

  const tutupKartu = useCallback(() => {
    window.clearTimeout(timerKartu.current);
    setKartu(null);
  }, []);

  const muat = useCallback(async () => {
    if (!branchId) return;
    try {
      const data = await client.meja(branchId);
      setMeja(data);
      setFailure('');
      if (terlihat.current === null) {
        terlihat.current = new Set(data.tercatat.map((item) => item.id));
      } else {
        const baru = pilihKartuBaru(data.tercatat, terlihat.current);
        data.tercatat.forEach((item) => terlihat.current!.add(item.id));
        if (baru) {
          window.clearTimeout(timerKartu.current);
          setKartu(baru);
          timerKartu.current = window.setTimeout(() => setKartu(null), DURASI_KARTU_MS);
        }
      }
      // Daftar tidak hadir jarang berubah; memuatnya tiap 5 detik hanya membebani server.
      const kini = Date.now();
      if (
        bolehKelola &&
        (tidakHadirPada.current.tanggal !== data.tanggal ||
        kini - tidakHadirPada.current.pada >= SELANG_TIDAK_HADIR_MS)
      ) {
        tidakHadirPada.current = { tanggal: data.tanggal, pada: kini };
        client
          .tidakHadir(branchId, data.tanggal)
          .then(setTidakHadir)
          .catch(() => setTidakHadir([]));
      }
    } catch (error) {
      setFailure(
        checkInDeskFailure(
          error,
          tr('Data check-in tidak dapat dimuat. Periksa koneksi lalu muat ulang.'),
        ),
      );
    }
  }, [branchId, client, bolehKelola]);

  useEffect(() => {
    terlihat.current = null;
    tidakHadirPada.current = { tanggal: '', pada: 0 };
    setMeja(null);
    tutupKartu();
    void muat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void muat();
    }, SELANG_PERBARUI_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(timerKartu.current);
    };
  }, [muat, tutupKartu]);

  if (!branchId) {
    return (
      <section aria-labelledby="ci-title" className="space-y-4">
        <h1 id="ci-title" className="m-0 text-[28px] font-semibold text-dd-ink">
          {t('Check-in')}
        </h1>
        <EmptyState
          title={t('Pilih cabang dulu')}
          description={t('Layar check-in menampilkan satu studio. Pilih cabang di bilah atas.')}
        />
      </section>
    );
  }

  const tz = meja?.timezone ?? 'Asia/Jakarta';
  const now = Date.now();
  const kelasAktif = (meja?.kelas ?? []).filter(
    (k) => !SELESAI.has(k.status) && !k.perluDitutup && new Date(k.endAt).getTime() > now,
  );
  const perluDitutup = (meja?.kelas ?? []).filter((k) => k.perluDitutup);

  const tetapJalan = async (kelas: KelasMeja, alasan: string) => {
    setBusyId(kelas.id);
    setMessage('');
    try {
      await client.tetapJalan(kelas.id, alasan);
      setMessage(
        t('{kelas} {jam} tetap berjalan. Keputusan sudah dilaporkan ke Super Owner.', { kelas: kelas.namaKelas, jam: jam(kelas.startAt, tz) }),
      );
      await muat();
    } catch (error) {
      setFailure(checkInDeskFailure(error, t('Keputusan belum tercatat. Coba lagi.')));
    } finally {
      setBusyId(null);
    }
  };

  const batalkan = async (kelas: KelasMeja) => {
    const setuju = await feedback.confirm({
      tone: 'danger',
      title: t('Batalkan {kelas} {jam}?', { kelas: kelas.namaKelas, jam: jam(kelas.startAt, tz) }),
      message:
        kelas.terdaftar >= 2 && !session?.session?.capabilities?.includes('booking:late-cancel:decide')
          ? t('Kelas ini punya {n} peserta, jadi pembatalannya diajukan dulu ke Manager, Owner, atau Super Owner. Sampai disetujui, kelas tetap berjalan.', { n: kelas.terdaftar })
          : t('{n} peserta mendapatkan sesinya kembali utuh. Kelas tidak bisa diaktifkan lagi dari layar ini.', { n: kelas.terdaftar }),
      confirmLabel: t('Batalkan kelas'),
    });
    if (!setuju) return;
    setBusyId(kelas.id);
    setMessage('');
    try {
      const hasil = await classClient.cancel(
        kelas.id,
        'OTHER_REVIEW_REQUIRED',
        kelas.version,
        `Di bawah kuota minimum saat check-in: ${kelas.hadir} hadir dari minimum ${kelas.kuota.minimum}.`,
      );
      setMessage(
        hasil.pengajuanBatal
          ? t('Pembatalan {kelas} {jam} diajukan. Kelas tetap berjalan sampai disetujui Manager, Owner, atau Super Owner.', { kelas: kelas.namaKelas, jam: jam(kelas.startAt, tz) })
          : t('{kelas} {jam} dibatalkan dan sesi peserta dikembalikan.', { kelas: kelas.namaKelas, jam: jam(kelas.startAt, tz) }),
      );
      await muat();
    } catch (error) {
      setFailure(classSlotFailure(error) ?? t('Perubahan kelas belum tersimpan. Coba lagi.'));
    } finally {
      setBusyId(null);
    }
  };

  const tutupKelas = async (kelas: KelasMeja) => {
    setBusyId(kelas.id);
    setMessage('');
    try {
      const kontrol = await classClient.completionControl(kelas.id);
      const setuju = await feedback.confirm({
        tone: 'warning',
        title: t('Tutup kelas {jam}?', { jam: jam(kelas.startAt, tz) }),
        message: t('{hadir} peserta hadir dan sesinya terpotong. {absen} peserta tidak hadir, sesinya hangus dan masuk laporan di bawah.', { hadir: kontrol.attendanceCount, absen: kontrol.noShowCount }),
        confirmLabel: t('Tutup kelas'),
      });
      if (!setuju) return;
      await classClient.complete(
        kelas.id,
        kontrol.expectedVersion,
        kontrol.controlHash,
        'Ditutup dari layar check-in meja depan',
      );
      setMessage(t('Kelas {jam} ditutup.', { jam: jam(kelas.startAt, tz) }));
      await muat();
    } catch (error) {
      setFailure(classSlotFailure(error) ?? t('Perubahan kelas belum tersimpan. Coba lagi.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="ci-title" className="space-y-[22px]">
      <h1 id="ci-title" className="sr-only">
        {meja ? t('Check-in hari ini di {cabang}', { cabang: meja.namaCabang }) : t('Check-in hari ini')}
      </h1>

      {(meja?.kelasTertinggal ?? 0) > 0 && (
        <Feedback kind="warning" autoDismiss={false}>
          {t('{n} kelas hari-hari sebelumnya belum diselesaikan, jadi sesi pesertanya masih tertahan.', { n: meja?.kelasTertinggal ?? 0 })}{' '}
          <a className="font-semibold underline" href="/workspace/classes/riwayat">
            {t('Buka riwayat kelas')}
          </a>{' '}
          {t('untuk menyelesaikannya.')}
        </Feedback>
      )}

      <PemindaiMeja
        pindai={(pass) => client.pindai(branchId, pass)}
        onTercatat={() => void muat()}
      />

      {kartu ? (
        <KartuCheckIn kartu={kartu} timezone={tz} onClose={tutupKartu} />
      ) : (
        <section
          aria-live="polite"
          className="flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-dd-border-interactive bg-white p-6"
        >
          <p className="m-0 text-[17px] text-dd-muted">
            {t('Belum ada check-in baru. Kartu besar dengan foto selfie member muncul di sini begitu QR-nya dipindai, supaya wajahnya bisa dicocokkan.')}
          </p>
        </section>
      )}
      {kartu && (
        <p className="-mt-3 m-0 text-[15px] text-dd-muted">
          {t('Kartu ini menutup sendiri setelah 8 detik, atau tekan Tutup sekarang untuk langsung memindai orang berikutnya.')}
        </p>
      )}

      {failure && <Feedback kind="error">{failure}</Feedback>}
      {message && <Feedback kind="status">{message}</Feedback>}
      {!meja && !failure && <Skeleton label={t('Memuat check-in hari ini')} />}

      {meja && (
        <div className="flex flex-wrap items-start gap-5">
          <section
            aria-labelledby="ci-classes"
            className="flex min-w-0 flex-[999_1_420px] flex-col gap-3.5"
          >
            <h2 id="ci-classes" className="m-0 text-[22px] font-semibold text-dd-ink">
              {t('Kelas hari ini')}
            </h2>
            {kelasAktif.length === 0 ? (
              <p className="m-0 rounded-dd-md border border-dd-border-interactive bg-white p-5 text-[15px] text-dd-muted">
                {t('Tidak ada kelas lagi hari ini di {cabang}.', { cabang: meja.namaCabang })}
              </p>
            ) : (
              kelasAktif.map((kelas) => (
                <KartuKelas
                  key={kelas.id}
                  kelas={kelas}
                  timezone={tz}
                  busy={busyId === kelas.id}
                  bolehMemutuskan={bolehKelola}
                  onTetapJalan={(alasan) => void tetapJalan(kelas, alasan)}
                  onBatalkan={() => void batalkan(kelas)}
                />
              ))
            )}
          </section>

          <aside
            className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5"
            aria-labelledby="ci-log"
          >
            {classClient.verifyInstructorAttendance && (
              <InstrukturBelumHadir
                kelas={meja.kelas}
                now={now}
                timezone={tz}
                wajibAlasan={!bolehKelola}
                tandai={classClient.verifyInstructorAttendance.bind(classClient)}
                onDone={(nama) => {
                  setMessage(t('Kehadiran instruktur {nama} dicatat.', { nama }));
                  void muat();
                }}
              />
            )}
            <h2 id="ci-log" className="m-0 text-[22px] font-semibold text-dd-ink">
              {t('Tercatat hari ini')}
            </h2>
            <div className="rounded-dd-md border border-dd-border-interactive bg-white p-5">
              {meja.tercatat.length === 0 ? (
                <p className="m-0 text-[15px] text-dd-muted">{t('Belum ada yang tercatat hari ini.')}</p>
              ) : (
                <ul className="m-0 list-none p-0" aria-label={t('Kehadiran tercatat hari ini')}>
                  {meja.tercatat.slice(0, 8).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-3 border-b border-dd-line/70 py-2.5 first:pt-0 last:border-b-0"
                    >
                      <span className="min-w-0">
                        <span className="block text-base font-bold text-dd-ink">{item.nama}</span>
                        <span
                          className={`block text-sm ${item.manual ? 'text-dd-warning' : 'text-dd-muted'}`}
                        >
                          {item.manual
                            ? item.dicatatOleh
                              ? t('Dicatat manual oleh {nama}', { nama: item.dicatatOleh })
                              : t('Dicatat manual')
                            : item.jenis === 'INSTRUKTUR'
                              ? t('Pindai QR · instruktur')
                              : t('Pindai QR · {kelas} {jam}', { kelas: item.namaKelas, jam: jam(item.mulaiKelas, tz) })}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-base font-bold ${item.manual ? 'text-dd-warning' : 'text-dd-forest'}`}
                      >
                        {jam(item.tercatatPada, tz)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="secondary"
                fullWidth
                className="mt-3"
                onClick={() => setManualOpen(true)}
                disabled={!bookingClient.backfillAttendance}
              >
                {t('Catat kehadiran manual')}
              </Button>
              <p className="m-0 mt-2.5 text-sm text-dd-muted">
                {t('Dipakai saat QR member tidak terbaca. Nama staf pencatat ikut tersimpan.')}
              </p>
            </div>

            {bolehKelola && perluDitutup.map((kelas) => (
              <div
                key={kelas.id}
                className="rounded-dd-md border border-dd-border-interactive bg-white p-5"
              >
                <h3 className="m-0 font-sans text-lg font-bold text-dd-ink">
                  {t('Tutup kelas {jam}', { jam: jam(kelas.startAt, tz) })}
                </h3>
                <p className="m-0 mt-1 text-[15px] text-dd-muted">
                  {t('Kelas sudah selesai. Menutup kelas memotong sesi peserta yang hadir dan mencatat sisanya sebagai tidak hadir.')}
                </p>
                <Button
                  fullWidth
                  className="mt-3"
                  disabled={busyId === kelas.id}
                  onClick={() => void tutupKelas(kelas)}
                >
                  {busyId === kelas.id ? t('Menutup…') : t('Tutup kelas {jam}', { jam: jam(kelas.startAt, tz) })}
                </Button>
              </div>
            ))}
          </aside>
        </div>
      )}

      {meja && bolehKelola && <TabelTidakHadir baris={tidakHadir} timezone={tz} />}

      {meja && manualOpen && bookingClient.backfillAttendance && (
        <CatatManual
          open={manualOpen}
          kelas={meja.kelas.filter(
            (k) =>
              !['CANCELLED', 'AUTO_CANCELLED'].includes(k.status) &&
              new Date(k.startAt).getTime() <= now,
          )}
          timezone={tz}
          bookingClient={bookingClient as Required<typeof bookingClient>}
          onClose={() => setManualOpen(false)}
          onDone={(nama) => {
            setManualOpen(false);
            setMessage(t('Kehadiran {nama} dicatat manual.', { nama }));
            void muat();
          }}
        />
      )}
    </section>
  );
}

function KartuCheckIn({
  kartu,
  timezone,
  onClose,
}: {
  kartu: TercatatMeja;
  timezone: string;
  onClose(): void;
}) {
  const { t } = useBahasa();
  return (
    <section
      aria-live="polite"
      aria-labelledby="ci-ok"
      className="flex flex-wrap items-center gap-[26px] rounded-2xl bg-dd-forest p-8"
    >
      <span className="relative block shrink-0">
        {kartu.fotoUrl ? (
          <img
            src={resolvePublicImageUrl(kartu.fotoUrl)}
            alt={t('Foto {nama} saat mendaftar', { nama: kartu.nama })}
            className="size-32 rounded-[14px] border-2 border-[#bfe3cd] object-cover"
          />
        ) : (
          <span className="flex size-32 items-center justify-center rounded-[14px] border-2 border-[#bfe3cd] bg-[#1a3a28] p-2 text-center text-[15px] leading-snug text-[#bfe3cd]">
            {t('Belum ada foto selfie')}
          </span>
        )}
        <span className="absolute -bottom-2.5 -right-2.5 flex size-[46px] items-center justify-center rounded-full border-[3px] border-dd-forest bg-[#6ee7a8]">
          <Check className="size-6 text-[#0b2817]" strokeWidth={3} aria-hidden="true" />
        </span>
      </span>
      <div className="min-w-0 flex-[999_1_300px]">
        <h2
          id="ci-ok"
          className="m-0 mb-2 text-[clamp(28px,3.4vw,40px)] font-semibold leading-[1.1] tracking-[-0.02em] text-white"
        >
          {t('{nama} sudah check-in', { nama: kartu.nama })}
        </h2>
        <p className="m-0 mb-1.5 text-xl text-white">
          {[
            kartu.namaKelas,
            t('{mulai} sampai {selesai}', { mulai: jam(kartu.mulaiKelas, timezone), selesai: jam(kartu.selesaiKelas, timezone) }),
            kartu.namaStudio,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="m-0 mb-2.5 text-lg text-[#bfe3cd]">
          {t('Tercatat pukul {jam}. Terima kasih, selamat berlatih.', { jam: jam(kartu.tercatatPada, timezone) })}
        </p>
        <p className="m-0 text-base text-[#bfe3cd]">
          {kartu.fotoUrl
            ? t('Cocokkan foto di samping dengan orang di depan Anda. Jika berbeda, tekan Tutup sekarang dan catat manual.')
            : t('Member ini belum mengunggah selfie, jadi wajahnya belum bisa dicocokkan. Minta dia melengkapinya di menu Akun.')}
        </p>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="min-h-[52px] shrink-0 rounded-[10px] border border-[#bfe3cd] bg-transparent px-[22px] text-[17px] font-bold text-white transition hover:bg-white/10"
      >
        {t('Tutup sekarang')}
      </button>
    </section>
  );
}

function BilahHadir({ hadir, dari, kurang }: { hadir: number; dari: number; kurang: boolean }) {
  const { t } = useBahasa();
  const persen = dari > 0 ? Math.min(100, Math.round((hadir / dari) * 100)) : 0;
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={dari}
      aria-valuenow={hadir}
      aria-label={t('{hadir} hadir dari {dari}', { hadir, dari })}
      className="mt-3 h-3.5 overflow-hidden rounded-full border border-dd-border-interactive bg-[#c9ced6]"
    >
      <div
        className={`h-full rounded-full ${kurang ? 'bg-dd-warning' : 'bg-dd-forest'}`}
        style={{ width: `${persen}%` }}
      />
    </div>
  );
}

function KartuKelas({
  kelas,
  timezone,
  busy,
  onTetapJalan,
  onBatalkan,
  bolehMemutuskan = true,
}: {
  kelas: KelasMeja;
  timezone: string;
  busy: boolean;
  onTetapJalan(alasan: string): void;
  onBatalkan(): void;
  bolehMemutuskan?: boolean;
}) {
  const { t } = useBahasa();
  const [menulisAlasan, setMenulisAlasan] = useState(false);
  const [alasan, setAlasan] = useState('');
  const { kuota } = kelas;
  const butuhKeputusan = kuota.perluKeputusan && !kelas.keputusan;
  const kurang = kuota.status === 'KURANG' || kuota.status === 'KURANG_LEWAT_BATAS';
  const batas = new Date(new Date(kelas.startAt).getTime() - 5 * 60_000).toISOString();
  const belumPindai = kelas.terdaftar - kelas.hadir;

  const judul = `${jam(kelas.startAt, timezone)} · ${kelas.namaKelas}`;
  const lencana = butuhKeputusan ? (
    <span className="shrink-0 rounded-[7px] bg-dd-warning px-2.5 py-1 text-sm font-bold text-white">
      {t('Kurang {n} orang', { n: kuota.kurang ?? 0 })}
    </span>
  ) : kelas.berjalan ? (
    <span className="shrink-0 rounded-[7px] border border-dd-forest bg-dd-success-soft px-2.5 py-1 text-sm font-bold text-dd-forest">
      {t('Berjalan')}
    </span>
  ) : null;

  return (
    <article
      aria-label={judul}
      className={`rounded-dd-md border p-5 ${
        butuhKeputusan
          ? 'border-dd-warning-line bg-dd-warning-soft'
          : 'border-dd-border-interactive bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="m-0 text-xl font-semibold text-dd-ink">{judul}</h3>
        {lencana}
      </div>

      {butuhKeputusan ? (
        <p className="m-0 mt-2 text-base text-dd-warning">
          <strong>
            {t('{hadir} hadir dari minimum {minimum}.', { hadir: kuota.hadir, minimum: kuota.minimum ?? 0 })}
          </strong>{' '}
          {t('Batas keputusan {menit} menit lagi, pukul {jam}.', { menit: Math.max(0, kuota.menitTersisa ?? 0), jam: jam(batas, timezone) })}
        </p>
      ) : (
        <p className="m-0 mt-2 text-base text-dd-ink">
          {t('{hadir} hadir dari {terdaftar} terdaftar', { hadir: kelas.hadir, terdaftar: kelas.terdaftar })}
          {kuota.minimum !== null &&
            (kuota.status === 'TERPENUHI'
              ? t(' · minimum {n} terpenuhi', { n: kuota.minimum })
              : t(' · minimum {n}', { n: kuota.minimum }))}
        </p>
      )}

      <BilahHadir
        hadir={kelas.hadir}
        dari={butuhKeputusan ? (kuota.minimum ?? kelas.terdaftar) : kelas.terdaftar}
        kurang={kurang}
      />

      {kelas.keputusan && (
        <p className="m-0 mt-3 text-[15px] text-dd-ink">
          {t('Tetap dijalankan, diputuskan {oleh} pukul {jam}. Sudah dilaporkan ke Super Owner.', { oleh: kelas.keputusan.oleh ?? t('staf'), jam: jam(kelas.keputusan.pada, timezone) })}
        </p>
      )}

      {!butuhKeputusan && kelas.berjalan && belumPindai > 0 && (
        <p className="m-0 mt-3 text-[15px] text-dd-muted">
          {belumPindai === 1
            ? t('Satu peserta belum memindai QR. Jika sampai kelas selesai tetap tidak memindai, mereka masuk laporan tidak hadir.')
            : t('{n} peserta belum memindai QR. Jika sampai kelas selesai tetap tidak memindai, mereka masuk laporan tidak hadir.', { n: belumPindai })}
        </p>
      )}

      {kuota.status === 'KURANG_LEWAT_BATAS' && !kelas.keputusan && (
        <p className="m-0 mt-3 text-[15px] text-dd-warning">
          {t('Batas keputusan sudah lewat. Kelas tetap berjalan dan kekurangannya dicatat.')}
        </p>
      )}

      {butuhKeputusan && !bolehMemutuskan && (
        <p className="m-0 mt-3 text-[15px] text-dd-warning">
          {t('Kelas ini kurang dari kuota minimum. Beri tahu Admin atau Manager cabang untuk memutuskan.')}
        </p>
      )}

      {butuhKeputusan && bolehMemutuskan && (
        <>
          {menulisAlasan ? (
            <div className="mt-4 space-y-2.5">
              <Textarea
                label={t('Alasan tetap menjalankan kelas')}
                description={t('Minimal {n} karakter, mis. "Dua peserta sudah di studio".', { n: MIN_ALASAN })}
                value={alasan}
                rows={2}
                onChange={(event) => setAlasan(event.target.value)}
              />
              <div className="flex flex-wrap gap-2.5">
                <Button
                  disabled={busy || alasan.trim().length < MIN_ALASAN}
                  onClick={() => onTetapJalan(alasan.trim())}
                >
                  {busy ? t('Mencatat…') : t('Kirim, tetap jalankan')}
                </Button>
                <Button variant="secondary" onClick={() => setMenulisAlasan(false)}>
                  {t('Kembali')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Button disabled={busy} onClick={() => setMenulisAlasan(true)}>
                {t('Tetap jalankan kelas')}
              </Button>
              <button
                type="button"
                disabled={busy}
                onClick={onBatalkan}
                className="min-h-11 rounded-dd-sm border border-dd-danger bg-white px-4 text-[15px] font-bold text-dd-danger transition hover:bg-dd-danger-soft disabled:opacity-60"
              >
                {t('Batalkan, kembalikan sesi')}
              </button>
            </div>
          )}
          <div className="mt-4 flex gap-3 rounded-dd-sm border border-dd-warning-line bg-white p-4 text-[15px] text-dd-warning">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <p className="m-0">
              <strong>{t('Menjalankan kelas di bawah kuota dilaporkan ke Super Owner.')}</strong>{' '}
              {t('Honor instruktur tetap penuh sementara peserta kurang, jadi selisihnya tercatat sebagai beban cabang. Nama Anda dan alasannya ikut tersimpan.')}
            </p>
          </div>
          <p className="m-0 mt-3 text-[15px] text-dd-warning">
            {t('Sistem tidak membatalkan sendiri saat peserta sudah berada di studio. Tanpa keputusan sampai batas waktu, kelas tetap berjalan dan kekurangannya dicatat.')}
          </p>
        </>
      )}
    </article>
  );
}

function TabelTidakHadir({ baris, timezone }: { baris: BarisTidakHadir[]; timezone: string }) {
  const { t } = useBahasa();
  return (
    <section aria-labelledby="ci-noshow" className="space-y-3">
      <h2 id="ci-noshow" className="m-0 text-[22px] font-semibold text-dd-ink">
        {t('Tidak hadir, sesi hangus')}
      </h2>
      <p className="m-0 max-w-4xl text-base text-dd-muted">
        {t('Peserta terdaftar yang tidak memindai QR sampai kelas ditutup. Sesinya terpotong sesuai aturan, dan tercatat di sini supaya bisa dikoreksi kalau ternyata kesalahan studio.')}
      </p>
      {baris.length === 0 ? (
        <p className="m-0 rounded-dd-md border border-dd-border-interactive bg-white p-5 text-[15px] text-dd-muted">
          {t('Belum ada peserta yang tidak hadir hari ini.')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-dd-md border border-dd-border-interactive bg-white">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-dd-line text-[15px] font-bold text-dd-muted">
                <th className="px-5 py-3.5 font-bold">{t('Member')}</th>
                <th className="px-5 py-3.5 font-bold">{t('Kelas')}</th>
                <th className="px-5 py-3.5 font-bold">{t('Sesi')}</th>
                <th className="px-5 py-3.5 text-right font-bold">{t('Kalau ini salah kami')}</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((row) => (
                <tr key={row.bookingId} className="border-b border-dd-line/70 last:border-b-0">
                  <td className="px-5 py-3.5">
                    <span className="block text-base font-bold text-dd-ink">{row.nama}</span>
                    {row.sisaSesi !== null && (
                      <span className="block text-[15px] text-dd-muted">
                        {t('Sisa {n} sesi', { n: row.sisaSesi })}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-base text-dd-ink">
                    {jam(row.mulai, timezone)} {row.namaKelas ?? t('Kelas')}
                  </td>
                  <td className="px-5 py-3.5 text-base font-bold">
                    {row.sudahDikoreksi ? (
                      <span className="text-dd-forest">{t('Sudah dikembalikan')}</span>
                    ) : (
                      <span className="text-dd-danger">{t('Hangus, 1 sesi')}</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {!row.sudahDikoreksi && (
                      <Link
                        href={`/ledger/adjustments?${new URLSearchParams({
                          member: row.userId,
                          booking: row.bookingId,
                          sesi: '1',
                        }).toString()}`}
                        className="inline-flex min-h-11 items-center rounded-dd-sm border border-dd-border-interactive bg-white px-4 text-[15px] font-bold text-dd-forest no-underline transition hover:border-dd-forest"
                      >
                        {t('Kembalikan sesi')}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="m-0 max-w-4xl text-[15px] text-dd-muted">
        {t('Tombol Kembalikan sesi membuka halaman Penyesuaian dengan member, kelas, dan jumlah sesi sudah terisi. Yang perlu ditambahkan hanya alasan dan buktinya. Hanya Super Owner dan Studio Manager yang dapat menyelesaikannya.')}
      </p>
    </section>
  );
}

/** Catat hadir untuk orang yang QR-nya tidak terbaca: pilih kelas, pilih orang, tulis alasan. */
function CatatManual({
  open,
  kelas,
  timezone,
  bookingClient,
  onClose,
  onDone,
}: {
  open: boolean;
  kelas: KelasMeja[];
  timezone: string;
  bookingClient: Required<Pick<BookingClient, 'list' | 'backfillAttendance'>>;
  onClose(): void;
  onDone(nama: string): void;
}) {
  const { t } = useBahasa();
  const [kelasId, setKelasId] = useState(kelas[0]?.id ?? '');
  const [peserta, setPeserta] = useState<CustomerBookingRecord[]>([]);
  const [bookingId, setBookingId] = useState('');
  const [alasan, setAlasan] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const kunci = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!kelasId) return;
    let batal = false;
    setBookingId('');
    bookingClient
      .list({ classSlotId: kelasId, status: 'BOOKED', limit: 50 })
      .then((page) => {
        if (!batal) setPeserta(page.items.filter((item) => !item.attendance));
      })
      .catch(async (error) => {
        if (!batal) setFailure(await bookingFailure(error));
      });
    return () => {
      batal = true;
    };
  }, [bookingClient, kelasId]);

  const dipilih = peserta.find((item) => item.id === bookingId);

  const simpan = async () => {
    if (!dipilih) return;
    setBusy(true);
    setFailure('');
    try {
      await bookingClient.backfillAttendance(
        dipilih.id,
        alasan.trim(),
        dipilih.version,
        kunci.current,
      );
      onDone(dipilih.customer?.displayName ?? t('peserta'));
    } catch (error) {
      const pesan = await bookingFailure(error);
      setFailure(
        /TOO_EARLY|terlalu awal|belum dimulai/i.test(pesan)
          ? t('Pencatatan manual baru bisa dilakukan setelah kelas mulai.')
          : pesan,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={open}
      title={t('Catat kehadiran manual')}
      description={t('Untuk member yang QR-nya tidak terbaca. Nama Anda tersimpan sebagai pencatat.')}
      onClose={onClose}
    >
      <div className="space-y-4">
        {failure && <Feedback kind="error">{failure}</Feedback>}
        {kelas.length === 0 ? (
          <p className="m-0 text-[15px] text-dd-muted">
            {t('Belum ada kelas yang sudah mulai hari ini. Pencatatan manual baru bisa setelah kelas mulai.')}
          </p>
        ) : (
          <>
            <SelectInput label={t('Kelas')} value={kelasId} onChange={(e) => setKelasId(e.target.value)}>
              {kelas.map((k) => (
                <option key={k.id} value={k.id}>
                  {jam(k.startAt, timezone)} · {k.namaKelas}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              label={t('Member')}
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
              disabled={peserta.length === 0}
            >
              <option value="">
                {peserta.length === 0 ? t('Semua peserta sudah tercatat') : t('Pilih member')}
              </option>
              {peserta.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.customer?.displayName ?? t('Member')}
                </option>
              ))}
            </SelectInput>
            <Textarea
              label={t('Alasan')}
              description={t('Mis. kamera tablet tidak membaca QR. Minimal 3 karakter.')}
              value={alasan}
              rows={2}
              onChange={(e) => setAlasan(e.target.value)}
            />
            <Button
              fullWidth
              disabled={busy || !dipilih || alasan.trim().length < 3}
              onClick={() => void simpan()}
            >
              {busy ? t('Mencatat…') : t('Catat hadir')}
            </Button>
          </>
        )}
      </div>
    </Drawer>
  );
}

/** Pindai QR instruktur dibuka 45 menit sebelum kelas; manual boleh sampai 2 jam setelah selesai. */
const BUKA_INSTRUKTUR_MS = 45 * 60_000;
const TUTUP_MANUAL_MS = 2 * 3_600_000;
const TOLERANSI_INSTRUKTUR_MS = 10 * 60_000;

/**
 * Instruktur yang belum tercatat hadir di kelas hari ini; staf meja (termasuk Petugas Check-in)
 * bisa menandainya hadir. Lewat jam mulai + 10 menit, Super Owner diberi tahu oleh server.
 */
export function InstrukturBelumHadir({
  kelas,
  now,
  timezone,
  wajibAlasan,
  tandai,
  onDone,
}: {
  kelas: KelasMeja[];
  now: number;
  timezone: string;
  wajibAlasan: boolean;
  tandai(id: string, notes?: string): Promise<unknown>;
  onDone(nama: string): void;
}) {
  const { t } = useBahasa();
  const [pilih, setPilih] = useState<string | null>(null);
  const [alasan, setAlasan] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');
  const daftar = kelas.filter((k) => {
    const mulai = new Date(k.startAt).getTime();
    return (
      k.instrukturBelumHadir &&
      !['CANCELLED', 'AUTO_CANCELLED'].includes(k.status) &&
      now >= mulai - BUKA_INSTRUKTUR_MS &&
      now <= new Date(k.endAt).getTime() + TUTUP_MANUAL_MS
    );
  });
  if (daftar.length === 0) return null;

  const simpan = async (k: KelasMeja) => {
    if (wajibAlasan && alasan.trim().length < 5) {
      setGalat(t('Tulis alasan minimal 5 karakter, misalnya "QR instruktur tidak terbaca".'));
      return;
    }
    setSibuk(true);
    setGalat('');
    try {
      await tandai(k.id, alasan.trim() || undefined);
      setPilih(null);
      setAlasan('');
      onDone(k.namaInstruktur ?? t('instruktur'));
    } catch {
      setGalat(t('Gagal mencatat. Pastikan kelas sudah dimulai (paling cepat 45 menit sebelumnya) dan belum lewat 2 jam setelah selesai.'));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <div className="rounded-dd-md border border-dd-warning-line/60 bg-dd-warning-soft p-5">
      <h3 className="m-0 font-sans text-lg font-bold text-dd-ink">{t('Instruktur belum tercatat')}</h3>
      <ul className="m-0 mt-2 list-none p-0">
        {daftar.map((k) => {
          const telat = now > new Date(k.startAt).getTime() + TOLERANSI_INSTRUKTUR_MS;
          return (
            <li key={k.id} className="border-b border-dd-line/50 py-2.5 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-base font-bold text-dd-ink">{k.namaInstruktur}</span>
                  <span className="block text-sm text-dd-muted">
                    {jam(k.startAt, timezone)} · {k.namaKelas}
                    {telat ? t(' · lewat 10 menit, Super Owner diberi tahu') : ''}
                  </span>
                </span>
                {pilih !== k.id && (
                  <Button variant="secondary" size="sm" onClick={() => { setPilih(k.id); setGalat(''); }}>
                    {t('Tandai hadir')}
                  </Button>
                )}
              </div>
              {pilih === k.id && (
                <div className="mt-2 flex flex-col gap-2">
                  <Textarea
                    label={wajibAlasan ? t('Alasan dicatat manual (wajib)') : t('Catatan (opsional)')}
                    value={alasan}
                    onChange={(e) => setAlasan(e.target.value)}
                    rows={2}
                    maxLength={255}
                    placeholder={t('Contoh: QR instruktur tidak terbaca')}
                  />
                  {galat && <Feedback kind="error" onDismiss={() => setGalat('')}>{galat}</Feedback>}
                  <div className="flex gap-2">
                    <Button size="sm" loading={sibuk} onClick={() => void simpan(k)}>
                      {t('Simpan hadir')}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={sibuk} onClick={() => { setPilih(null); setAlasan(''); setGalat(''); }}>
                      {t('Batal')}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
