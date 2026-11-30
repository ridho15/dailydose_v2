'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import {
  keuanganFailure,
  type BarisTransfer,
  type KeuanganClient,
  type RingkasanTransfer,
} from '@/api-clients/keuangan-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { SelectInput, TextInput } from '../../components/forms';
import { Feedback, Skeleton } from '../../ui';
import { localeIntl, useBahasa } from '../../lib/bahasa';

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;

/** Bank tujuan yang umum beserta kode SWIFT-nya; selain BCA dikirim lewat LLG. */
export const BANK_TUJUAN = [
  { nama: 'BCA', swift: 'CENAIDJA' },
  { nama: 'Mandiri', swift: 'BMRIIDJA' },
  { nama: 'BNI', swift: 'BNINIDJA' },
  { nama: 'BRI', swift: 'BRINIDJA' },
  { nama: 'CIMB Niaga', swift: 'BNIAIDJA' },
  { nama: 'Permata', swift: 'BBBAIDJA' },
  { nama: 'Danamon', swift: 'BDINIDJA' },
  { nama: 'BSI', swift: 'BSMDIDJA' },
  { nama: 'BTN', swift: 'BTANIDJA' },
  { nama: 'OCBC', swift: 'NISPIDJA' },
  { nama: 'Maybank', swift: 'IBBKIDJA' },
  { nama: 'Panin', swift: 'PINBIDJA' },
] as const;
const LAINNYA = 'LAINNYA';

const tanggal = (iso: string, locale = 'id-ID') =>
  new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

export function simpanBerkas(nama: string, base64: string) {
  const biner = atob(base64);
  const bytes = new Uint8Array(biner.length);
  for (let i = 0; i < biner.length; i++) bytes[i] = biner.charCodeAt(i);
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type ClientTransfer = Required<
  Pick<KeuanganClient, 'transferHonor' | 'unduhTransferHonor' | 'simpanRekeningInstruktur'>
>;

/**
 * Honor instruktur yang akan ditransfer, dari tanggal 1 sampai hari ini (pada tanggal 1: bulan
 * lalu penuh), dan unduhan berkas Excel Multi Payroll untuk KlikBCA Bisnis.
 */
export function TransferHonorSection({ client }: { client: ClientTransfer }) {
  const { t, bahasa } = useBahasa();
  const locale = localeIntl(bahasa);
  const [data, setData] = useState<RingkasanTransfer | null>(null);
  const [gagal, setGagal] = useState('');
  const [unduh, setUnduh] = useState<{ kind: 'status' | 'error'; text: string } | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [ubah, setUbah] = useState<BarisTransfer | null>(null);

  const muat = useCallback(() => {
    let batal = false;
    setGagal('');
    client
      .transferHonor()
      .then((hasil) => !batal && setData(hasil))
      .catch((error) => {
        if (batal) return;
        setData(null);
        setGagal(t(keuanganFailure(error, 'Honor instruktur belum dapat dihitung. Coba muat ulang.')));
      });
    return () => {
      batal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t hanya menerjemahkan pesan, tidak perlu memuat ulang
  }, [client]);

  useEffect(() => muat(), [muat]);

  const unduhBerkas = async () => {
    setSibuk(true);
    setUnduh(null);
    try {
      const berkas = await client.unduhTransferHonor();
      simpanBerkas(berkas.fileName, berkas.base64);
      setUnduh({
        kind: 'status',
        text: t('{berkas} terunduh: {n} instruktur, {total}.', {
          berkas: berkas.fileName,
          n: berkas.jumlahBaris,
          total: rp(berkas.totalRp),
        }),
      });
    } catch (error) {
      setUnduh({ kind: 'error', text: t(keuanganFailure(error, 'Berkas belum dapat dibuat.')) });
    } finally {
      setSibuk(false);
    }
  };

  const tampil =
    data?.baris.filter((b) => b.totalRp !== 0 || b.belumTerverifikasiRp > 0 || !b.rekening) ?? [];

  return (
    <section aria-labelledby="transfer-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="transfer-title" className="m-0 text-xl font-semibold">
            {t('Transfer honor instruktur')}
          </h2>
          <p className="m-0 mt-0.5 max-w-[68ch] text-[15px] text-dd-muted">
            {data ? `${t('{dari} sampai {sampai}.', { dari: tanggal(data.from, locale), sampai: tanggal(data.until, locale) })} ` : ''}
            {t('Dihitung dari tanggal 1 sampai hari ini; pada tanggal 1, bulan lalu penuh. Yang dibayar: kelas dengan presensi instruktur ditambah koreksi jam.')}
          </p>
        </div>
        <Button
          leadingIcon={<Download className="size-4" aria-hidden="true" />}
          loading={sibuk}
          disabled={!data || data.jumlahSiap === 0}
          onClick={() => void unduhBerkas()}
        >
          {t('Unduh Excel KlikBCA')}
        </Button>
      </div>

      {gagal && <Feedback kind="error">{gagal}</Feedback>}
      {unduh && <Feedback kind={unduh.kind}>{unduh.text}</Feedback>}
      {!data && !gagal && <Skeleton label={t('Menghitung honor instruktur')} />}

      {data && (
        <div className="grid gap-4">
          <div className="rounded-dd-lg border border-dd-line bg-white p-5">
            <p className="m-0 text-sm font-medium text-dd-muted">{t('Masuk berkas')}</p>
            <p className="m-0 mt-1 text-[26px] font-semibold tabular-nums text-dd-forest">
              {rp(data.siapRp)}
            </p>
            <p className="m-0 mt-0.5 text-sm text-dd-muted">{t('{n} instruktur', { n: data.jumlahSiap })}</p>
          </div>

          {data.tanpaRekening > 0 && (
            <Feedback kind="warning">
              {t('{n} instruktur berhonor belum punya rekening dan tidak masuk berkas. Tekan Isi rekening.', { n: data.tanpaRekening })}
            </Feedback>
          )}
          {data.kelasBelumTerverifikasi > 0 && (
            <Feedback kind="warning">
              {t('{n} kelas selesai belum ada presensi instruktur, jadi honornya belum dibayar. Verifikasi presensi atau catat koreksi jam dulu bila perlu.', { n: data.kelasBelumTerverifikasi })}
            </Feedback>
          )}

          {tampil.length === 0 ? (
            <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
              {t('Belum ada honor instruktur pada periode ini.')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-dd-lg border border-dd-line bg-white px-5">
              <table className="w-full min-w-[640px] text-[15px]">
                <caption className="sr-only">{t('Honor instruktur yang akan ditransfer')}</caption>
                <thead className="text-sm text-dd-muted">
                  <tr className="border-b border-dd-line">
                    <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-left font-medium">
                      {t('Instruktur')}
                    </th>
                    <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-right font-medium">
                      {t('Ditransfer')}
                    </th>
                    <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-left font-medium">
                      {t('Rekening')}
                    </th>
                    <th scope="col" /* i18n-abaikan: atribut HTML */ className="py-3 text-right font-medium">
                      <span className="sr-only">{t('Aksi')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dd-line/70">
                  {tampil.map((b) => (
                    <tr key={b.instructorId} className="align-top">
                      <th scope="row" /* i18n-abaikan: atribut HTML */ className="py-3 pr-4 text-left font-semibold">
                        {b.nama}
                        <span className="block text-sm font-normal text-dd-muted">
                          {t('{n} kelas', { n: b.kelasTerverifikasi })}
                          {b.koreksiRp !== 0 ? ` · ${t('koreksi {nominal}', { nominal: rp(b.koreksiRp) })}` : ''}
                        </span>
                        {b.kelasBelumTerverifikasi > 0 && (
                          <span className="block text-sm font-medium text-dd-warning">
                            {t('{n} kelas belum terverifikasi ({nominal})', { n: b.kelasBelumTerverifikasi, nominal: rp(b.belumTerverifikasiRp) })}
                          </span>
                        )}
                      </th>
                      <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums">
                        {rp(b.totalRp)}
                      </td>
                      <td className="py-3 pr-4">
                        {b.rekening ? (
                          <>
                            <span className="block">
                              {b.rekening.bankName} {b.rekening.accountNumber}
                            </span>
                            <span className="block text-sm text-dd-muted">
                              {t('a.n. {nama}', { nama: b.rekening.accountName })}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm font-medium text-dd-warning">{t('Belum ada')}</span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <Button size="sm" variant="secondary" onClick={() => setUbah(b)}>
                          {b.rekening ? t('Ubah') : t('Isi rekening')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <details className="rounded-dd-lg border border-dd-line bg-white p-5 text-[15px]">
            <summary className="cursor-pointer font-semibold">
              {t('Cara upload ke KlikBCA Bisnis')}
            </summary>
            <ol className="m-0 mt-3 grid gap-1.5 pl-5 text-dd-muted">
              <li>
                {t('Buka Converter Multi Transaksi, pilih Multi Payroll, Input File berkas Excel ini, Sheet Name')}{' '}
                {/* i18n-abaikan: nama sheet di berkas Excel */}
                <strong className="text-dd-ink">Data</strong>
                {t(', centang Has Column Headers, lalu Export ke .txt.')}
              </li>
              <li>{t('Buka Aplikasi Checksum, pilih berkas .txt tadi, Type Payroll.')}</li>
              <li>
                {t('Di KlikBCA Bisnis: Multi Transaksi, File Upload, Multi Payroll. Unggah berkas .txt dan berkas checksum, lalu otorisasi.')}
              </li>
            </ol>
          </details>
        </div>
      )}

      <FormRekening
        baris={ubah}
        client={client}
        onClose={() => setUbah(null)}
        onSaved={() => {
          setUbah(null);
          muat();
        }}
      />
    </section>
  );
}

function FormRekening({
  baris,
  client,
  onClose,
  onSaved,
}: {
  baris: BarisTransfer | null;
  client: ClientTransfer;
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useBahasa();
  const [bank, setBank] = useState('');
  const [bankLain, setBankLain] = useState('');
  const [swiftLain, setSwiftLain] = useState('');
  const [nomor, setNomor] = useState('');
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [galat, setGalat] = useState('');
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    if (!baris) return;
    const r = baris.rekening;
    const dikenal = BANK_TUJUAN.find((b) => b.swift === r?.swiftCode);
    setBank(r ? (dikenal?.swift ?? LAINNYA) : BANK_TUJUAN[0].swift);
    setBankLain(r && !dikenal ? r.bankName : '');
    setSwiftLain(r && !dikenal ? r.swiftCode : '');
    setNomor(r?.accountNumber ?? '');
    setNama(r?.accountName ?? baris.nama);
    setEmail(r?.email ?? '');
    setGalat('');
  }, [baris]);

  const kirim = async (event: FormEvent) => {
    event.preventDefault();
    if (!baris) return;
    const dikenal = BANK_TUJUAN.find((b) => b.swift === bank);
    setSibuk(true);
    setGalat('');
    try {
      await client.simpanRekeningInstruktur(baris.instructorId, {
        bankName: dikenal ? dikenal.nama : bankLain,
        swiftCode: dikenal ? dikenal.swift : swiftLain,
        accountNumber: nomor,
        accountName: nama,
        email: email || undefined,
      });
      onSaved();
    } catch (error) {
      setGalat(t(keuanganFailure(error, 'Rekening belum tersimpan. Periksa isiannya.')));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <Modal
      open={baris !== null}
      title={t('Rekening {nama}', { nama: baris?.nama ?? '' })}
      description={t('Rekening tujuan transfer honor. Sesama BCA langsung; bank lain lewat LLG.')}
      busy={sibuk}
      onClose={onClose}
    >
      <form className="grid gap-3" onSubmit={(e) => void kirim(e)}>
        <SelectInput label={t('Bank')} required value={bank} onChange={(e) => setBank(e.target.value)}>
          {BANK_TUJUAN.map((b) => (
            <option key={b.swift} value={b.swift}>
              {b.nama}
            </option>
          ))}
          <option value={LAINNYA}>{t('Bank lain')}</option>
        </SelectInput>
        {bank === LAINNYA && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label={t('Nama bank')}
              required
              maxLength={64}
              value={bankLain}
              onChange={(e) => setBankLain(e.target.value)}
            />
            <TextInput
              label={t('Kode SWIFT')}
              required
              maxLength={11}
              value={swiftLain}
              onChange={(e) => setSwiftLain(e.target.value.toUpperCase())}
              description={t('8 atau 11 karakter, dari bank penerima.')}
            />
          </div>
        )}
        <TextInput
          label={t('Nomor rekening')}
          required
          inputMode="numeric"
          maxLength={40}
          value={nomor}
          onChange={(e) => setNomor(e.target.value)}
          description={bank === BANK_TUJUAN[0].swift ? t('BCA: 10 digit.') : undefined}
        />
        <TextInput
          label={t('Atas nama')}
          required
          maxLength={70}
          value={nama}
          onChange={(e) => setNama(e.target.value)}
        />
        <TextInput
          label={t('Email notifikasi (opsional)')}
          type="email"
          maxLength={191}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          description={t('BCA mengirim bukti transfer berhasil ke alamat ini.')}
        />
        {galat && <Feedback kind="error">{galat}</Feedback>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={sibuk} onClick={onClose}>
            {t('Batal')}
          </Button>
          <Button type="submit" loading={sibuk}>
            {t('Simpan rekening')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
