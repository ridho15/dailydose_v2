'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileText } from 'lucide-react';
import {
  alamatBuktiHonor,
  pembayaranHonorFailure,
  type KeuanganClient,
  type StatusHonorBulan,
} from '@/api-clients/keuangan-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { SelectInput } from '../../components/forms';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { bahasaAktif, localeIntl, tr, useBahasa, type Bahasa } from '../../lib/bahasa';

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const namaBulan = (p: string, b: Bahasa = bahasaAktif()) =>
  b === 'id'
    ? `${BULAN[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`
    : new Intl.DateTimeFormat(localeIntl(b), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1, 1)),
      );
const tanggal = (iso: string, locale = 'id-ID') =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(iso));

/** Enam bulan terakhir (YYYY-MM), terbaru dulu, menurut jam Jakarta. */
export function pilihanBulan(now: number): string[] {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now).split('-').map(Number) as [number, number];
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

const hariIniWib = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);

/** Galat tanggal transfer sebelum dikirim (server memeriksa aturan yang sama). */
export function galatTanggalTransfer(tanggal: string, periode: string, hariIni: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return tr('Isi tanggal transfer sesuai mutasi rekening.');
  if (tanggal > hariIni) return tr('Tanggal transfer tidak boleh setelah hari ini. Pilih tanggal transfer yang sebenarnya.');
  if (tanggal < `${periode}-01`)
    return tr('Tanggal transfer tidak boleh sebelum 1 {bulan}. Periksa bulan honor atau tanggal transfernya.', { bulan: namaBulan(periode) });
  return '';
}

type Client = Required<Pick<KeuanganClient, 'statusPembayaranHonor' | 'catatPembayaranHonor'>>;

/**
 * Status pembayaran honor instruktur per bulan. Setelah transfer (mis. lewat berkas KlikBCA), pilih
 * instruktur yang dibayar, unggah bukti transfer, lalu simpan: statusnya menjadi "Sudah dibayar" dan
 * setiap instruktur menerima notifikasi aplikasi dan WhatsApp.
 */
export function PembayaranHonorSection({ client, now = Date.now() }: { client: Client; now?: number }) {
  const { t, bahasa } = useBahasa();
  const bulan = useMemo(() => pilihanBulan(now), [now]);
  // Bawaan bulan lalu: honor dibayar setelah bulannya selesai.
  const [periode, setPeriode] = useState(bulan[1]!);
  const [data, setData] = useState<StatusHonorBulan | null>(null);
  const [gagal, setGagal] = useState('');
  const [pesan, setPesan] = useState('');
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [buka, setBuka] = useState(false);
  const [bukti, setBukti] = useState<File | null>(null);
  const hariIni = useMemo(() => hariIniWib(now), [now]);
  const [tglTransfer, setTglTransfer] = useState(hariIni);
  const [sibuk, setSibuk] = useState(false);
  const [galatSimpan, setGalatSimpan] = useState('');

  const bisaDibayar = useCallback((d: StatusHonorBulan) => d.baris.filter((b) => b.status === 'BELUM' && b.honorRp > 0), []);

  const muat = useCallback(async () => {
    setGagal('');
    try {
      const hasil = await client.statusPembayaranHonor(periode);
      setData(hasil);
      setPilih(new Set(bisaDibayar(hasil).map((b) => b.instructorId)));
    } catch (error) {
      setData(null);
      setGagal(t(pembayaranHonorFailure(error, 'Status pembayaran honor belum dapat dimuat. Coba muat ulang.')));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t hanya menerjemahkan pesan, tidak perlu memuat ulang
  }, [client, periode, bisaDibayar]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const terpilih = data?.baris.filter((b) => pilih.has(b.instructorId) && b.status === 'BELUM') ?? [];
  const totalTerpilih = terpilih.reduce((s, b) => s + b.honorRp, 0);

  const simpan = async () => {
    if (sibuk) return;
    const galatTanggal = galatTanggalTransfer(tglTransfer, periode, hariIni);
    if (galatTanggal) {
      setGalatSimpan(galatTanggal);
      return;
    }
    if (!bukti) {
      setGalatSimpan(t('Unggah bukti transfer dulu (foto atau PDF, maksimal 8 MB).'));
      return;
    }
    setSibuk(true);
    setGalatSimpan('');
    try {
      const hasil = await client.catatPembayaranHonor({
        period: periode,
        instructorIds: terpilih.map((b) => b.instructorId),
        bukti,
        tanggalTransfer: tglTransfer,
      });
      setBuka(false);
      setBukti(null);
      setPesan(t('{n} instruktur tercatat sudah dibayar ({total}) dan sudah diberi tahu.', { n: hasil.dibayar, total: rp(hasil.totalRp) }));
      await muat();
    } catch (error) {
      setGalatSimpan(t(pembayaranHonorFailure(error, 'Pembayaran belum tercatat. Coba lagi.')));
      // Batas waktu: transfer mungkin sudah tercatat di server; muat ulang supaya statusnya terlihat.
      if (error instanceof DOMException) void muat();
    } finally {
      setSibuk(false);
    }
  };

  const ubahPilih = (id: string) =>
    setPilih((lama) => {
      const baru = new Set(lama);
      if (baru.has(id)) baru.delete(id);
      else baru.add(id);
      return baru;
    });

  return (
    <section aria-labelledby="bayar-honor-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="bayar-honor-title" className="m-0 text-xl font-semibold">
            {t('Status pembayaran honor')}
          </h2>
          <p className="m-0 mt-0.5 max-w-[68ch] text-[15px] text-dd-muted">
            {t('Setelah honor ditransfer, centang instruktur yang dibayar, unggah bukti transfer, lalu simpan. Instruktur menerima notifikasi dan statusnya menjadi Sudah dibayar.')}
          </p>
        </div>
        <SelectInput label={t('Bulan honor')} value={periode} onChange={(e) => setPeriode(e.target.value)}>
          {bulan.map((b) => (
            <option key={b} value={b}>
              {namaBulan(b, bahasa)}
            </option>
          ))}
        </SelectInput>
      </div>

      {gagal && <Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback>}
      {pesan && <Feedback kind="status" onDismiss={() => setPesan('')}>{pesan}</Feedback>}
      {data && !data.siap && (
        <Feedback kind="error">
          {t('Pencatatan pembayaran honor belum aktif di server (tabel pembayaran_honor atau pembayaran_honor_cabang belum dibuat). Hubungi pengembang untuk menjalankan SQL di docs/DEPLOY.md.')}
        </Feedback>
      )}
      {data && (data.tanpaRincian ?? 0) > 0 && (
        <Feedback kind="warning">
          {t('{n} transfer bulan ini dicatat sebelum ada rincian per cabang, jadi belum mengurangi Kas payroll simpanan dan Dana aktual. Cocokkan nominalnya secara manual dengan mutasi rekening.', { n: data.tanpaRincian ?? 0 })}
        </Feedback>
      )}

      {!data && !gagal ? (
        <Skeleton label={t('Memuat status pembayaran honor')} />
      ) : data && data.baris.length === 0 ? (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
          {t('Tidak ada honor instruktur untuk {bulan}.', { bulan: namaBulan(periode, bahasa) })}
        </p>
      ) : data ? (
        <div className="rounded-dd-lg border border-dd-line bg-white">
          <ul className="m-0 list-none divide-y divide-dd-line/70 p-0">
            {data.baris.map((b) => (
              <li key={b.instructorId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                  {b.status === 'BELUM' ? (
                    <input
                      type="checkbox"
                      className="size-5 accent-dd-forest"
                      checked={pilih.has(b.instructorId)}
                      onChange={() => ubahPilih(b.instructorId)}
                      disabled={!data.siap || b.honorRp <= 0}
                      aria-label={t('Bayar {nama}', { nama: b.nama })}
                    />
                  ) : (
                    <CheckCircle2 className="size-5 shrink-0 text-dd-forest" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block font-semibold text-dd-ink">{b.nama}</span>
                    <span className="block text-sm text-dd-muted">
                      {rp(b.honorRp)} · {b.rekening ? `${b.rekening.bankName} ****${b.rekening.akhiran}` : t('Rekening belum diisi')}
                    </span>
                  </span>
                </label>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {b.pembayaran ? (
                    <>
                      <StatusBadge tone="success">
                        {t('Sudah dibayar {nominal}', { nominal: rp(b.pembayaran.jumlahRp) })} · {tanggal(b.pembayaran.dibayarPada, localeIntl(bahasa))}
                      </StatusBadge>
                      {b.selisihRp !== 0 && (
                        <StatusBadge tone="warning">
                          {t('Honor berubah {nominal}', { nominal: `${b.selisihRp > 0 ? '+' : ''}${rp(b.selisihRp)}` })}
                        </StatusBadge>
                      )}
                      <a
                        href={alamatBuktiHonor(b.pembayaran.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 font-semibold text-dd-forest underline-offset-4 hover:underline"
                      >
                        <FileText className="size-4" aria-hidden="true" />
                        {t('Bukti')}
                      </a>
                    </>
                  ) : (
                    <StatusBadge tone="neutral">{t('Belum dibayar')}</StatusBadge>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dd-line px-5 py-3">
            <span className="text-[15px] text-dd-muted">
              {t('Sudah dibayar {dibayar} dari {total}', { dibayar: rp(data.totalDibayarRp), total: rp(data.totalHonorRp) })}
            </span>
            <Button
              disabled={!data.siap || terpilih.length === 0}
              onClick={() => {
                setGalatSimpan('');
                setTglTransfer(hariIni);
                setBuka(true);
              }}
            >
              {t('Catat transfer ({n})', { n: terpilih.length })}
            </Button>
          </div>
        </div>
      ) : null}

      <Modal
        open={buka}
        onClose={() => {
          if (!sibuk) setBuka(false);
        }}
        busy={sibuk}
        title={t('Catat transfer honor {bulan}', { bulan: namaBulan(periode, bahasa) })}
        description={t('{n} instruktur, total {total}. Nominal mengikuti hitungan sistem dan mengurangi Kas payroll simpanan serta Dana aktual cabang pada bulan tanggal transfer.', { n: terpilih.length, total: rp(totalTerpilih) })}
      >
        <div className="flex flex-col gap-4">
          <label className="text-sm font-medium text-dd-ink">
            {t('Tanggal transfer (wajib, sesuai mutasi rekening)')}
            <input
              type="date"
              required
              aria-required="true"
              min={`${periode}-01`}
              max={hariIni}
              value={tglTransfer}
              disabled={sibuk}
              onChange={(e) => setTglTransfer(e.target.value)}
              className="mt-1 block min-h-11 w-full rounded-dd-md border border-dd-border-interactive bg-white px-3 text-[15px]"
            />
          </label>
          <label className="text-sm font-medium text-dd-ink">
            {t('Bukti transfer (foto atau PDF, wajib)')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              aria-required="true"
              disabled={sibuk}
              className="mt-1 block min-h-11 w-full text-[15px]"
              onChange={(e) => setBukti(e.target.files?.[0] ?? null)}
            />
          </label>
          <ul className="m-0 max-h-48 list-none space-y-1 overflow-y-auto p-0 text-sm text-dd-muted">
            {terpilih.map((b) => (
              <li key={b.instructorId} className="flex justify-between gap-3">
                <span>{b.nama}</span>
                <span className="tabular-nums">{rp(b.honorRp)}</span>
              </li>
            ))}
          </ul>
          {galatSimpan && <Feedback kind="error" onDismiss={() => setGalatSimpan('')}>{galatSimpan}</Feedback>}
          <div className="flex justify-end gap-3">
            <Button variant="ghost" disabled={sibuk} onClick={() => setBuka(false)}>
              {t('Batal')}
            </Button>
            <Button loading={sibuk} onClick={() => void simpan()}>
              {t('Simpan dan beri tahu instruktur')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
