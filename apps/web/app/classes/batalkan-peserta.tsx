'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import {
  bookingFailure,
  type BookingClient,
  type CustomerBookingRecord,
  type PengajuanPembatalan,
} from '@/api-clients/booking-client';
import { Button } from '../components/actions';
import { Modal, useAppFeedback } from '../components/app-feedback';
import { Textarea } from '../components/forms';
import { masalahBukti, PilihBukti } from '../components/pilih-bukti';
import { useSessionContext } from '../session-context';
import { Feedback, StatusBadge } from '../ui';
import { useBahasa } from '../lib/bahasa';

export type BatalClient = Pick<
  BookingClient,
  'cancelAsStaff' | 'cancellationOptions' | 'ajukanPembatalanTerlambat' | 'putuskanPembatalan'
>;

type Mode = 'langsung' | 'pengajuan';

const MIN_ALASAN = 10;

/** Alasan yang paling sering dipakai meja depan; tetap bisa diubah di kolom alasan. */
export const ALASAN_BATAL_UMUM = [
  'Member minta batal lewat WhatsApp',
  'Member sakit atau kurang sehat',
  'Ada pekerjaan mendadak',
  'Salah pilih kelas saat booking',
] as const;

const chipKelas = (aktif: boolean) =>
  `min-h-11 rounded-dd-md border px-3 text-left text-sm ${
    aktif
      ? 'border-dd-forest bg-dd-success-soft font-semibold text-dd-forest'
      : 'border-dd-border-interactive bg-white text-dd-ink hover:border-dd-forest'
  }`;

/**
 * Tombol X untuk membatalkan booking satu peserta, dengan konfirmasi.
 *
 * Lebih dari H-12: langsung batal, kursi terbuka, sesi member utuh. Kurang dari H-12 (atau booking
 * yang sudah terkunci Hadir sebelum kelas berjalan): menjadi pengajuan yang harus disetujui Manager
 * atau Owner; setelah disetujui, sesi yang sudah terpotong dikembalikan.
 */
export function BatalkanPeserta({
  booking,
  kelasMulai,
  client,
  pengajuan,
  onBerubah,
  tampilan = 'ikon',
}: {
  booking: Pick<CustomerBookingRecord, 'id' | 'status' | 'customer'>;
  kelasMulai: Date;
  client: BatalClient;
  pengajuan?: PengajuanPembatalan;
  onBerubah(): void;
  /** `tombol`: tombol berlabel untuk halaman detail booking; `ikon`: tombol X di daftar peserta. */
  tampilan?: 'ikon' | 'tombol';
}) {
  const { t } = useBahasa();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  const feedback = useAppFeedback();
  const [mode, setMode] = useState<Mode | null>(null);
  const [alasan, setAlasan] = useState('');
  const [isMedical, setIsMedical] = useState(false);
  const [bukti, setBukti] = useState<File | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');
  const nama = booking.customer?.displayName ?? t('member');

  const bolehPutus = Boolean(
    session?.capabilities.some(
      (cap) => cap === 'booking:late-cancel:decide' || cap === 'ledger:adjust:decide',
    ),
  );
  const superOwner = Boolean(session?.roles.includes('SUPER_OWNER'));

  if (pengajuan) {
    const milikSendiri = pengajuan.requestedById === session?.id;
    const putuskan = async (keputusan: 'approve' | 'reject') => {
      if (!client.putuskanPembatalan) return;
      const setuju = keputusan === 'approve';
      const yakin = await feedback.confirm({
        tone: setuju ? 'danger' : 'warning',
        title: setuju ? t('Setujui pembatalan {nama}?', { nama }) : t('Tolak pembatalan {nama}?', { nama }),
        message: setuju
          ? t('Booking dibatalkan dan kursinya terbuka. {sesi} Alasan admin: {alasan}', {
              sesi:
                pengajuan.sessionCount > 0
                  ? t('{n} sesi dikembalikan ke paket member.', { n: pengajuan.sessionCount })
                  : t('Sesi member tetap utuh.'),
              alasan: pengajuan.reason,
            })
          : t('Booking tetap seperti semula.'),
        confirmLabel: setuju ? t('Setujui pembatalan') : t('Tolak'),
      });
      if (!yakin) return;
      setSibuk(true);
      try {
        await client.putuskanPembatalan(pengajuan.id, keputusan, pengajuan.version);
        onBerubah();
      } catch (error) {
        feedback.showAlert({
          tone: 'danger',
          title: t('Keputusan belum tersimpan'),
          message: t(await bookingFailure(error)),
        });
      } finally {
        setSibuk(false);
      }
    };
    return (
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="warning">{t('Menunggu persetujuan batal')}</StatusBadge>
        {!pengajuan.buktiUrl && pengajuan.reason.startsWith('[IZIN MEDIS]') && (
          <StatusBadge tone="danger">{t('Izin medis tanpa bukti')}</StatusBadge>
        )}
        {pengajuan.buktiUrl && (
          <a
            href={pengajuan.buktiUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-dd-forest underline"
          >
            {t('Lihat bukti')}
          </a>
        )}
        {bolehPutus && (!milikSendiri || superOwner) && (
          <>
            <Button
              size="sm"
              variant="danger"
              disabled={sibuk}
              onClick={() => void putuskan('approve')}
            >
              {t('Setujui')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={sibuk}
              onClick={() => void putuskan('reject')}
            >
              {t('Tolak')}
            </Button>
          </>
        )}
      </div>
    );
  }

  const bisaDibatalkan =
    ['BOOKED', 'ATTENDED'].includes(booking.status) && kelasMulai.getTime() > Date.now();
  if (!bisaDibatalkan || !client.cancelAsStaff) return null;

  const buka = async () => {
    setGalat('');
    setAlasan('');
    setIsMedical(false);
    setBukti(null);
    let langsung = booking.status === 'BOOKED';
    if (langsung && client.cancellationOptions) {
      try {
        langsung = (await client.cancellationOptions(booking.id)).canCancel;
      } catch {
        langsung = false;
      }
    }
    setMode(langsung ? 'langsung' : client.ajukanPembatalanTerlambat ? 'pengajuan' : null);
  };

  const kirim = async () => {
    if (!mode) return;
    setSibuk(true);
    setGalat('');
    try {
      if (mode === 'langsung') {
        await client.cancelAsStaff!(booking.id, alasan.trim(), crypto.randomUUID());
      } else if (isMedical) {
        await client.ajukanPembatalanTerlambat!(booking.id, alasan.trim(), {
          isMedical: true,
          releaseSeat: true,
          bukti,
        });
      } else {
        await client.ajukanPembatalanTerlambat!(booking.id, alasan.trim(), { bukti });
      }
      setMode(null);
      feedback.showToast({
        tone: 'success',
        title:
          mode === 'langsung'
            ? t('Booking dibatalkan')
            : isMedical
              ? t('Izin Sakit Terkirim')
              : t('Pengajuan terkirim'),
        message:
          mode === 'langsung'
            ? t('{nama} dikeluarkan dari kelas. Sesinya tetap utuh.', { nama })
            : isMedical
              ? t('Kursi kelas {nama} langsung dibuka untuk peserta lain. Pengembalian sesi menunggu persetujuan Manager.', { nama })
              : t('Menunggu persetujuan Manager atau Owner.'),
      });
      onBerubah();
    } catch (error) {
      setGalat(await bookingFailure(error));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <>
      {tampilan === 'tombol' ? (
        <Button
          variant="danger"
          leadingIcon={<X className="size-4" aria-hidden="true" />}
          onClick={() => void buka()}
        >
          {t('Batalkan booking')}
        </Button>
      ) : (
        <button
          type="button"
          aria-label={t('Batalkan booking {nama}', { nama })}
          title={t('Batalkan booking')}
          onClick={() => void buka()}
          className="flex size-11 shrink-0 items-center justify-center rounded-dd-sm border border-dd-border-interactive bg-white text-dd-danger transition hover:border-dd-danger focus-visible:outline-2 focus-visible:outline-dd-forest"
        >
          <X className="size-[18px]" aria-hidden="true" />
        </button>
      )}
      <Modal
        open={mode !== null}
        title={mode === 'langsung' ? t('Batalkan booking {nama}?', { nama }) : t('Ajukan pembatalan {nama}?', { nama })}
        description={
          mode === 'langsung'
            ? t('Kursinya terbuka lagi dan sesi member tetap utuh.')
            : t('Kelas mulai kurang dari 12 jam lagi, jadi pembatalan perlu disetujui Manager atau Owner. Setelah disetujui, sesi yang sudah terpotong dikembalikan ke paket member.')
        }
        busy={sibuk}
        onClose={() => setMode(null)}
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" disabled={sibuk} onClick={() => setMode(null)}>
              {t('Kembali')}
            </Button>
            <Button
              variant="danger"
              loading={sibuk}
              disabled={
                alasan.trim().length < MIN_ALASAN ||
                (mode === 'pengajuan' && (!bukti || masalahBukti(bukti) !== null))
              }
              onClick={() => void kirim()}
            >
              {mode === 'langsung'
                ? t('Batalkan booking')
                : isMedical
                  ? t('Ajukan Izin Medis & Buka Kursi')
                  : t('Kirim pengajuan')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          {mode === 'pengajuan' && (
            <div className="rounded-dd-sm border border-dd-line bg-dd-sand/30 p-3 text-sm">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  id="check-medical"
                  checked={isMedical}
                  onChange={(e) => {
                    setIsMedical(e.target.checked);
                    if (e.target.checked && !alasan) {
                      setAlasan('Member sakit mendadak dengan surat dokter terlampir');
                    }
                  }}
                  className="mt-0.5 size-4 rounded border-dd-border-interactive text-dd-forest focus:ring-dd-forest"
                />
                <label htmlFor="check-medical" className="cursor-pointer text-dd-ink font-medium">
                  {t('Izin sakit dengan surat dokter')}
                  <span className="block text-xs font-normal text-dd-muted mt-0.5">
                    {t('Kursi kelas langsung dibuka seketika agar bisa diisi peserta lain. Tiket pengembalian sesi dikirim ke Studio Manager.')}
                  </span>
                </label>
              </div>

              {isMedical && (
                <div className="mt-3 pt-2.5 border-t border-dd-line/60 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-dd-muted">{t('Pilihan cepat:')}</span>
                  <button
                    type="button"
                    onClick={() => setAlasan('Member sakit dengan surat dokter resmi')}
                    className={chipKelas(alasan === 'Member sakit dengan surat dokter resmi')}
                  >
                    {t('Surat dokter')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlasan('Member rawat inap / tindakan medis darurat di RS')}
                    className={chipKelas(alasan === 'Member rawat inap / tindakan medis darurat di RS')}
                  >
                    {t('Rawat inap')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlasan('Member cedera fisik mendadak tidak dapat latihan')}
                    className={chipKelas(alasan === 'Member cedera fisik mendadak tidak dapat latihan')}
                  >
                    {t('Cedera fisik')}
                  </button>
                </div>
              )}
            </div>
          )}

          {!isMedical && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('Pilihan cepat')}>
              {ALASAN_BATAL_UMUM.map((teks) => (
                <button
                  key={teks}
                  type="button"
                  aria-pressed={alasan === teks}
                  onClick={() => setAlasan(teks)}
                  className={chipKelas(alasan === teks)}
                >
                  {t(teks)}
                </button>
              ))}
            </div>
          )}
          <Textarea
            label={t('Alasan')}
            required
            maxLength={200}
            value={alasan}
            onChange={(event) => setAlasan(event.target.value)}
            placeholder={t('Contoh: member sakit, minta dibatalkan lewat WhatsApp')}
            description={t('Minimal {n} huruf; tercatat di riwayat booking.', { n: MIN_ALASAN })}
            className="min-h-20"
          />
          {mode === 'pengajuan' && (
            <PilihBukti
              wajib
              berkas={bukti}
              onChange={setBukti}
              petunjuk={isMedical ? 'Foto surat dokter' : 'Tangkapan layar chat member yang meminta batal'}
            />
          )}
          {galat && <Feedback kind="error">{t(galat)}</Feedback>}
        </div>
      </Modal>
    </>
  );
}
