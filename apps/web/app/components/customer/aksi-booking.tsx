'use client';

import { CalendarClock, Check, UserPlus, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bookingFailure,
  browserBookingClient,
  type BookingClient,
  type CustomerRescheduleOptions,
  type KodeAlasanPembatalan,
  type StatusPembatalanSaya,
} from '@/api-clients/booking-client';
import { Button } from '../actions';
import { Modal, useAppFeedback } from '../app-feedback';
import { masalahBukti, PilihBukti } from '../pilih-bukti';
import { localeIntl, useBahasa } from '../../lib/bahasa';

export type BookingUntukAksi = {
  id: string;
  classSlotId: string;
  customerPackageId: string | null;
  className: string;
  timezone: string;
  kursiTeman?: boolean;
  bisaTambahTeman?: boolean;
};

type Klien = Pick<
  BookingClient,
  | 'cancellationOptions'
  | 'cancel'
  | 'rescheduleOptions'
  | 'requestReschedule'
  | 'create'
  | 'statusPembatalanSaya'
  | 'ajukanPembatalanSaya'
>;

const ALASAN: Array<{ kode: KodeAlasanPembatalan; label: string }> = [
  { kode: 'SAKIT', label: 'Sakit atau kurang sehat' },
  { kode: 'PEKERJAAN', label: 'Ada pekerjaan mendadak' },
  { kode: 'KELUARGA', label: 'Keperluan keluarga' },
  { kode: 'LAINNYA', label: 'Alasan lain' },
];

const kunci = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `aksi-${Date.now()}`;

function jadwal(value: Date, timeZone: string, locale: string) {
  const hari = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(value);
  const jam = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(value);
  return { hari, jam };
}

/**
 * Tombol tindakan sebuah booking member: Ganti jadwal, Batalkan (sebelum batas H-12) atau Ajukan
 * pembatalan (setelah batas), dan Kursi teman. Masing-masing paling banyak tiga langkah: tekan
 * tombol, pilih, konfirmasi.
 */
export function AksiBooking({
  booking,
  client = browserBookingClient,
  onBerubah,
}: {
  booking: BookingUntukAksi;
  client?: Klien;
  onBerubah(): void;
}) {
  const { t } = useBahasa();
  const feedback = useAppFeedback();
  const [batasLewat, setBatasLewat] = useState<boolean | null>(null);
  const [pengajuan, setPengajuan] = useState<StatusPembatalanSaya | null>(null);
  const [terbuka, setTerbuka] = useState<'pindah' | 'batal' | 'ajukan' | 'teman' | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');

  const muatStatus = useCallback(async () => {
    if (!client.cancellationOptions) return;
    try {
      const opsi = await client.cancellationOptions(booking.id);
      const lewat = !opsi.canCancel && opsi.unavailableReason === 'CANCELLATION_CUTOFF_PASSED';
      setBatasLewat(lewat);
      if (lewat && client.statusPembatalanSaya) setPengajuan(await client.statusPembatalanSaya(booking.id));
    } catch {
      // Tombol tetap tampil; server menolak dengan pesan jelas bila tindakannya tidak berlaku.
      setBatasLewat(false);
    }
  }, [booking.id, client]);

  useEffect(() => {
    void muatStatus();
  }, [muatStatus]);

  const tutup = () => {
    if (sibuk) return;
    setTerbuka(null);
    setGalat('');
  };

  const selesai = (judul: string, pesan: string) => {
    feedback.showToast({ tone: 'success', title: judul, message: pesan });
    setTerbuka(null);
    setGalat('');
    onBerubah();
  };

  const menunggu = pengajuan?.pengajuan?.status === 'PENDING';
  // Cabang mengunci pembatalan < 12 jam: tidak ada tombol pengajuan, hanya penjelasan aturannya.
  const dikunci = Boolean(batasLewat && pengajuan?.dikunci && !menunggu);
  const ditolak = pengajuan?.pengajuan?.status === 'REJECTED';

  return (
    <div className="space-y-3">
      {menunggu && (
        <p className="m-0 rounded-dd-lg border border-dd-warning-line/60 bg-dd-warning-soft p-3 text-base text-dd-ink" role="status">
          {t('Pengajuan pembatalan sudah terkirim. Manager studio akan memutuskan; Anda mendapat notifikasi.')}
        </p>
      )}
      {ditolak && !menunggu && (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-dd-surface-muted p-3 text-base text-dd-ink" role="status">
          {t('Pengajuan pembatalan sebelumnya ditolak. Booking tetap terjadwal.')}
        </p>
      )}
      {dikunci && (
        <p className="m-0 rounded-dd-lg border border-dd-warning-line/60 bg-dd-warning-soft p-3 text-base text-dd-ink" role="status">
          {t('Cabang ini tidak menerima pembatalan kurang dari 12 jam sebelum kelas. Kelas tetap berjalan, dan sesi tetap terpotong bila Anda tidak hadir.')}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        {!booking.kursiTeman && (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            leadingIcon={<CalendarClock className="size-5" aria-hidden="true" />}
            onClick={() => setTerbuka('pindah')}
            className="text-base"
          >
            {t('Ganti jadwal')}
          </Button>
        )}
        {batasLewat ? (
          !menunggu && !dikunci && (
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              leadingIcon={<XCircle className="size-5" aria-hidden="true" />}
              onClick={() => setTerbuka('ajukan')}
              className="text-base"
            >
              {t('Ajukan pembatalan')}
            </Button>
          )
        ) : (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            leadingIcon={<XCircle className="size-5" aria-hidden="true" />}
            onClick={() => setTerbuka('batal')}
            disabled={batasLewat === null}
            className="text-base text-dd-danger"
          >
            {booking.kursiTeman ? t('Batalkan kursi teman') : t('Batalkan')}
          </Button>
        )}
        {booking.bisaTambahTeman && (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            leadingIcon={<UserPlus className="size-5" aria-hidden="true" />}
            onClick={() => setTerbuka('teman')}
            className="text-base"
          >
            {t('Kursi teman')}
          </Button>
        )}
      </div>

      <GantiJadwal
        open={terbuka === 'pindah'}
        booking={booking}
        client={client}
        sibuk={sibuk}
        setSibuk={setSibuk}
        galat={galat}
        setGalat={setGalat}
        onTutup={tutup}
        onAjukanPembatalan={dikunci ? undefined : () => setTerbuka('ajukan')}
        onSelesai={(hari, jam) => selesai(t('Jadwal sudah dipindah'), t('Booking Anda sekarang {hari} pukul {jam}.', { hari, jam }))}
      />

      <Modal
        open={terbuka === 'batal'}
        title={booking.kursiTeman ? t('Batalkan kursi teman?') : t('Batalkan booking ini?')}
        description={t('{kelas}. Sesi paket kembali utuh karena belum lewat batas 12 jam sebelum kelas.', { kelas: booking.className })}
        onClose={tutup}
        busy={sibuk}
        footer={
          <div className="grid w-full gap-2 sm:flex sm:justify-end">
            <Button variant="secondary" size="lg" onClick={tutup} disabled={sibuk}>
              {t('Kembali')}
            </Button>
            <Button
              variant="danger"
              size="lg"
              loading={sibuk}
              loadingLabel={t('Membatalkan…')}
              onClick={async () => {
                if (!client.cancel) return;
                setSibuk(true);
                setGalat('');
                try {
                  await client.cancel(booking.id, 'Dibatalkan member dari Beranda', kunci());
                  selesai(t('Booking dibatalkan'), t('Sesi paket Anda sudah kembali.'));
                } catch (cause) {
                  setGalat(await bookingFailure(cause));
                } finally {
                  setSibuk(false);
                }
              }}
            >
              {t('Ya, batalkan')}
            </Button>
          </div>
        }
      >
        {galat && <PesanGalat teks={galat} />}
      </Modal>

      <AjukanPembatalan
        open={terbuka === 'ajukan'}
        booking={booking}
        client={client}
        sibuk={sibuk}
        setSibuk={setSibuk}
        galat={galat}
        setGalat={setGalat}
        onTutup={tutup}
        onSelesai={() => {
          selesai(t('Pengajuan terkirim'), t('Manager studio akan memutuskan. Booking tetap terjadwal sampai diputus.'));
          void muatStatus();
        }}
      />

      <KursiTeman
        open={terbuka === 'teman'}
        booking={booking}
        client={client}
        sibuk={sibuk}
        setSibuk={setSibuk}
        galat={galat}
        setGalat={setGalat}
        onTutup={tutup}
        onSelesai={(nama) => selesai(t('Kursi teman ditambahkan'), t('Kursi untuk {nama} memakai 1 sesi paket Anda.', { nama }))}
      />
    </div>
  );
}

function PesanGalat({ teks }: { teks: string }) {
  return (
    <p role="alert" className="m-0 rounded-dd-lg border border-dd-danger/40 bg-dd-danger-soft p-3 text-base text-dd-danger">
      {teks}
    </p>
  );
}

type LangkahProps = {
  open: boolean;
  booking: BookingUntukAksi;
  client: Klien;
  sibuk: boolean;
  setSibuk(value: boolean): void;
  galat: string;
  setGalat(value: string): void;
  onTutup(): void;
};

function GantiJadwal({
  open,
  booking,
  client,
  sibuk,
  setSibuk,
  galat,
  setGalat,
  onTutup,
  onAjukanPembatalan,
  onSelesai,
}: LangkahProps & { onAjukanPembatalan?: () => void; onSelesai(hari: string, jam: string): void }) {
  const { t, bahasa } = useBahasa();
  const [opsi, setOpsi] = useState<CustomerRescheduleOptions | null>(null);
  const [dipilih, setDipilih] = useState('');
  const [memuat, setMemuat] = useState(false);
  const niat = useRef(kunci());

  useEffect(() => {
    if (!open) return;
    let aktif = true;
    setOpsi(null);
    setDipilih('');
    setMemuat(true);
    niat.current = kunci();
    client
      .rescheduleOptions(booking.id)
      .then((value) => aktif && setOpsi(value))
      .catch(async (cause) => aktif && setGalat(await bookingFailure(cause)))
      .finally(() => aktif && setMemuat(false));
    return () => {
      aktif = false;
    };
  }, [open, booking.id, client, setGalat]);

  const pilihan = (opsi?.targets ?? []).filter((target) => target.eligible !== false).slice(0, 6);
  const lewatBatas = opsi?.unavailableReason === 'RESCHEDULE_CUTOFF_PASSED';
  const target = pilihan.find((item) => item.id === dipilih);

  return (
    <Modal
      open={open}
      title={t('Ganti jadwal')}
      description={t('{kelas}. Pilih jam pengganti di studio yang sama, lalu tekan Pindah.', { kelas: booking.className })}
      onClose={onTutup}
      busy={sibuk}
      footer={
        opsi?.canRequest && pilihan.length > 0 ? (
          <Button
            size="lg"
            fullWidth
            disabled={!target}
            loading={sibuk}
            loadingLabel={t('Memindahkan…')}
            className="text-base"
            onClick={async () => {
              if (!target) return;
              setSibuk(true);
              setGalat('');
              try {
                await client.requestReschedule(
                  {
                    bookingId: booking.id,
                    targetClassSlotId: target.id,
                    reasonCode: 'PERSONAL_UNAVAILABLE',
                    expectedBookingVersion: opsi.bookingVersion,
                  },
                  niat.current,
                );
                const waktu = jadwal(target.startAt, target.timezone || booking.timezone, localeIntl(bahasa));
                onSelesai(waktu.hari, waktu.jam);
              } catch (cause) {
                setGalat(await bookingFailure(cause));
                niat.current = kunci();
              } finally {
                setSibuk(false);
              }
            }}
          >
            {target ? t('Pindah ke jadwal ini') : t('Pilih jadwal dulu')}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {galat && <PesanGalat teks={galat} />}
        {memuat && <p className="m-0 text-base text-dd-muted">{t('Mencari jadwal pengganti…')}</p>}
        {lewatBatas && (
          <div className="space-y-3">
            <p className="m-0 text-base text-dd-ink">
              {onAjukanPembatalan
                ? t('Ganti jadwal hanya bisa sampai 12 jam sebelum kelas. Bila Anda tidak bisa hadir, ajukan pembatalan.')
                : t('Ganti jadwal hanya bisa sampai 12 jam sebelum kelas. Cabang ini tidak menerima pembatalan kurang dari 12 jam sebelum kelas. Kelas tetap berjalan, dan sesi tetap terpotong bila Anda tidak hadir.')}
            </p>
            {onAjukanPembatalan && (
              <Button variant="secondary" size="lg" fullWidth onClick={onAjukanPembatalan} className="text-base">
                {t('Ajukan pembatalan')}
              </Button>
            )}
          </div>
        )}
        {opsi && !lewatBatas && pilihan.length === 0 && (
          <p className="m-0 text-base text-dd-ink">
            {t('Belum ada jadwal pengganti yang masih ada tempat untuk kelas ini. Coba lagi besok, atau booking kelas lain dari Jadwal.')}
          </p>
        )}
        {opsi?.canRequest && pilihan.length > 0 && (
          <ul className="m-0 grid list-none gap-2 p-0" aria-label={t('Jadwal pengganti')}>
            {pilihan.map((item) => {
              const waktu = jadwal(item.startAt, item.timezone || booking.timezone, localeIntl(bahasa));
              const aktif = item.id === dipilih;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={aktif}
                    onClick={() => setDipilih(item.id)}
                    className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-dd-lg border-2 px-4 py-3 text-left transition-colors motion-reduce:transition-none ${
                      aktif ? 'border-dd-forest bg-dd-success-soft' : 'border-dd-line bg-white hover:border-dd-forest'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-lg font-semibold text-dd-ink">
                        {waktu.hari}, {waktu.jam}
                      </span>
                      <span className="block text-base text-dd-muted">
                        {[item.instructor?.displayName, t('{n} tempat tersisa', { n: item.availableCapacity })].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {aktif && <Check className="size-6 shrink-0 text-dd-forest" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function AjukanPembatalan({ open, booking, client, sibuk, setSibuk, galat, setGalat, onTutup, onSelesai }: LangkahProps & { onSelesai(): void }) {
  const { t } = useBahasa();
  const [kode, setKode] = useState<KodeAlasanPembatalan | null>(null);
  const [lainnya, setLainnya] = useState('');
  const [bukti, setBukti] = useState<File | null>(null);

  useEffect(() => {
    if (open) {
      setKode(null);
      setLainnya('');
      setBukti(null);
    }
  }, [open]);

  const siap = kode !== null && (kode !== 'LAINNYA' || lainnya.trim().length >= 3) && masalahBukti(bukti) === null;

  return (
    <Modal
      open={open}
      title={t('Ajukan pembatalan')}
      description={t('{kelas}. Sudah kurang dari 12 jam sebelum kelas, jadi Manager studio yang memutuskan. Bila disetujui, sesi Anda kembali.', { kelas: booking.className })}
      onClose={onTutup}
      busy={sibuk}
      footer={
        <Button
          size="lg"
          fullWidth
          disabled={!siap}
          loading={sibuk}
          loadingLabel={t('Mengirim…')}
          className="text-base"
          onClick={async () => {
            if (!kode || !client.ajukanPembatalanSaya) return;
            setSibuk(true);
            setGalat('');
            try {
              await client.ajukanPembatalanSaya(booking.id, kode, kode === 'LAINNYA' ? lainnya.trim() : undefined, bukti);
              onSelesai();
            } catch (cause) {
              setGalat(await bookingFailure(cause));
            } finally {
              setSibuk(false);
            }
          }}
        >
          {t('Kirim pengajuan')}
        </Button>
      }
    >
      <div className="space-y-3">
        {galat && <PesanGalat teks={galat} />}
        <fieldset className="m-0 grid gap-2 border-0 p-0">
          <legend className="mb-2 text-base font-semibold text-dd-ink">{t('Alasan')}</legend>
          {ALASAN.map((item) => (
            <button
              key={item.kode}
              type="button"
              aria-pressed={kode === item.kode}
              onClick={() => setKode(item.kode)}
              className={`min-h-14 rounded-dd-lg border-2 px-4 text-left text-base font-semibold transition-colors motion-reduce:transition-none ${
                kode === item.kode ? 'border-dd-forest bg-dd-success-soft text-dd-forest' : 'border-dd-line bg-white text-dd-ink hover:border-dd-forest'
              }`}
            >
              {t(item.label)}
            </button>
          ))}
        </fieldset>
        {kode === 'LAINNYA' && (
          <label className="grid gap-1.5 text-base font-semibold text-dd-ink">
            {t('Tulis alasannya')}
            <textarea
              value={lainnya}
              onChange={(event) => setLainnya(event.target.value)}
              maxLength={200}
              rows={3}
              className="min-h-24 rounded-dd-lg border border-dd-border-interactive bg-white p-3 text-base font-normal text-dd-ink"
            />
          </label>
        )}
        <PilihBukti
          wajib={false}
          berkas={bukti}
          onChange={setBukti}
          petunjuk={t('Mis. foto surat dokter. Membantu Manager memutuskan lebih cepat.')}
        />
      </div>
    </Modal>
  );
}

function KursiTeman({ open, booking, client, sibuk, setSibuk, galat, setGalat, onTutup, onSelesai }: LangkahProps & { onSelesai(nama: string): void }) {
  const { t } = useBahasa();
  const [nama, setNama] = useState('');
  const niat = useRef(kunci());

  useEffect(() => {
    if (open) {
      setNama('');
      niat.current = kunci();
    }
  }, [open]);

  return (
    <Modal
      open={open}
      title={t('Tambah kursi teman')}
      description={t('{kelas}. Teman tidak perlu punya akun. Kursinya memakai 1 sesi paket Anda.', { kelas: booking.className })}
      onClose={onTutup}
      busy={sibuk}
      footer={
        <Button
          size="lg"
          fullWidth
          disabled={nama.trim().length < 2 || !booking.customerPackageId}
          loading={sibuk}
          loadingLabel={t('Menambahkan…')}
          className="text-base"
          onClick={async () => {
            if (!booking.customerPackageId) return;
            setSibuk(true);
            setGalat('');
            try {
              await client.create(
                {
                  classSlotId: booking.classSlotId,
                  customerPackageId: booking.customerPackageId,
                  source: 'SELF',
                  namaTeman: nama.trim(),
                },
                niat.current,
              );
              onSelesai(nama.trim());
            } catch (cause) {
              setGalat(await bookingFailure(cause));
              niat.current = kunci();
            } finally {
              setSibuk(false);
            }
          }}
        >
          {t('Tambah kursi teman')}
        </Button>
      }
    >
      <div className="space-y-3">
        {galat && <PesanGalat teks={galat} />}
        <label className="grid gap-1.5 text-base font-semibold text-dd-ink">
          {t('Nama teman')}
          <input
            value={nama}
            onChange={(event) => setNama(event.target.value)}
            maxLength={128}
            autoComplete="off"
            className="min-h-12 rounded-dd-lg border border-dd-border-interactive bg-white px-4 text-base font-normal text-dd-ink"
          />
        </label>
      </div>
    </Modal>
  );
}
