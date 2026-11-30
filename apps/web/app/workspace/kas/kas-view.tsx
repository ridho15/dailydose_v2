'use client';

import { useCallback, useContext, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  alamatNota,
  browserKeuanganClient,
  keuanganFailure,
  type JurnalKas,
  type KeuanganClient,
  type OwnerSingkat,
} from '@/api-clients/keuangan-client';
import { KATEGORI_PENGELUARAN, kategoriPengeluaranUntuk, labelKategori } from '../../lib/kategori-pengeluaran';
import { useSessionContext } from '../../session-context';
import { Feedback, Skeleton } from '../../ui';
import { Modal, useOptionalAppFeedback } from '../../components/app-feedback';
import { Button } from '../../components/actions';
import { Pagination } from '../../components/admin/admin-ui';
import { ADMIN_PAGE_SIZE } from '../../lib/pagination';
import { tigaBulan } from '../owner-home';
import { SettlementOwnerSection } from './settlement-owner';
import { TransferHonorSection } from './transfer-honor';
import { PembayaranHonorSection } from './pembayaran-honor';

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;

function hariIniJakarta(now: number) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(now));
}

function tanggalPendek(iso: string) {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
}

function namaBulan(period: string) {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y!, m! - 1, 1)));
}

/** Nominal yang diketik staf: "450.000", "Rp 450000", atau "450000" menjadi 450000. */
export function bacaNominal(teks: string): number | null {
  const angka = teks.replace(/[^\d]/g, '');
  if (!angka) return null;
  const nilai = Number(angka);
  return Number.isSafeInteger(nilai) && nilai > 0 ? nilai : null;
}

export function FormPengeluaran({
  client,
  branchId,
  branchName,
  now,
  onSaved,
}: {
  client: KeuanganClient;
  branchId: string;
  branchName: string;
  now: number;
  onSaved(): void;
}) {
  const hariIni = hariIniJakarta(now);
  const [tanggal, setTanggal] = useState(hariIni);
  const [kategori, setKategori] = useState<string>(KATEGORI_PENGELUARAN[0].code);
  const [keterangan, setKeterangan] = useState('');
  const [nominal, setNominal] = useState('');
  // Kosong: dibayar dari kas cabang. Berisi id Super Owner: uang pribadinya, diganti saat settlement.
  const [dibayarOleh, setDibayarOleh] = useState('');
  // Nota wajib (foto atau PDF, maks 8 MB). `kunciNota` mengosongkan pemilih berkas setelah tersimpan.
  const [nota, setNota] = useState<File | null>(null);
  const [kunciNota, setKunciNota] = useState(0);
  const [owners, setOwners] = useState<OwnerSingkat[]>([]);
  const context = useSessionContext();
  const session = context?.session;
  const bisaOwnerSettlement = Boolean(
    Boolean(Array.isArray(session?.roles) && session.roles.includes('SUPER_OWNER')) ||
    context?.hasCapability?.('finance:manage') ||
    context?.hasCapability?.('owner-settlement:manage')
  );
  const pilihanKategori = kategoriPengeluaranUntuk(Boolean(context?.hasCapability?.('finance:read')));
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    let batal = false;
    client
      .daftarOwner?.()
      .then((daftar) => !batal && setOwners(daftar))
      .catch(() => !batal && setOwners([]));
    return () => {
      batal = true;
    };
  }, [client]);
  const [pesan, setPesan] = useState<{ kind: 'status' | 'error'; text: string } | null>(null);

  const amountRp = bacaNominal(nominal);
  const notaTerlaluBesar = Boolean(nota && nota.size > 8_000_000);
  const siap = Boolean(tanggal && tanggal <= hariIni && keterangan.trim() && amountRp && nota && !notaTerlaluBesar);

  const simpan = async (event: FormEvent) => {
    event.preventDefault();
    if (!siap || !amountRp || !nota) return;
    setSibuk(true);
    setPesan(null);
    try {
      await client.catatPengeluaran({
        branchId,
        incurredOn: tanggal,
        categoryCode: kategori,
        description: keterangan.trim(),
        amountRp,
        ...(dibayarOleh ? { dibayarOlehId: dibayarOleh } : {}),
        nota,
      });
      const pembayar = owners.find((o) => o.id === dibayarOleh)?.nama;
      setPesan({
        kind: 'status',
        text: `${labelKategori(kategori)} ${rp(amountRp)} tercatat untuk ${branchName}${pembayar ? `, dibayar ${pembayar} (diganti saat settlement)` : ''
          }.`,
      });
      setKeterangan('');
      setNominal('');
      setDibayarOleh('');
      setNota(null);
      setKunciNota((k) => k + 1);
      onSaved();
    } catch (error) {
      setPesan({
        kind: 'error',
        text: keuanganFailure(error, 'Pengeluaran belum tersimpan. Coba lagi.'),
      });
    } finally {
      setSibuk(false);
    }
  };

  const kontrol =
    'mt-1 block min-h-11 w-full rounded-dd-lg border border-dd-border-interactive bg-white px-3 text-[15px] text-dd-ink';

  return (
    <form
      onSubmit={simpan}
      aria-labelledby="form-pengeluaran-title"
      className="space-y-4 rounded-dd-lg border border-dd-line bg-white p-5"
    >
      <div>
        <h2 id="form-pengeluaran-title" className="m-0 text-lg font-semibold">
          Catat pengeluaran
        </h2>
        <p className="m-0 mt-0.5 text-sm text-dd-muted">
          Untuk {branchName}. Salah ketik nominal? Anda memiliki jendela toleransi 15 menit untuk mengoreksi atau membatalkan langsung pengeluaran yang baru dicatat.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-dd-ink">
          Tanggal
          <input
            type="date"
            value={tanggal}
            max={hariIni}
            onChange={(e) => setTanggal(e.target.value)}
            className={kontrol}
            required
          />
        </label>
        <label className="text-sm font-medium text-dd-ink">
          Kategori
          <select
            value={kategori}
            onChange={(e) => setKategori(e.target.value)}
            className={kontrol}
          >
            {pilihanKategori.map((k) => (
              <option key={k.code} value={k.code}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-dd-ink sm:col-span-2">
          Keterangan
          <input
            type="text"
            value={keterangan}
            maxLength={500}
            placeholder="Contoh: handuk 10 pcs, toko Sumber Rejeki"
            onChange={(e) => setKeterangan(e.target.value)}
            className={kontrol}
            required
          />
        </label>
        <label className="text-sm font-medium text-dd-ink">
          Nominal (Rp)
          <input
            type="text"
            inputMode="numeric"
            value={nominal}
            placeholder="450.000"
            onChange={(e) => setNominal(e.target.value)}
            className={kontrol}
            required
          />
        </label>
        <div className="text-sm font-medium text-dd-ink sm:col-span-2">
          <label htmlFor="nota-pengeluaran">
            Foto nota <span className="text-dd-danger">(wajib)</span>
          </label>
          <input
            key={kunciNota}
            id="nota-pengeluaran"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-required="true"
            aria-describedby="nota-pengeluaran-hint"
            aria-invalid={notaTerlaluBesar || undefined}
            onChange={(e) => setNota(e.target.files?.[0] ?? null)}
            className="mt-1 block min-h-11 w-full rounded-dd-lg border border-dd-border-interactive bg-white px-3 py-2 text-[15px] text-dd-ink file:mr-3 file:min-h-9 file:rounded-dd-md file:border-0 file:bg-dd-forest/10 file:px-3 file:font-semibold file:text-dd-forest"
          />
          <span
            id="nota-pengeluaran-hint"
            className={`mt-1 block text-xs ${notaTerlaluBesar ? 'font-semibold text-dd-danger' : 'text-dd-muted'}`}
          >
            {notaTerlaluBesar
              ? 'Ukuran nota lebih dari 8 MB. Foto ulang dengan resolusi lebih kecil.'
              : 'Foto nota atau struk (JPG, PNG, WEBP) atau PDF, maksimal 8 MB. Bisa langsung dari kamera HP.'}
          </span>
        </div>
        {owners.length > 0 && (
          <label className="text-sm font-medium text-dd-ink">
            Dibayar oleh
            <select
              value={dibayarOleh}
              onChange={(e) => setDibayarOleh(e.target.value)}
              className={kontrol}
            >
              <option value="">Kas cabang</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nama} (uang pribadi, diganti)
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex items-end">
          <button
            type="submit"
            disabled={!siap || sibuk}
            className="min-h-11 w-full rounded-dd-lg bg-dd-forest px-5 text-[15px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sibuk ? 'Menyimpan…' : 'Simpan pengeluaran'}
          </button>
        </div>
      </div>
      {pesan && <Feedback kind={pesan.kind} onDismiss={() => setPesan(null)}>{pesan.text}</Feedback>}
    </form>
  );
}

/**
 * Jurnal kas cabang: uang masuk dari paket yang lunas, uang keluar dari pengeluaran yang dicatat
 * staf. Admin mencatat pembelian barang di sini; Owner membaca jurnal tiap cabang.
 */
export function KasView({
  client = browserKeuanganClient,
  now = Date.now(),
}: {
  client?: KeuanganClient;
  now?: number;
}) {
  const context = useSessionContext();
  const branch = context?.activeBranch;
  const branchId = context?.activeBranchId || undefined;
  const bisaCatat = Boolean(
    context?.hasCapability?.('expense:create') || context?.hasCapability?.('finance:manage'),
  );
  const bulan = useMemo(() => tigaBulan(now), [now]);
  const [periode, setPeriode] = useState(bulan[0]!);
  const [jurnal, setJurnal] = useState<JurnalKas | null>(null);
  const [gagal, setGagal] = useState('');
  const [page, setPage] = useState(1);
  const feedback = useOptionalAppFeedback();
  const [koreksi, setKoreksi] = useState<{
    id: string;
    costId: string;
    nominal: string;
    keterangan: string;
    kategori: string;
  } | null>(null);
  const [koreksiSibuk, setKoreksiSibuk] = useState(false);
  const [koreksiGalat, setKoreksiGalat] = useState('');

  const simpanKoreksi = async (e: FormEvent) => {
    e.preventDefault();
    if (!koreksi || !client.koreksiPengeluaran) return;
    const amountRp = bacaNominal(koreksi.nominal);
    if (!amountRp || !koreksi.keterangan.trim()) return;
    setKoreksiSibuk(true);
    setKoreksiGalat('');
    try {
      await client.koreksiPengeluaran(koreksi.costId, {
        amountRp,
        description: koreksi.keterangan.trim(),
        categoryCode: koreksi.kategori,
      });
      feedback?.showToast({
        tone: 'success',
        title: 'Pengeluaran Dikoreksi',
        message: `Nominal berhasil diperbarui menjadi ${rp(amountRp)}.`,
      });
      setKoreksi(null);
      muat();
    } catch (error) {
      setKoreksiGalat(keuanganFailure(error, 'Gagal mengoreksi pengeluaran.'));
    } finally {
      setKoreksiSibuk(false);
    }
  };

  const batalkanPengeluaran = async () => {
    if (!koreksi || !client.hapusPengeluaran) return;
    const yakin = feedback
      ? await feedback.confirm({
        tone: 'danger',
        title: 'Batalkan Pengeluaran Ini?',
        message: 'Pengeluaran ini akan dihapus dari jurnal kas cabang.',
        confirmLabel: 'Ya, batalkan pengeluaran',
      })
      : true;
    if (!yakin) return;
    setKoreksiSibuk(true);
    setKoreksiGalat('');
    try {
      await client.hapusPengeluaran(koreksi.costId, 'Koreksi salah ketik dalam batas toleransi 15 menit');
      feedback?.showToast({
        tone: 'success',
        title: 'Pengeluaran Dibatalkan',
        message: 'Catatan pengeluaran telah dihapus dari kas studio.',
      });
      setKoreksi(null);
      muat();
    } catch (error) {
      setKoreksiGalat(keuanganFailure(error, 'Gagal membatalkan pengeluaran.'));
    } finally {
      setKoreksiSibuk(false);
    }
  };

  const muat = useCallback(() => {
    let batal = false;
    setGagal('');
    client
      .jurnalKas({ branchId, period: periode })
      .then((j) => !batal && setJurnal(j))
      .catch((error) => {
        if (batal) return;
        setJurnal(null);
        setGagal(keuanganFailure(error, 'Jurnal kas belum dapat dimuat. Coba muat ulang halaman.'));
      });
    return () => {
      batal = true;
    };
  }, [branchId, client, periode]);

  useEffect(() => {
    setJurnal(null);
    return muat();
  }, [muat]);

  useEffect(() => {
    setPage(1);
  }, [periode, branchId]);

  const totalRows = jurnal?.rows.length ?? 0;
  const totalPages = Math.ceil(totalRows / ADMIN_PAGE_SIZE) || 1;
  const pagedRows = useMemo(() => {
    if (!jurnal) return [];
    const start = (page - 1) * ADMIN_PAGE_SIZE;
    return jurnal.rows.slice(start, start + ADMIN_PAGE_SIZE);
  }, [jurnal, page]);

  const lintasCabang = !branchId;
  const bisaSettlement = Boolean(
    context?.hasCapability?.('owner-settlement:manage') &&
    client.settlementOwner &&
    client.porsiOwner &&
    client.simpanPorsi,
  );
  const bisaTransfer = Boolean(
    context?.hasCapability?.('finance:export') &&
    client.transferHonor &&
    client.unduhTransferHonor &&
    client.simpanRekeningInstruktur,
  );
  const namaCabang = (id: string) =>
    context?.session?.branches?.find((b) => b.id === id)?.name ?? '';

  return (
    <section aria-labelledby="kas-title" className="space-y-6 font-sans text-dd-ink">
      <header>
        <h1
          id="kas-title"
          className="m-0 text-[28px] font-semibold tracking-[-0.02em] sm:text-[32px]"
        >
          Jurnal kas
        </h1>
        <p className="m-0 mt-1 text-[17px] text-dd-muted">
          Uang masuk dari paket yang lunas dan uang keluar yang dicatat staf
          {branch ? ` di ${branch.name}` : ' di semua cabang'}.
        </p>
      </header>

      {bisaCatat && branchId && branch && (
        <FormPengeluaran
          client={client}
          branchId={branchId}
          branchName={branch.name}
          now={now}
          onSaved={() => void muat()}
        />
      )}
      {bisaCatat && !branchId && (
        <Feedback kind="info">Pilih cabang di bagian atas untuk mencatat pengeluaran.</Feedback>
      )}

      <div role="group" aria-label="Pilih bulan" className="flex flex-wrap gap-2">
        {bulan.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={periode === p}
            onClick={() => setPeriode(p)}
            className={`min-h-11 rounded-dd-lg px-4 text-[15px] transition ${periode === p
              ? 'bg-dd-forest font-semibold text-white'
              : 'border border-dd-border-interactive bg-white text-dd-ink hover:border-dd-forest'
              }`}
          >
            {namaBulan(p)}
          </button>
        ))}
      </div>

      {gagal && <Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback>}
      {!jurnal && !gagal && <Skeleton label="Memuat jurnal kas" />}

      {jurnal && (
        <>
          {/* Admin/Manager hanya melihat uang masuk; total pengeluaran dan selisih khusus keuangan. */}
          <div className={`grid gap-3 ${jurnal.keluarRp === null ? 'sm:grid-cols-1' : 'sm:grid-cols-3'}`}>
            <div className="rounded-dd-lg border border-dd-line bg-white p-5">
              <p className="m-0 text-sm font-medium text-dd-muted">Uang masuk</p>
              <p className="m-0 mt-1 text-[26px] font-semibold tabular-nums text-dd-forest">
                {rp(jurnal.masukRp)}
              </p>
            </div>
            {jurnal.keluarRp !== null && (
              <div className="rounded-dd-lg border border-dd-line bg-white p-5">
                <p className="m-0 text-sm font-medium text-dd-muted">Uang keluar</p>
                <p className="m-0 mt-1 text-[26px] font-semibold tabular-nums text-dd-ink">
                  {rp(jurnal.keluarRp)}
                </p>
              </div>
            )}
            {jurnal.selisihRp !== null && (
              <div className="rounded-dd-lg border border-dd-line bg-white p-5">
                <p className="m-0 text-sm font-medium text-dd-muted">Selisih</p>
                <p
                  className={`m-0 mt-1 text-[26px] font-semibold tabular-nums ${jurnal.selisihRp < 0 ? 'text-dd-danger' : 'text-dd-ink'}`}
                >
                  {rp(jurnal.selisihRp)}
                </p>
              </div>
            )}
          </div>
          {jurnal.terpotong && (
            <p className="m-0 text-sm text-dd-muted">
              Daftar di bawah dipotong; total di atas tetap dihitung dari semua transaksi.
            </p>
          )}
          <p className="m-0 text-sm text-dd-muted">
            Honor instruktur tidak masuk jurnal ini; payroll tampil di beranda Owner.
          </p>

          {jurnal.rows.length === 0 ? (
            <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
              Belum ada uang masuk atau keluar pada {namaBulan(periode)}.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-dd-lg border border-dd-line bg-white px-5">
              <table className="w-full min-w-[640px] text-[15px]">
                <caption className="sr-only">Jurnal kas {namaBulan(periode)}</caption>
                <thead className="text-sm text-dd-muted">
                  <tr className="border-b border-dd-line">
                    <th scope="col" className="py-3 pr-4 text-left font-medium">
                      Tanggal
                    </th>
                    <th scope="col" className="py-3 pr-4 text-left font-medium">
                      Keterangan
                    </th>
                    <th scope="col" className="py-3 pr-4 text-right font-medium">
                      Masuk
                    </th>
                    <th scope="col" className="py-3 text-right font-medium">
                      Keluar
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dd-line/70">
                  {pagedRows.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap py-3 pr-4 text-dd-muted">
                        {tanggalPendek(r.tanggal)}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="block text-dd-ink">{r.keterangan}</span>
                        <span className="block text-sm text-dd-muted">
                          {labelKategori(r.kategori)}
                          {lintasCabang && namaCabang(r.branchId)
                            ? ` · ${namaCabang(r.branchId)}`
                            : ''}
                          {r.dicatatOleh ? ` · ${r.dicatatOleh}` : ''}
                        </span>
                        {r.dibayarOleh && (
                          <span className="block text-sm font-medium text-dd-warning">
                            Dibayar {r.dibayarOleh}, diganti saat settlement
                          </span>
                        )}
                        {r.arah === 'KELUAR' && r.costId &&
                          (r.adaNota ? (
                            <a
                              href={alamatNota(r.costId)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-9 items-center text-sm font-semibold text-dd-forest underline-offset-4 hover:underline"
                            >
                              Lihat nota
                            </a>
                          ) : (
                            <span className="block text-sm text-dd-muted">Tanpa nota</span>
                          ))}
                        {(() => {
                          const dibuatMs = r.createdAt ? new Date(r.createdAt).getTime() : 0;
                          const costId = r.costId || (r.id.startsWith('out-') ? r.id.replace('out-', '') : null);
                          const waktuTersisaMs = dibuatMs > 0 ? 15 * 60 * 1000 - (now - dibuatMs) : 15 * 60 * 1000;
                          const dalamToleransi = waktuTersisaMs > 0;
                          const adalahPembuat =
                            r.createdById === context?.session?.id ||
                            (!r.createdById && r.dicatatOleh === context?.session?.displayName);
                          const bisaKoreksi = Boolean(
                            costId &&
                            r.arah === 'KELUAR' &&
                            (context?.hasCapability?.('finance:manage') || (adalahPembuat && dalamToleransi))
                          );
                          if (!bisaKoreksi || !costId) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setKoreksiGalat('');
                                setKoreksi({
                                  id: r.id,
                                  costId,
                                  nominal: String(r.amountRp),
                                  keterangan: r.keterangan,
                                  kategori: r.kategori,
                                });
                              }}
                              className="mt-1.5 inline-flex items-center gap-1.5 rounded-dd-sm border border-dd-forest/30 bg-dd-forest/5 px-2.5 py-1 text-xs font-semibold text-dd-forest transition hover:bg-dd-forest/15"
                            >
                              <span>✏️ Koreksi / Batalkan</span>
                              {dibuatMs > 0 && waktuTersisaMs > 0 && !context?.hasCapability?.('finance:manage') && (
                                <span className="font-mono text-[11px] text-dd-forest/80">
                                  ({Math.ceil(waktuTersisaMs / 60000)}m)
                                </span>
                              )}
                            </button>
                          );
                        })()}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums text-dd-forest">
                        {r.arah === 'MASUK' ? rp(r.amountRp) : ''}
                      </td>
                      <td className="whitespace-nowrap py-3 text-right tabular-nums">
                        {r.arah === 'KELUAR' ? rp(r.amountRp) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalRows > ADMIN_PAGE_SIZE && (
            <div className="pt-2">
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                totalItems={totalRows}
                pageSize={ADMIN_PAGE_SIZE}
                hasPrevious={page > 1}
                hasNext={page < totalPages}
                onPrevious={() => setPage((p) => Math.max(1, p - 1))}
                onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
                onPageChange={(targetPage) => setPage(targetPage)}
              />
            </div>
          )}
        </>
      )}

      {bisaSettlement && (
        <SettlementOwnerSection
          client={
            client as Required<
              Pick<KeuanganClient, 'settlementOwner' | 'porsiOwner' | 'simpanPorsi'>
            >
          }
          periode={periode}
          namaBulan={namaBulan(periode)}
        />
      )}

      {bisaTransfer && (
        <TransferHonorSection
          client={
            client as Required<
              Pick<
                KeuanganClient,
                'transferHonor' | 'unduhTransferHonor' | 'simpanRekeningInstruktur'
              >
            >
          }
        />
      )}
      {bisaTransfer && client.statusPembayaranHonor && client.catatPembayaranHonor && (
        <PembayaranHonorSection
          client={client as Required<Pick<KeuanganClient, 'statusPembayaranHonor' | 'catatPembayaranHonor'>>}
          now={now}
        />
      )}
      <Modal
        open={koreksi !== null}
        title="Koreksi Pengeluaran (Toleransi 15 Menit)"
        description="Ubah salah ketik nominal atau batalkan pengeluaran ini tanpa perlu eskalasi ke Finance/Owner."
        busy={koreksiSibuk}
        onClose={() => setKoreksi(null)}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:justify-between items-center gap-2 w-full">
            <Button
              variant="danger"
              disabled={koreksiSibuk}
              onClick={() => void batalkanPengeluaran()}
            >
              Hapus / Batalkan
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={koreksiSibuk} onClick={() => setKoreksi(null)}>
                Kembali
              </Button>
              <Button
                variant="primary"
                loading={koreksiSibuk}
                disabled={!bacaNominal(koreksi?.nominal ?? '') || !koreksi?.keterangan.trim()}
                onClick={(e) => void simpanKoreksi(e as never)}
              >
                Simpan Perubahan
              </Button>
            </div>
          </div>
        }
      >
        {koreksi && (
          <form onSubmit={simpanKoreksi} className="space-y-4">
            <label className="block text-sm font-medium text-dd-ink">
              Nominal (Rp)
              <input
                type="text"
                inputMode="numeric"
                value={koreksi.nominal}
                onChange={(e) => setKoreksi({ ...koreksi, nominal: e.target.value })}
                className="mt-1 block min-h-11 w-full rounded-dd-lg border border-dd-border-interactive bg-white px-3 text-[15px] text-dd-ink"
                required
              />
            </label>
            <label className="block text-sm font-medium text-dd-ink">
              Keterangan
              <input
                type="text"
                value={koreksi.keterangan}
                maxLength={500}
                onChange={(e) => setKoreksi({ ...koreksi, keterangan: e.target.value })}
                className="mt-1 block min-h-11 w-full rounded-dd-lg border border-dd-border-interactive bg-white px-3 text-[15px] text-dd-ink"
                required
              />
            </label>
            <label className="block text-sm font-medium text-dd-ink">
              Kategori
              <select
                value={koreksi.kategori}
                onChange={(e) => setKoreksi({ ...koreksi, kategori: e.target.value })}
                className="mt-1 block min-h-11 w-full rounded-dd-lg border border-dd-border-interactive bg-white px-3 text-[15px] text-dd-ink"
              >
                {kategoriPengeluaranUntuk(Boolean(context?.hasCapability?.('finance:read'))).map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {koreksiGalat && <Feedback kind="error" onDismiss={() => setKoreksiGalat('')}>{koreksiGalat}</Feedback>}
          </form>
        )}
      </Modal>
    </section>
  );
}
