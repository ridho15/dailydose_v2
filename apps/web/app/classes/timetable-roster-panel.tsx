'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import {
  bookingFailure,
  type BookingClient,
  type BookingCustomer,
  type CustomerBookingRecord,
  type CustomerPackageBalance,
} from '@/api-clients/booking-client';
import type { ClassSlot } from '@/api-clients/class-slot-client';
import { paketBerlakuDiCabang } from '@/api-clients/ledger-client';
import { formatBranchTime } from '@/lib/class-time';
import { Button } from '../components/actions';
import { Feedback } from '../ui';
import { HapusPresensiInstruktur } from './koreksi-presensi-instruktur';
import { BatalkanPeserta, type BatalClient } from './batalkan-peserta';
import { bahasaAktif, localeIntl, terjemahkan, tr, useBahasa, type Bahasa } from '../lib/bahasa';

type RosterClient = Pick<BookingClient, 'list'> &
  Partial<Pick<BookingClient, 'searchRosterCandidates' | 'create'> & BatalClient>;

/** Calon peserta hasil pencarian beserta paket yang akan dipakai, bila ada. */
export interface Calon {
  customer: BookingCustomer;
  paket: CustomerPackageBalance | null;
  /** Alasan tidak bisa ditambahkan; null bila bisa. */
  kendala: string | null;
  /** Member sudah di kelas ini; yang ditambahkan adalah kursi untuk temannya (paket bawa teman). */
  teman?: boolean;
}

/** Pencarian baru dikirim setelah dua huruf dan jeda singkat, agar tidak memanggil server per ketukan. */
const MIN_HURUF = 2;
const JEDA_CARI_MS = 300;

/**
 * Menentukan paket yang dipakai untuk memasukkan seseorang ke kelas ini.
 *
 * Paket harus aktif, untuk tipe kelas yang sama, masih punya sesi, dan masih berlaku pada saat
 * kelas dimulai, bukan sekadar hari ini: paket yang habis besok tidak boleh dipakai untuk kelas
 * minggu depan. Bila ada beberapa, yang paling cepat berakhir dipakai lebih dulu supaya sesinya
 * tidak hangus percuma.
 */
export function pilihCalon(
  customer: BookingCustomer,
  packages: readonly CustomerPackageBalance[],
  slot: Pick<ClassSlot, 'classTypeId' | 'startAt'> & { branchId?: string },
  timeZone: string,
): Calon {
  const milik = packages.filter(
    (item) =>
      (item.customerUserId ?? item.customer?.id) === customer.id ||
      item.sharedWithUserIds?.includes(customer.id),
  );
  const cocokTipeSemua = milik.filter(
    (item) => !item.classTypeId || item.classTypeId === slot.classTypeId,
  );
  // Paket harus berlaku di cabang kelas ini (cabang paket atau cabang tempat dibeli).
  const cocokTipe = cocokTipeSemua.filter(
    (item) => !slot.branchId || paketBerlakuDiCabang(item, slot.branchId),
  );
  const layak = cocokTipe
    .filter(
      (item) =>
        item.status === 'ACTIVE' &&
        item.available > 0 &&
        new Date(item.expiryAt).getTime() > slot.startAt.getTime(),
    )
    .sort((a, b) => new Date(a.expiryAt).getTime() - new Date(b.expiryAt).getTime());

  if (layak[0]) return { customer, paket: layak[0], kendala: null };

  const terakhir = [...cocokTipe].sort(
    (a, b) => new Date(b.expiryAt).getTime() - new Date(a.expiryAt).getTime(),
  )[0];
  if (terakhir && new Date(terakhir.expiryAt).getTime() <= slot.startAt.getTime()) {
    return {
      customer,
      paket: null,
      kendala: tr('Paket habis {tanggal}', { tanggal: tanggalPendek(new Date(terakhir.expiryAt), timeZone) }),
    };
  }
  if (terakhir && terakhir.available <= 0) {
    return { customer, paket: null, kendala: tr('Sesi paket sudah habis') };
  }
  if (cocokTipeSemua.length > cocokTipe.length)
    return { customer, paket: null, kendala: tr('Paketnya berlaku di cabang lain') };
  return { customer, paket: null, kendala: tr('Belum punya paket untuk kelas ini') };
}

/**
 * Calon hasil pencarian. Member yang belum di kelas memakai paket terbaiknya. Member yang sudah di
 * kelas hanya muncul lagi bila punya paket "bawa teman" yang masih punya jatah kursi teman di kelas
 * ini; selain itu ia tidak ditampilkan (satu member satu kursi).
 */
export function calonUntuk(
  customer: BookingCustomer,
  packages: readonly CustomerPackageBalance[],
  slot: Pick<ClassSlot, 'classTypeId' | 'startAt' | 'timezone'> & { branchId?: string },
  kursiMember: ReadonlyMap<string, number>,
): Calon | null {
  const kursi = kursiMember.get(customer.id) ?? 0;
  if (kursi === 0) return pilihCalon(customer, packages, slot, slot.timezone);
  const paketTeman = packages.filter((item) => {
    const bawaTemanMaks = item.maksTeman ?? 0;
    const maks = item.isShareable && bawaTemanMaks < 1 ? 1 : bawaTemanMaks;
    return maks >= kursi;
  });
  if (!paketTeman.length) return null;
  const calon = pilihCalon(customer, paketTeman, slot, slot.timezone);
  return calon.paket ? { ...calon, teman: true } : null;
}

export function TimetableRosterPanel({
  slot,
  classTypeName,
  instructorName,
  studioName,
  client,
  canAdd,
  canRemove,
  canManageClass,
  canVerifyInstructor = false,
  onVerifyInstructor,
  onRemoveInstructor,
  onManage,
  onChanged,
  dalamLaci = false,
}: {
  slot: ClassSlot;
  classTypeName: string;
  instructorName: string;
  studioName?: string;
  client: RosterClient;
  canAdd: boolean;
  canRemove: boolean;
  canManageClass: boolean;
  canVerifyInstructor?: boolean;
  onVerifyInstructor?(notes?: string): Promise<void>;
  /** Hanya diisi untuk Super Owner. Mengembalikan true bila presensi terhapus. */
  onRemoveInstructor?(alasan: string): Promise<boolean>;
  onManage(): void;
  /** Dipanggil setelah peserta bertambah atau berkurang, agar angka keterisian ikut berubah. */
  onChanged(): void;
  /** Di dalam laci samping: judul dan waktu sudah ada di kepala laci, jadi tidak diulang. */
  dalamLaci?: boolean;
}) {
  const { t, bahasa } = useBahasa();
  const [peserta, setPeserta] = useState<CustomerBookingRecord[]>([]);
  const [failure, setFailure] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifyingInstructor, setVerifyingInstructor] = useState(false);

  const handleVerifyInstructor = async () => {
    if (!onVerifyInstructor) return;
    setVerifyingInstructor(true);
    setFailure('');
    try {
      await onVerifyInstructor();
      onChanged();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : t('Gagal mencatat presensi instruktur.'));
    } finally {
      setVerifyingInstructor(false);
    }
  };
  const muatPeserta = useCallback(async () => {
    const page = await client.list({ classSlotId: slot.id, branchId: slot.branchId, limit: 50 });
    setPeserta(page.items.filter((b) => b.status !== 'CANCELLED'));
  }, [client, slot.id]);

  useEffect(() => {
    let batal = false;
    setLoading(true);
    setFailure('');
    client
      .list({ classSlotId: slot.id, limit: 50 })
      .then((page) => {
        if (!batal) setPeserta(page.items.filter((b) => b.status !== 'CANCELLED'));
      })
      .catch(async (error) => {
        if (!batal) setFailure(await bookingFailure(error));
      })
      .finally(() => {
        if (!batal) setLoading(false);
      });
    return () => {
      batal = true;
    };
  }, [client, slot.id]);

  /** Jumlah kursi yang sudah dipakai tiap member di kelas ini (termasuk kursi temannya). */
  const kursiMember = useMemo(() => {
    const peta = new Map<string, number>();
    for (const item of peserta) peta.set(item.customerUserId, (peta.get(item.customerUserId) ?? 0) + 1);
    return peta;
  }, [peserta]);

  const penuh = slot.bookedCount >= slot.capacity;

  const waktu = waktuKelas(slot, bahasa);

  const Wadah = dalamLaci ? 'div' : 'aside';
  return (
    <Wadah
      aria-labelledby={dalamLaci ? undefined : 'tt-roster'}
      className={
        dalamLaci
          ? 'min-w-0'
          : 'min-w-0 rounded-dd-md border border-dd-border-interactive bg-white p-5'
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {!dalamLaci && (
            <>
              <h2 id="tt-roster" className="m-0 text-xl font-semibold text-dd-ink">
                {classTypeName}
              </h2>
              <p className="m-0 mt-0.5 text-base text-dd-ink">{waktu}</p>
            </>
          )}
          <p className="m-0 mt-1 text-[15px] text-dd-muted">
            {[studioName, instructorName, t('{booked} dari {capacity} terisi', { booked: slot.bookedCount, capacity: slot.capacity })]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-dd-muted">{t('Status instruktur:')}</span>
            {slot.instructorAttendance?.checkedInAt ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-dd-success-soft px-2.5 py-0.5 text-xs font-semibold text-dd-forest"
                title={t('Metode: {metode}', { metode: slot.instructorAttendance.method === 'QR_SCAN' ? t('Scan QR') : t('Verifikasi Manual') })}
              >
                <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                <span>
                  {t('Hadir pk {jam} ({metode})', {
                    jam: formatBranchTime(new Date(slot.instructorAttendance.checkedInAt), slot.timezone),
                    metode: slot.instructorAttendance.method === 'QR_SCAN' ? t('scan QR') : t('manual'),
                  })}
                </span>
              </span>
            ) : (
              <div className="inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-dd-surface-sunken px-2 py-0.5 text-xs font-medium text-dd-muted">
                  <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  {t('Belum check-in')}
                </span>
                {canVerifyInstructor && onVerifyInstructor && slot.status !== 'CANCELLED' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-[32px] px-2.5 py-1 text-xs font-medium"
                    disabled={verifyingInstructor}
                    onClick={handleVerifyInstructor}
                  >
                    {verifyingInstructor ? t('Memverifikasi...') : t('Tandai hadir')}
                  </Button>
                )}
              </div>
            )}
            {slot.instructorAttendance?.checkedInAt && onRemoveInstructor && (
              <HapusPresensiInstruktur onHapus={onRemoveInstructor} />
            )}
          </div>
        </div>
        {canManageClass && (
          <Button variant="secondary" onClick={onManage}>
            {t('Atur kelas')}
          </Button>
        )}
      </div>

      {failure && (
        <div className="mt-4">
          <Feedback kind="error">{t(failure)}</Feedback>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-start gap-7">
        {slot.status === 'DRAFT' && (
          <div className="min-w-0 flex-[1_1_320px] rounded-dd-sm border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
            <p className="font-semibold text-amber-950">{t('Kelas masih berstatus Draf')}</p>
            <p className="mt-1 text-xs text-amber-800 leading-relaxed">
              {t('Publikasikan kelas melalui menu')} <strong>{t('Atur kelas')}</strong>{' '}
              {t('terlebih dahulu agar dapat menambahkan member ke dalam roster.')}
            </p>
          </div>
        )}
        {slot.status === 'CANCELLED' && (
          <div className="min-w-0 flex-[1_1_320px] rounded-dd-sm border border-red-200 bg-red-50/70 p-4 text-sm text-red-900">
            <p className="font-semibold text-red-950">{t('Kelas telah dibatalkan')}</p>
            <p className="mt-1 text-xs text-red-800 leading-relaxed">
              {t('Tidak dapat menambahkan member pada kelas yang sudah dibatalkan.')}
            </p>
          </div>
        )}
        {canAdd && (
          <div className="min-w-0 flex-[1_1_320px]">
            <TambahPeserta
              slot={slot}
              client={client}
              kursiMember={kursiMember}
              disabled={loading || penuh}
              onAdded={async () => {
                await muatPeserta();
                onChanged();
              }}
            />
          </div>
        )}

        <div className="min-w-0 flex-[1_1_320px]">
          <h3 className="m-0 mb-2.5 font-sans text-base font-bold text-dd-ink">
            {t('Peserta terdaftar')}
          </h3>
          {loading ? (
            <p className="m-0 text-[15px] text-dd-muted">{t('Memuat peserta…')}</p>
          ) : peserta.length === 0 ? (
            <p className="m-0 text-[15px] text-dd-muted">
              {t('Belum ada peserta. Kelas ini masih bisa diseret ke jam lain.')}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('Peserta terdaftar')}>
              {peserta.map((booking) => (
                <li
                  key={booking.id}
                  className="flex items-center justify-between gap-2.5 border-b border-dd-line/60 pb-2"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="block text-base text-dd-ink">
                        {booking.kursiTeman
                          ? booking.namaTeman || t('Teman dari {nama}', { nama: booking.customer?.displayName ?? t('member') })
                          : (booking.customer?.displayName ?? t('Member'))}
                      </span>
                      {booking.status === 'ATTENDED' && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                          {t('Hadir')}
                        </span>
                      )}
                    </span>
                    {booking.kursiTeman && booking.namaTeman && (
                      <span className="block text-sm text-dd-muted">
                        {t('Teman dari {nama}', { nama: booking.customer?.displayName ?? t('member') })}
                      </span>
                    )}
                    {booking.sessionBalance && (
                      <span className="block text-sm text-dd-muted">
                        {t('Sisa {n} sesi', { n: booking.sessionBalance.available })}
                        {(booking as any).package?.owner &&
                          (booking as any).package.owner.id !== booking.customerUserId && (
                            <span className="block text-xs text-dd-forest">
                              {t('Paket {paket} (milik {pemilik})', {
                                paket: (booking as any).package.name,
                                pemilik: (booking as any).package.owner.displayName,
                              })}
                            </span>
                          )}
                      </span>
                    )}
                  </span>
                  {canRemove && (
                    <BatalkanPeserta
                      booking={booking}
                      kelasMulai={slot.startAt}
                      client={client}
                      onBerubah={() => {
                        void muatPeserta();
                        onChanged();
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {canRemove && (
            <p className="m-0 mt-3 text-sm text-dd-muted">
              {t('Tombol X membatalkan booking setelah konfirmasi. Lebih dari 12 jam sebelum kelas langsung batal dan sesinya utuh; kurang dari itu perlu persetujuan Manager atau Owner.')}
            </p>
          )}
        </div>
      </div>
    </Wadah>
  );
}

/**
 * Pencarian member untuk dimasukkan ke satu kelas: ketik nama/WA, lalu satu klik "Tambah". Paket
 * dipilih otomatis (lihat `pilihCalon`). Dipakai di laci timetable dan di kartu kelas Hari ini.
 */
export function TambahPeserta({
  slot,
  client,
  kursiMember,
  disabled = false,
  onAdded,
  inputId = 'tt-add',
  label = 'Tambah member ke kelas ini',
  autoFocus = false,
}: {
  slot: ClassSlot;
  client: Partial<Pick<BookingClient, 'searchRosterCandidates' | 'create'>>;
  kursiMember: ReadonlyMap<string, number>;
  disabled?: boolean;
  onAdded(): void | Promise<void>;
  inputId?: string;
  label?: string;
  autoFocus?: boolean;
}) {
  const { t } = useBahasa();
  const [query, setQuery] = useState('');
  const [hasil, setHasil] = useState<Calon[]>([]);
  const [mencari, setMencari] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const intentKeys = useRef(new Map<string, string>());

  /** Satu kunci per niat, supaya klik ganda tidak membuat dua booking. */
  const kunciNiat = (niat: string) => {
    const ada = intentKeys.current.get(niat);
    if (ada) return ada;
    const baru = crypto.randomUUID();
    intentKeys.current.set(niat, baru);
    return baru;
  };

  useEffect(() => {
    setQuery('');
  }, [slot.id]);

  useEffect(() => {
    const kata = query.trim();
    if (!client.searchRosterCandidates || kata.length < MIN_HURUF) {
      setHasil([]);
      setMencari(false);
      return;
    }
    let batal = false;
    setMencari(true);
    const timer = window.setTimeout(() => {
      client.searchRosterCandidates!(slot.branchId, kata)
        .then(({ customers, packages }) => {
          if (batal) return;
          setHasil(
            customers
              .map((customer) => calonUntuk(customer, packages, slot, kursiMember))
              .filter((calon): calon is Calon => calon !== null)
              .sort((a, b) => Number(Boolean(a.kendala)) - Number(Boolean(b.kendala))),
          );
        })
        .catch(async (error) => {
          if (!batal) setFailure(await bookingFailure(error));
        })
        .finally(() => {
          if (!batal) setMencari(false);
        });
    }, JEDA_CARI_MS);
    return () => {
      batal = true;
      window.clearTimeout(timer);
    };
  }, [client, query, slot, kursiMember]);

  const tambah = async (calon: Calon) => {
    if (!calon.paket || !client.create) return;
    const niat = `tambah:${calon.customer.id}:${calon.teman ? 'teman' : 'member'}`;
    setBusyId(calon.customer.id);
    setFailure('');
    try {
      await client.create(
        {
          classSlotId: slot.id,
          customerPackageId: calon.paket.id,
          customerUserId: calon.customer.id,
          source: 'ADMIN_ASSISTED',
        },
        kunciNiat(niat),
      );
      intentKeys.current.delete(niat);
      setQuery('');
      await onAdded();
    } catch (error) {
      setFailure(await bookingFailure(error));
    } finally {
      setBusyId(null);
    }
  };

  const penuh = slot.bookedCount >= slot.capacity;
  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-2 block text-[15px] font-bold text-dd-ink">
        {t(label)}
      </label>
      <div
        className={`flex h-12 items-center gap-2.5 border border-dd-border-interactive bg-white px-3 focus-within:border-dd-forest ${
          hasil.length ? 'rounded-t-dd-sm' : 'rounded-dd-sm'
        }`}
      >
        <Search className="size-[18px] shrink-0 text-dd-muted" aria-hidden="true" />
        <input
          id={inputId}
          type="search"
          value={query}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={penuh ? t('Kelas sudah penuh') : t('Ketik nama atau nomor WhatsApp')}
          className="h-full min-w-0 flex-1 border-0 bg-transparent text-base text-dd-ink outline-none placeholder:text-dd-muted"
        />
      </div>
      {hasil.length > 0 && (
        <ul
          aria-label={t('Hasil pencarian member')}
          className="m-0 list-none overflow-hidden rounded-b-dd-sm border border-t-0 border-dd-border-interactive p-0"
        >
          {hasil.map((calon, index) => (
            <li
              key={`${calon.customer.id}:${calon.teman ? 'teman' : 'member'}`}
              className={index > 0 ? 'border-t border-dd-line/60' : undefined}
            >
              {calon.kendala ? (
                <div className="flex min-h-14 items-center justify-between gap-2.5 p-3">
                  <span className="min-w-0">
                    <span className="block text-base font-bold text-dd-muted">
                      {calon.customer.displayName}
                    </span>
                    <span className="block text-sm text-dd-danger">{t(calon.kendala)}</span>
                  </span>
                  <span className="shrink-0 text-sm text-dd-muted">{t('Perlu paket')}</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void tambah(calon)}
                  className="flex min-h-14 w-full items-center justify-between gap-2.5 border-0 bg-dd-success-soft p-3 text-left transition hover:bg-dd-success-soft/70 disabled:opacity-60"
                >
                  <span className="min-w-0">
                    <span className="block text-base font-bold text-dd-ink">
                      {calon.teman
                        ? t('Teman dari {nama}', { nama: calon.customer.displayName })
                        : calon.customer.displayName}
                    </span>
                    <span className="block text-sm text-dd-forest">
                      {calon.teman ? `${t('Kursi teman')} · ` : ''}
                      {calon.paket?.packageName ?? calon.paket?.name ?? t('Paket aktif')} ·{' '}
                      {t('sisa {n}', { n: calon.paket?.available ?? 0 })}
                      {calon.paket?.customer?.id &&
                        calon.paket.customer.id !== calon.customer.id && (
                          <span className="block text-xs font-semibold text-dd-forest/80">
                            {t('Milik {nama} (Paket Bersama)', { nama: calon.paket.customer.displayName })}
                          </span>
                        )}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-[6px] bg-dd-forest px-3 py-1.5 text-sm font-bold text-white">
                    {busyId === calon.customer.id
                      ? t('Menambah…')
                      : calon.teman
                        ? t('Tambah teman')
                        : t('Tambah')}
                  </span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {failure && (
        <div className="mt-2">
          <Feedback kind="error">{t(failure)}</Feedback>
        </div>
      )}
      {mencari && <p className="m-0 mt-2 text-sm text-dd-muted">{t('Mencari…')}</p>}
      {query.trim().length >= MIN_HURUF && hasil.length === 0 && !disabled && !mencari && (
        <p className="m-0 mt-2 text-sm text-dd-muted">
          {t('Tidak ada member aktif bernama “{nama}” yang belum terdaftar di kelas ini. Coba nomor WhatsApp atau email-nya.', { nama: query.trim() })}
        </p>
      )}
      <p className="m-0 mt-2 text-sm text-dd-muted">
        {t('Satu klik langsung masuk daftar peserta. Sesi baru terpotong saat kelas selesai dan member hadir.')}
      </p>
    </div>
  );
}

/** Hari, tanggal, dan jam kelas menurut zona waktu cabang; dipakai juga sebagai keterangan laci. */
export function waktuKelas(slot: Pick<ClassSlot, 'startAt' | 'endAt' | 'timezone'>, bahasa: Bahasa = bahasaAktif()) {
  return terjemahkan(bahasa, '{tanggal} · {mulai} sampai {selesai}', {
    tanggal: tanggalPanjang(slot.startAt, slot.timezone, bahasa),
    mulai: formatBranchTime(slot.startAt, slot.timezone),
    selesai: formatBranchTime(slot.endAt, slot.timezone),
  });
}

function tanggalPanjang(value: Date, timeZone: string, bahasa: Bahasa) {
  return new Intl.DateTimeFormat(localeIntl(bahasa), {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(value);
}

function tanggalPendek(value: Date, timeZone: string) {
  return new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(value);
}
