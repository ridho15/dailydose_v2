'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  browserKeuanganClient,
  keuanganFailure,
  type KeuanganClient,
  type TarifModalSesi,
} from '@/api-clients/keuangan-client';
import { Button } from '../components/actions';
import { Modal, useAppFeedback } from '../components/app-feedback';
import { DateInput, SelectInput, TextInput } from '../components/forms';
import { formatRupiah } from '../lib/formatters';
import { Feedback, Skeleton } from '../ui';
import { localeIntl, useBahasa, type Bahasa } from '../lib/bahasa';

type ModalClient = Required<
  Pick<KeuanganClient, 'daftarModalSesi' | 'simpanModalSesi' | 'hapusModalSesi'>
>;
const SEMUA = '';

const hariIni = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const tanggal = (iso: string, bahasa: Bahasa = 'id') =>
  new Intl.DateTimeFormat(localeIntl(bahasa), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

/**
 * Modal per sesi untuk menghitung laba (mulai paket yang lunas 1 November 2026): modal diakui di
 * bulan paket lunas, sesi paket x modal per sesi cabang pembelian dan tipe kelas paket, tarif yang
 * berlaku pada tanggal lunas, lalu dibekukan. Contoh pemilik: paket 20 sesi Rp4.000.000, modal
 * Rp80.000/sesi → modal Rp1.600.000, laba Rp2.400.000 (sebelum pengeluaran). Berbeda dari fee
 * instruktur, yang dibayar dari kas payroll simpanan per kelas yang di-scan QR.
 */
export function ModalSesiSection({
  branches,
  classTypes,
  canEdit,
  client = browserKeuanganClient as ModalClient,
}: {
  branches: { id: string; name: string }[];
  classTypes: { id: string; name: string }[];
  canEdit: boolean;
  client?: ModalClient;
}) {
  const { t, bahasa } = useBahasa();
  const feedback = useAppFeedback();
  const [rows, setRows] = useState<TarifModalSesi[] | null>(null);
  const [gagal, setGagal] = useState('');
  const [form, setForm] = useState(false);

  const muat = useCallback(() => {
    let batal = false;
    setGagal('');
    client
      .daftarModalSesi()
      .then((xs) => !batal && setRows(xs))
      .catch((e) => !batal && setGagal(keuanganFailure(e, t('Modal per sesi belum dapat dimuat.'))));
    return () => {
      batal = true;
    };
  }, [client]);
  useEffect(() => muat(), [muat]);

  const namaCabang = (id: string) => branches.find((b) => b.id === id)?.name ?? t('Cabang');
  const namaTipe = (id: string | null) =>
    id ? (classTypes.find((ct) => ct.id === id)?.name ?? t('Tipe kelas')) : t('Semua tipe kelas');

  // Per cabang + tipe kelas: tarif yang berlaku hari ini dan yang dijadwalkan.
  const tampil = useMemo(() => {
    if (!rows) return [];
    const hari = hariIni();
    const berlaku = new Map<string, TarifModalSesi>();
    const nanti: TarifModalSesi[] = [];
    for (const r of rows) {
      const kunci = `${r.branchId}|${r.classTypeId ?? ''}`;
      if (r.effectiveDate > hari) nanti.push(r);
      else if (!berlaku.has(kunci)) berlaku.set(kunci, r);
    }
    return [
      ...nanti.map((r) => ({ r, nanti: true })),
      ...[...berlaku.values()].map((r) => ({ r, nanti: false })),
    ].sort(
      (a, b) =>
        namaCabang(a.r.branchId).localeCompare(namaCabang(b.r.branchId), 'id') ||
        namaTipe(a.r.classTypeId).localeCompare(namaTipe(b.r.classTypeId), 'id'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, branches, classTypes]);

  const hapus = async (r: TarifModalSesi) => {
    const yakin = await feedback.confirm({
      tone: 'danger',
      title: t('Hapus modal per sesi ini?'),
      message: t('{cabang}, {tipe}: {nominal} mulai {tanggal}. Laba bulan terkait dihitung ulang memakai tarif sebelumnya.', {
        cabang: namaCabang(r.branchId),
        tipe: namaTipe(r.classTypeId),
        nominal: formatRupiah(r.modalPerSesiRp),
        tanggal: tanggal(r.effectiveDate, bahasa),
      }),
      confirmLabel: t('Hapus'),
    });
    if (!yakin) return;
    try {
      await client.hapusModalSesi(r.id);
      muat();
    } catch (e) {
      feedback.showAlert({
        tone: 'danger',
        title: t('Belum terhapus'),
        message: keuanganFailure(e, t('Modal per sesi belum dapat dihapus.')),
      });
    }
  };

  return (
    <section aria-labelledby="modal-sesi-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="modal-sesi-title" className="m-0 text-xl font-semibold">{t('Modal per sesi')}</h2>
          <p className="m-0 mt-1 max-w-[70ch] text-[15px] text-dd-muted">{t('Dipakai untuk laba bulanan: saat paket lunas, jumlah sesi paket dikali modal per sesi tipe kelas paket di cabang pembelian, memakai tarif yang berlaku pada tanggal lunas. Modal ini mengurangi laba di bulan paket lunas dan masuk ke kas payroll simpanan. Contoh: paket 20 sesi Rp4.000.000, modal Rp80.000 per sesi, maka modalnya Rp1.600.000 dan laba Rp2.400.000. Mengubah tarif di sini hanya berlaku untuk paket yang lunas sesudahnya; paket yang sudah lunas tetap memakai modal saat lunas. Sesi terpakai dan sesi hangus tidak mengubah laba. Fee instruktur diatur terpisah di detail instruktur dan dibayar dari kas payroll simpanan.')}</p>
        </div>
        {canEdit && (
          <Button onClick={() => setForm(true)} disabled={branches.length === 0}>{t('Atur modal')}</Button>
        )}
      </div>

      {gagal && <Feedback kind="error">{gagal}</Feedback>}
      {!rows && !gagal && <Skeleton label={t('Memuat modal per sesi')} />}
      {rows && tampil.length === 0 && (
        <Feedback kind="warning">{t('Belum ada modal per sesi. Sampai diatur, modal dihitung Rp0 dan laba terlihat sama dengan omzet dikurangi pengeluaran.')}</Feedback>
      )}
      {tampil.length > 0 && (
        <div className="overflow-x-auto rounded-dd-lg border border-dd-line bg-white px-5">
          <table className="w-full min-w-[560px] text-[15px]">
            <caption className="sr-only">{t('Modal per sesi per cabang dan tipe kelas')}</caption>
            <thead className="text-sm text-dd-muted">
              <tr className="border-b border-dd-line">
                <th scope={'col'} className="py-3 pr-4 text-left font-medium">{t('Cabang')}</th>
                <th scope={'col'} className="py-3 pr-4 text-left font-medium">{t('Tipe kelas')}</th>
                <th scope={'col'} className="py-3 pr-4 text-right font-medium">{t('Modal per sesi')}</th>
                <th scope={'col'} className="py-3 pr-4 text-left font-medium">{t('Berlaku')}</th>
                {canEdit && (
                  <th scope={'col'} className="py-3 text-right font-medium">
                    <span className="sr-only">{t('Aksi')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-dd-line/70">
              {tampil.map(({ r, nanti }) => (
                <tr key={r.id}>
                  <td className="py-3 pr-4">{namaCabang(r.branchId)}</td>
                  <td className="py-3 pr-4">{namaTipe(r.classTypeId)}</td>
                  <td className="py-3 pr-4 text-right font-semibold tabular-nums">
                    {formatRupiah(r.modalPerSesiRp)}
                  </td>
                  <td
                    className={`py-3 pr-4 text-sm ${nanti ? 'font-medium text-dd-warning' : 'text-dd-muted'}`}
                  >
                    {nanti
                      ? t('Mulai {tanggal}', { tanggal: tanggal(r.effectiveDate, bahasa) })
                      : t('Sejak {tanggal}', { tanggal: tanggal(r.effectiveDate, bahasa) })}
                  </td>
                  {canEdit && (
                    <td className="py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => void hapus(r)}>{t('Hapus')}</Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && (
        <FormModal
          open={form}
          branches={branches}
          classTypes={classTypes}
          client={client}
          onClose={() => setForm(false)}
          onSaved={() => {
            setForm(false);
            muat();
          }}
        />
      )}
    </section>
  );
}

function FormModal({
  open,
  branches,
  classTypes,
  client,
  onClose,
  onSaved,
}: {
  open: boolean;
  branches: { id: string; name: string }[];
  classTypes: { id: string; name: string }[];
  client: ModalClient;
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useBahasa();
  const [branchId, setBranchId] = useState('');
  const [classTypeId, setClassTypeId] = useState(SEMUA);
  const [nominal, setNominal] = useState('');
  const [mulai, setMulai] = useState(hariIni());
  const [galat, setGalat] = useState('');
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBranchId(branches[0]?.id ?? '');
    setClassTypeId(classTypes[0]?.id ?? SEMUA);
    setNominal('');
    setMulai(hariIni());
    setGalat('');
  }, [open, branches, classTypes]);

  const kirim = async (event: FormEvent) => {
    event.preventDefault();
    const angka = Number(nominal.replace(/[^\d]/g, ''));
    if (!nominal.trim() || !Number.isSafeInteger(angka)) {
      setGalat(t('Isi modal per sesi dalam rupiah.'));
      return;
    }
    setSibuk(true);
    setGalat('');
    try {
      await client.simpanModalSesi({
        branchId,
        classTypeId: classTypeId || null,
        modalPerSesiRp: angka,
        effectiveDate: mulai,
      });
      onSaved();
    } catch (e) {
      setGalat(keuanganFailure(e, t('Modal per sesi belum tersimpan. Periksa isiannya.')));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Atur modal per sesi')}
      description={t('Berlaku untuk kelas mulai tanggal yang dipilih; kelas sebelumnya tetap memakai modal lama.')}
      busy={sibuk}
      onClose={onClose}
    >
      <form className="grid gap-3" onSubmit={(e) => void kirim(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectInput
            label={t('Cabang')}
            required
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label={t('Tipe kelas')}
            value={classTypeId}
            onChange={(e) => setClassTypeId(e.target.value)}
          >
            {classTypes.map((ct) => (
              <option key={ct.id} value={ct.id}>
                {ct.name}
              </option>
            ))}
            <option value={SEMUA}>{t('Semua tipe kelas (paket umum)')}</option>
          </SelectInput>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput
            label={t('Modal per sesi (Rp)')}
            required
            inputMode="numeric"
            value={nominal}
            onChange={(e) => setNominal(e.target.value)}
            placeholder="50.000"
          />
          <DateInput
            label={t('Berlaku mulai')}
            required
            value={mulai}
            onChange={(e) => setMulai(e.target.value)}
          />
        </div>
        {galat && <Feedback kind="error">{galat}</Feedback>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={sibuk} onClick={onClose}>{t('Batal')}</Button>
          <Button type="submit" loading={sibuk} disabled={!branchId}>{t('Simpan modal')}</Button>
        </div>
      </form>
    </Modal>
  );
}
