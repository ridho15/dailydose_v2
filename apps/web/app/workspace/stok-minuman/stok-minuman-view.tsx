'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api-client';
import { Button } from '../../components/actions';
import { DateInput, SelectInput, TextInput } from '../../components/forms';
import { Feedback, Skeleton } from '../../ui';
import { useSessionContext } from '../../session-context';
import { tr, useBahasa } from '../../lib/bahasa';

export type JenisMutasi = 'MASUK' | 'DIJUAL' | 'DIPAKAI_OWNER';

export interface BarangMinuman {
  id: string;
  nama: string;
  satuan: string;
  hargaJualRp: number | null;
  aktif: boolean;
}

export interface Mutasi {
  id: string;
  barangId: string;
  namaBarang: string;
  satuan: string;
  jenis: JenisMutasi;
  jumlah: number;
  hargaSatuanRp: number;
  totalRp: number;
  tanggal: string;
  catatan: string | null;
  oleh: string | null;
}

export interface StokMinumanClient {
  barang(semua: boolean): Promise<{ items: BarangMinuman[] }>;
  stok(branchId: string): Promise<{ items: Array<{ barang: BarangMinuman; stok: number }> }>;
  riwayat(branchId: string, cursor?: string): Promise<{ items: Mutasi[]; nextCursor: string | null }>;
  catat(input: {
    branchId: string;
    barangId: string;
    jenis: JenisMutasi;
    jumlah: number;
    hargaSatuanRp?: number;
    tanggal: string;
    catatan?: string;
    /** Foto/PDF nota, wajib untuk pembelian (MASUK). */
    nota?: File;
  }): Promise<Mutasi & { stokSesudah: number }>;
  buatBarang(input: { nama: string; satuan: string; hargaJualRp: number | null }): Promise<BarangMinuman>;
  ubahBarang(id: string, input: Partial<Pick<BarangMinuman, 'nama' | 'satuan' | 'hargaJualRp' | 'aktif'>>): Promise<BarangMinuman>;
}

const q = (v: string) => encodeURIComponent(v);
export const browserStokMinumanClient: StokMinumanClient = {
  barang: (semua) => apiFetch(`/drinks${semua ? '?semua=1' : ''}`, { label: tr('Memuat barang minuman…') }),
  stok: (branchId) => apiFetch(`/drinks/stock?branchId=${q(branchId)}`, { label: tr('Memuat stok…') }),
  riwayat: (branchId, cursor) =>
    apiFetch(`/drinks/movements?branchId=${q(branchId)}${cursor ? `&cursor=${q(cursor)}` : ''}`, { label: tr('Memuat riwayat…') }),
  catat: (input) => {
    // Multipart supaya nota pembelian ikut terkirim; angka dikirim sebagai teks dan dibaca server.
    const form = new FormData();
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined || v === null || k === 'nota') continue;
      form.set(k, String(v));
    }
    if (input.nota) form.set('nota', input.nota);
    return apiFetch('/drinks/movements', { method: 'POST', body: form, label: tr('Mencatat stok…') });
  },
  buatBarang: (input) => apiFetch('/drinks', { method: 'POST', body: JSON.stringify(input), label: tr('Menambah barang…') }),
  ubahBarang: (id, input) => apiFetch(`/drinks/${q(id)}`, { method: 'PATCH', body: JSON.stringify(input), label: tr('Menyimpan barang…') }),
};

/** Nama aksi di formulir. Admin hanya melihat Beli barang dan Jual. */
export const LABEL_JENIS: Record<JenisMutasi, string> = {
  MASUK: 'Beli barang',
  DIJUAL: 'Jual',
  DIPAKAI_OWNER: 'Dipakai owner',
};

/** Nama catatan di riwayat. */
export const LABEL_RIWAYAT: Record<JenisMutasi, string> = {
  MASUK: 'Dibeli',
  DIJUAL: 'Terjual',
  DIPAKAI_OWNER: 'Dipakai owner',
};

/** 16px di ponsel supaya Safari iOS tidak memperbesar halaman saat kolom diketuk. */
const INPUT = 'text-base sm:text-sm';

const rupiah = (n: number) => `Rp${n.toLocaleString('id-ID')}`;
const hariIniWib = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

export function pesanGalatStok(error: unknown): string {
  const e = error as { data?: { code?: string; error?: { code?: string; details?: Array<{ field?: string; issue?: string }> } } };
  const code = e?.data?.error?.code ?? e?.data?.code ?? '';
  const detail = e?.data?.error?.details?.[0];
  if (code === 'DRINK_STOCK_INSUFFICIENT') {
    const sisa = detail?.issue?.startsWith('STOK_') ? detail.issue.slice(5) : null;
    return sisa !== null
      ? tr('Stok tidak cukup (sisa {sisa}). Catat barang masuk dulu atau kurangi jumlahnya.', { sisa })
      : tr('Stok tidak cukup. Catat barang masuk dulu atau kurangi jumlahnya.');
  }
  if (code === 'DRINK_STOCK_UNAVAILABLE')
    return tr('Fitur stok minuman belum aktif di server (tabel barang_minuman dan mutasi_stok_minuman belum dibuat). Hubungi pengembang.');
  if (code === 'DRINK_NAME_TAKEN') return tr('Nama barang itu sudah ada. Pakai nama lain atau ubah barang yang sudah ada.');
  if (code === 'RECEIPT_REQUIRED') return tr('Foto nota pembelian wajib dilampirkan.');
  if (detail?.field === 'nota') return tr('Nota harus berupa foto (JPG, PNG, WEBP) atau PDF, maksimal 8 MB.');
  if (code === 'DRINK_PRICE_NOT_SET') return tr('Harga jual barang ini belum diisi. Minta Super Owner mengisinya di Master barang.');
  if (code === 'DRINK_INACTIVE') return tr('Barang ini nonaktif. Aktifkan dulu di Master barang sebelum mencatat barang masuk.');
  if (code === 'FORBIDDEN') return tr('Anda tidak punya akses ke stok cabang ini.');
  if (detail?.field === 'hargaSatuanRp')
    return tr('Isi harga per satuan. Untuk penjualan, harga harus lebih dari Rp0 (atau isi harga jual di Master barang).');
  if (detail?.field === 'jumlah') return tr('Jumlah harus angka bulat 1 sampai 10.000.');
  if (detail?.field === 'tanggal') return tr('Tanggal tidak boleh melewati hari ini.');
  if (detail?.field === 'nama') return tr('Nama barang 2 sampai 80 karakter.');
  if (detail?.field === 'satuan') return tr('Isi satuan, misalnya botol, kaleng, atau gelas.');
  return tr('Permintaan belum berhasil. Periksa koneksi lalu coba lagi.');
}

type Tab = 'stok' | 'catat' | 'riwayat' | 'master';

/**
 * Stok minuman per cabang. Barang masuk otomatis tercatat sebagai pengeluaran cabang (Jurnal kas,
 * kategori "Beli stok minuman"); barang keluar hanya dijual (menambah laba) atau dipakai owner.
 */
export function StokMinumanView({ client = browserStokMinumanClient }: { client?: StokMinumanClient }) {
  const { t } = useBahasa();
  const ctx = useSessionContext();
  const session = ctx?.session;
  const bolehCatat = Boolean(ctx?.hasCapability('inventory:record'));
  const bolehKelola = Boolean(ctx?.hasCapability('inventory:manage'));
  const cabangList = useMemo(() => (session?.branches ?? []).map((b) => ({ id: b.id, name: b.name })), [session?.branches]);
  const [branchId, setBranchId] = useState(ctx?.activeBranchId || cabangList[0]?.id || '');
  const [tab, setTab] = useState<Tab>('stok');
  const [awalCatat, setAwalCatat] = useState<{ jenis: JenisMutasi; barangId: string; kunci: number }>({ jenis: 'MASUK', barangId: '', kunci: 0 });
  const [stok, setStok] = useState<Array<{ barang: BarangMinuman; stok: number }> | null>(null);
  const [galat, setGalat] = useState('');
  const [info, setInfo] = useState('');
  const pesanRef = useRef<HTMLDivElement>(null);

  // Di ponsel pesan berhasil/galat ada di atas layar, sedangkan tombol simpan di bawah: gulir ke pesannya.
  useEffect(() => {
    if (!info && !galat) return;
    const gerak = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    pesanRef.current?.scrollIntoView?.({ behavior: gerak, block: 'center' });
  }, [info, galat]);

  useEffect(() => {
    if (!branchId && cabangList[0]) setBranchId(ctx?.activeBranchId || cabangList[0].id);
  }, [branchId, cabangList, ctx?.activeBranchId]);

  const muatStok = useCallback(async () => {
    if (!branchId) return;
    setStok(null);
    try {
      setStok((await client.stok(branchId)).items);
    } catch (error) {
      setGalat(pesanGalatStok(error));
      setStok([]);
    }
  }, [branchId, client]);
  useEffect(() => void muatStok(), [muatStok]);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'stok', label: 'Stok' },
    ...(bolehCatat ? [{ id: 'catat' as const, label: 'Catat' }] : []),
    { id: 'riwayat', label: 'Riwayat' },
    ...(bolehKelola ? [{ id: 'master' as const, label: 'Master barang' }] : []),
  ];

  return (
    <main className="mx-auto grid max-w-4xl gap-4 p-4 sm:gap-5">
      <header className="grid gap-1">
        <h1 className="m-0 text-xl font-semibold text-dd-ink sm:text-2xl">{t('Stok Minuman')}</h1>
        <p className="m-0 text-[15px] text-dd-muted">
          {t('Catat pembelian dan penjualan minuman. Pembelian otomatis jadi pengeluaran cabang; penjualan masuk ke Penjualan minuman dengan harga jual yang ditetapkan Super Owner.')}
        </p>
      </header>

      {cabangList.length > 1 && (
        <SelectInput label={t('Cabang')} value={branchId} onChange={(e) => setBranchId(e.target.value)} wrapperClassName="sm:max-w-xs" className={INPUT}>
          {cabangList.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectInput>
      )}

      <div role="tablist" aria-label={t('Bagian stok minuman')} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            role="tab"
            aria-selected={tab === tb.id}
            onClick={() => {
              setTab(tb.id);
              setGalat('');
              setInfo('');
            }}
            className={`min-h-11 rounded-dd-md border px-3 text-[15px] font-semibold motion-safe:transition-colors sm:px-4 ${
              tab === tb.id ? 'border-dd-ink bg-dd-ink text-white' : 'border-dd-line bg-white text-dd-ink hover:bg-dd-surface'
            }`}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>

      <div ref={pesanRef} className="grid gap-2 empty:hidden">
        {info && <Feedback kind="status">{info}</Feedback>}
        {galat && <Feedback kind="error">{galat}</Feedback>}
      </div>

      {tab === 'stok' && (
        <TabelStok
          stok={stok}
          onCepat={
            bolehCatat
              ? (jenis, barangId) => {
                  setAwalCatat((a) => ({ jenis, barangId, kunci: a.kunci + 1 }));
                  setTab('catat');
                  setGalat('');
                  setInfo('');
                }
              : undefined
          }
        />
      )}
      {tab === 'catat' && bolehCatat && (
        <FormCatat
          key={awalCatat.kunci}
          awal={awalCatat}
          client={client}
          branchId={branchId}
          barang={(stok ?? []).filter((s) => s.barang.aktif || s.stok > 0)}
          bolehDipakaiOwner={bolehKelola}
          onBerhasil={(pesan) => {
            setGalat('');
            setInfo(pesan);
            void muatStok();
          }}
          onGalat={(pesan) => {
            setInfo('');
            setGalat(pesan);
          }}
        />
      )}
      {tab === 'riwayat' && <Riwayat client={client} branchId={branchId} />}
      {tab === 'master' && bolehKelola && (
        <MasterBarang
          client={client}
          onBerubah={() => void muatStok()}
          onGalat={(pesan) => {
            setInfo('');
            setGalat(pesan);
          }}
          onInfo={(pesan) => {
            setGalat('');
            setInfo(pesan);
          }}
        />
      )}
    </main>
  );
}

function TabelStok({
  stok,
  onCepat,
}: {
  stok: Array<{ barang: BarangMinuman; stok: number }> | null;
  onCepat?: (jenis: JenisMutasi, barangId: string) => void;
}) {
  const { t } = useBahasa();
  if (stok === null) return <Skeleton label={t('Memuat stok minuman')} />;
  if (stok.length === 0)
    return (
      <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px] text-dd-muted">
        {t('Belum ada barang minuman. Super Owner menambahkannya di tab Master barang, lengkap dengan harga jualnya.')}
      </p>
    );
  return (
    <ul className="m-0 grid list-none rounded-dd-lg border border-dd-line bg-white p-0">
      {stok.map(({ barang, stok: n }) => (
        <li key={barang.id} className="grid gap-3 border-b border-dd-line px-4 py-3 last:border-b-0 sm:flex sm:items-center sm:justify-between">
          <div className="flex items-start justify-between gap-3 sm:contents">
            <div className="grid min-w-0 gap-0.5">
              <span className="text-[15px] font-semibold text-dd-ink">{barang.nama}</span>
              <span className="text-sm text-dd-muted">
                {barang.hargaJualRp !== null
                  ? t('Harga jual {harga} / {satuan}', { harga: rupiah(barang.hargaJualRp), satuan: barang.satuan })
                  : t('Harga jual belum diisi')}
                {!barang.aktif ? ` · ${t('nonaktif')}` : ''}
              </span>
            </div>
            <span
              className={`shrink-0 text-lg font-semibold tabular-nums sm:ml-auto ${n <= 0 ? 'text-dd-danger' : n < 5 ? 'text-dd-warning' : 'text-dd-ink'}`}
            >
              {n} {barang.satuan}
            </span>
          </div>
          {onCepat && (
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Button variant="secondary" disabled={!barang.aktif} onClick={() => onCepat('MASUK', barang.id)} aria-label={t('Catat pembelian {nama}', { nama: barang.nama })}>
                + {t('Beli')}
              </Button>
              <Button variant="secondary" disabled={n <= 0 || !barang.hargaJualRp} onClick={() => onCepat('DIJUAL', barang.id)} aria-label={t('Catat jual {nama}', { nama: barang.nama })}>
                {t('Jual')}
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function FormCatat({
  awal,
  client,
  branchId,
  barang,
  bolehDipakaiOwner,
  onBerhasil,
  onGalat,
}: {
  awal: { jenis: JenisMutasi; barangId: string };
  client: StokMinumanClient;
  branchId: string;
  barang: Array<{ barang: BarangMinuman; stok: number }>;
  bolehDipakaiOwner: boolean;
  onBerhasil: (pesan: string) => void;
  onGalat: (pesan: string) => void;
}) {
  const { t } = useBahasa();
  const pilihanJenis: JenisMutasi[] = bolehDipakaiOwner ? ['MASUK', 'DIJUAL', 'DIPAKAI_OWNER'] : ['MASUK', 'DIJUAL'];
  const [jenis, setJenis] = useState<JenisMutasi>(awal.jenis);
  const [barangId, setBarangId] = useState(awal.barangId);
  // Dari tombol cepat (Masuk/Jual) jumlah langsung 1, jadi jual satu botol cukup dua klik.
  const [jumlah, setJumlah] = useState(awal.barangId ? '1' : '');
  const [harga, setHarga] = useState('');
  const [tanggal, setTanggal] = useState(hariIniWib);
  const [catatan, setCatatan] = useState('');
  const [sibuk, setSibuk] = useState(false);
  // Nota wajib untuk pembelian; `kunciNota` mengosongkan pemilih berkas setelah tersimpan.
  const [nota, setNota] = useState<File | null>(null);
  const [kunciNota, setKunciNota] = useState(0);

  const pilihan = barang.find((b) => b.barang.id === barangId);
  const n = Number(jumlah);
  // Harga jual selalu dari master barang (ditetapkan Super Owner); hanya harga beli yang diisi admin.
  const hargaJual = pilihan?.barang.hargaJualRp ?? null;
  const h = jenis === 'DIJUAL' ? (hargaJual ?? NaN) : harga === '' ? NaN : Number(harga);
  const butuhHarga = jenis !== 'DIPAKAI_OWNER';
  const jumlahValid = Number.isInteger(n) && n >= 1 && n <= 10_000;
  const hargaValid = !butuhHarga || (Number.isInteger(h) && (jenis === 'DIJUAL' ? h > 0 : h >= 0));
  const stokCukup = jenis === 'MASUK' || !pilihan || n <= pilihan.stok;
  const notaTerlaluBesar = Boolean(nota && nota.size > 8_000_000);
  const notaSiap = jenis !== 'MASUK' || (Boolean(nota) && !notaTerlaluBesar);
  const siap = Boolean(branchId && pilihan && jumlahValid && hargaValid && stokCukup && tanggal && notaSiap);

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!siap || sibuk || !pilihan) return;
    setSibuk(true);
    try {
      const hasil = await client.catat({
        branchId,
        barangId,
        jenis,
        jumlah: n,
        ...(jenis === 'MASUK' ? { hargaSatuanRp: h } : {}),
        tanggal,
        ...(catatan.trim() ? { catatan: catatan.trim() } : {}),
        ...(jenis === 'MASUK' && nota ? { nota } : {}),
      });
      const nilai =
        jenis === 'MASUK'
          ? ` ${t('senilai {total}, tercatat sebagai pengeluaran cabang', { total: rupiah(hasil.totalRp) })}`
          : jenis === 'DIJUAL'
            ? ` ${t('senilai {total}, masuk Penjualan minuman', { total: rupiah(hasil.totalRp) })}`
            : '';
      onBerhasil(
        `${t(LABEL_RIWAYAT[jenis])}: ${hasil.namaBarang} ${n} ${hasil.satuan}${nilai}. ${t('Stok sekarang {stok}.', { stok: hasil.stokSesudah })}`,
      );
      setJumlah('');
      setHarga('');
      setCatatan('');
      setNota(null);
      setKunciNota((k) => k + 1);
    } catch (error) {
      onGalat(pesanGalatStok(error));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <form onSubmit={(e) => void kirim(e)} className="grid gap-4 rounded-dd-lg border border-dd-line bg-white p-4 sm:grid-cols-2 sm:gap-3">
      <fieldset className="m-0 grid gap-2 border-0 p-0 sm:col-span-2">
        <legend className="mb-2 text-[15px] font-semibold text-dd-ink">{t('Jenis')}</legend>
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          {pilihanJenis.map((j) => (
            <label
              key={j}
              className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-dd-md border px-2 text-center text-[15px] leading-tight sm:justify-start sm:px-4 sm:text-left ${
                jenis === j ? 'border-dd-ink bg-dd-ink font-semibold text-white' : 'border-dd-line bg-white text-dd-ink'
              }`}
            >
              <input type="radio" name="jenis" value={j} checked={jenis === j} onChange={() => setJenis(j)} className="sr-only sm:not-sr-only" />
              {t(LABEL_JENIS[j])}
            </label>
          ))}
        </div>
      </fieldset>
      <SelectInput label={t('Barang')} value={barangId} onChange={(e) => setBarangId(e.target.value)} className={INPUT}>
        <option value="">{t('Pilih barang')}</option>
        {barang.map(({ barang: b, stok }) => (
          <option key={b.id} value={b.id}>
            {t('{nama} (stok {stok} {satuan})', { nama: b.nama, stok, satuan: b.satuan })}
          </option>
        ))}
      </SelectInput>
      <div className="grid gap-1.5">
        <div className="flex items-end gap-2">
          <Button
            variant="secondary"
            className="w-12 shrink-0 px-0 text-lg"
            aria-label={t('Kurangi jumlah')}
            disabled={!jumlah || n <= 1}
            onClick={() => setJumlah(String(Math.max(1, n - 1)))}
          >
            −
          </Button>
          <TextInput
            label={`${t('Jumlah')}${pilihan ? ` (${pilihan.barang.satuan})` : ''}`}
            inputMode="numeric"
            value={jumlah}
            onChange={(e) => setJumlah(e.target.value.replace(/\D/g, ''))}
            className={`${INPUT} text-center tabular-nums`}
            wrapperClassName="flex-1"
          />
          <Button
            variant="secondary"
            className="w-12 shrink-0 px-0 text-lg"
            aria-label={t('Tambah jumlah')}
            disabled={n >= 10_000}
            onClick={() => setJumlah(String((Number.isInteger(n) ? n : 0) + 1))}
          >
            +
          </Button>
        </div>
        {jumlah && !stokCukup && (
          <p role="alert" className="m-0 text-sm font-medium text-dd-danger">
            {t('Stok hanya {n}.', { n: pilihan?.stok ?? 0 })}
          </p>
        )}
      </div>
      {jenis === 'MASUK' && (
        <TextInput
          label={t('Harga beli per satuan (Rp)')}
          inputMode="numeric"
          value={harga}
          onChange={(e) => setHarga(e.target.value.replace(/\D/g, ''))}
          className={INPUT}
          description={t('Sesuai nota pembelian. Harga jual tetap mengikuti master barang.')}
        />
      )}
      {jenis === 'MASUK' && (
        <div className="grid content-start gap-1 sm:col-span-2">
          <label htmlFor="nota-minuman" className="text-sm font-semibold text-dd-ink">
            {t('Foto nota')} <span className="text-dd-danger">{t('(wajib)')}</span>
          </label>
          <input
            key={kunciNota}
            id="nota-minuman"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-required="true"
            aria-describedby="nota-minuman-hint"
            aria-invalid={notaTerlaluBesar || undefined}
            onChange={(e) => setNota(e.target.files?.[0] ?? null)}
            className="block min-h-11 w-full rounded-dd-md border border-dd-border-interactive bg-white px-3 py-2 text-base text-dd-ink sm:text-sm file:mr-3 file:min-h-9 file:rounded-dd-md file:border-0 file:bg-dd-forest/10 file:px-3 file:font-semibold file:text-dd-forest"
          />
          <span id="nota-minuman-hint" className={`text-sm ${notaTerlaluBesar ? 'font-semibold text-dd-danger' : 'text-dd-muted'}`}>
            {notaTerlaluBesar
              ? t('Ukuran nota lebih dari 8 MB. Foto ulang dengan resolusi lebih kecil.')
              : t('Foto nota atau struk pembelian, JPG/PNG/WEBP atau PDF, maksimal 8 MB.')}
          </span>
        </div>
      )}
      {jenis === 'DIJUAL' && pilihan && (
        <div className="grid content-start gap-1">
          <span className="text-sm font-semibold text-dd-ink">{t('Harga jual')}</span>
          {hargaJual ? (
            <p className="m-0 text-[15px] text-dd-ink">
              <strong className="tabular-nums">{rupiah(hargaJual)}</strong> / {pilihan.barang.satuan}
              <span className="block text-sm text-dd-muted">{t('Ditetapkan Super Owner')}</span>
            </p>
          ) : (
            <p role="alert" className="m-0 text-sm font-medium text-dd-danger">
              {t('Harga jual barang ini belum diisi. Minta Super Owner mengisinya di Master barang.')}
            </p>
          )}
        </div>
      )}
      <DateInput label={t('Tanggal')} value={tanggal} max={hariIniWib()} onChange={(e) => setTanggal(e.target.value)} className={INPUT} />
      <TextInput
        label={t('Catatan (opsional)')}
        value={catatan}
        maxLength={200}
        onChange={(e) => setCatatan(e.target.value)}
        className={INPUT}
        wrapperClassName="sm:col-span-2"
      />
      <div className="grid gap-2 sm:col-span-2 sm:flex sm:flex-row-reverse sm:items-center sm:justify-end sm:gap-3">
        {siap && butuhHarga && (
          <span className="text-[15px] text-dd-muted" aria-live="polite">
            {t('Total')} <strong className="text-dd-ink tabular-nums">{rupiah(n * h)}</strong>
          </span>
        )}
        <Button type="submit" disabled={!siap} loading={sibuk} className="w-full sm:w-auto">
          {jenis === 'MASUK' ? t('Catat pembelian') : jenis === 'DIJUAL' ? t('Catat penjualan') : t('Catat dipakai owner')}
        </Button>
      </div>
      <p className="m-0 text-sm text-dd-muted sm:col-span-2">
        {t('Catatan stok tidak bisa diubah atau dihapus. Bila salah, catat kebalikannya dengan keterangan di kolom catatan.')}
      </p>
    </form>
  );
}

function Riwayat({ client, branchId }: { client: StokMinumanClient; branchId: string }) {
  const { t } = useBahasa();
  const [items, setItems] = useState<Mutasi[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [galat, setGalat] = useState('');
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(
    async (lanjut?: string) => {
      if (!branchId) return;
      setSibuk(true);
      setGalat('');
      try {
        const r = await client.riwayat(branchId, lanjut);
        setItems((lama) => (lanjut ? [...(lama ?? []), ...r.items] : r.items));
        setCursor(r.nextCursor);
      } catch (error) {
        setGalat(pesanGalatStok(error));
        setItems((lama) => lama ?? []);
      } finally {
        setSibuk(false);
      }
    },
    [branchId, client],
  );
  useEffect(() => {
    setItems(null);
    void muat();
  }, [muat]);

  if (items === null) return <Skeleton label={t('Memuat riwayat stok')} />;
  return (
    <section className="grid gap-3">
      {galat && <Feedback kind="error">{galat}</Feedback>}
      {items.length === 0 && !galat && (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px] text-dd-muted">{t('Belum ada catatan stok di cabang ini.')}</p>
      )}
      {items.length > 0 && (
        <ul className="m-0 grid list-none rounded-dd-lg border border-dd-line bg-white p-0">
          {items.map((m) => (
            <li key={m.id} className="grid gap-0.5 border-b border-dd-line px-4 py-3 last:border-b-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[15px] font-semibold text-dd-ink">
                  {m.jenis === 'MASUK' ? '+' : '−'}
                  {m.jumlah} {m.satuan} {m.namaBarang}
                </span>
                <span className="text-sm text-dd-muted">{m.tanggal}</span>
              </div>
              <span className="text-sm text-dd-muted">
                {t(LABEL_RIWAYAT[m.jenis])}
                {m.totalRp > 0 ? ` · ${rupiah(m.totalRp)}` : ''}
                {m.oleh ? ` · ${t('oleh {nama}', { nama: m.oleh })}` : ''}
                {m.catatan ? ` · ${m.catatan}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {cursor && (
        <div>
          <Button variant="secondary" loading={sibuk} onClick={() => void muat(cursor)} className="w-full sm:w-auto">
            {t('Muat lebih banyak')}
          </Button>
        </div>
      )}
    </section>
  );
}

function MasterBarang({
  client,
  onBerubah,
  onGalat,
  onInfo,
}: {
  client: StokMinumanClient;
  onBerubah: () => void;
  onGalat: (pesan: string) => void;
  onInfo: (pesan: string) => void;
}) {
  const { t } = useBahasa();
  const [items, setItems] = useState<BarangMinuman[] | null>(null);
  const [form, setForm] = useState({ nama: '', satuan: 'botol', harga: '' });
  const [edit, setEdit] = useState<{ id: string; nama: string; satuan: string; harga: string } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    try {
      setItems((await client.barang(true)).items);
    } catch (error) {
      onGalat(pesanGalatStok(error));
      setItems([]);
    }
  }, [client, onGalat]);
  useEffect(() => void muat(), [muat]);

  const harga = (v: string) => (v === '' ? null : Number(v));
  const siap = form.nama.trim().length >= 2 && form.satuan.trim().length >= 1;

  const jalankan = async (aksi: () => Promise<unknown>, pesan: string) => {
    setSibuk(true);
    try {
      await aksi();
      onInfo(pesan);
      void muat();
      onBerubah();
      return true;
    } catch (error) {
      onGalat(pesanGalatStok(error));
      return false;
    } finally {
      setSibuk(false);
    }
  };

  const tambah = async (e: FormEvent) => {
    e.preventDefault();
    if (!siap || sibuk) return;
    const ok = await jalankan(
      () => client.buatBarang({ nama: form.nama.trim(), satuan: form.satuan.trim(), hargaJualRp: harga(form.harga) }),
      t('{nama} ditambahkan.', { nama: form.nama.trim() }),
    );
    if (ok) setForm({ nama: '', satuan: form.satuan, harga: '' });
  };

  return (
    <section className="grid gap-4">
      <form onSubmit={(e) => void tambah(e)} className="grid gap-3 rounded-dd-lg border border-dd-line bg-white p-4 sm:grid-cols-3">
        <h2 className="m-0 text-lg font-semibold text-dd-ink sm:col-span-3">{t('Tambah barang')}</h2>
        <TextInput label={t('Nama barang')} value={form.nama} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, nama: e.target.value }))} className={INPUT} />
        <TextInput label={t('Satuan')} value={form.satuan} maxLength={20} onChange={(e) => setForm((f) => ({ ...f, satuan: e.target.value }))} className={INPUT} />
        <TextInput
          label={t('Harga jual (Rp)')}
          inputMode="numeric"
          value={form.harga}
          onChange={(e) => setForm((f) => ({ ...f, harga: e.target.value.replace(/\D/g, '') }))}
          className={INPUT}
        />
        <div className="sm:col-span-3">
          <Button type="submit" disabled={!siap} loading={sibuk} className="w-full sm:w-auto">
            {t('Tambah barang')}
          </Button>
        </div>
      </form>

      {items === null && <Skeleton label={t('Memuat master barang')} />}
      {items && items.length > 0 && (
        <ul className="m-0 grid list-none rounded-dd-lg border border-dd-line bg-white p-0">
          {items.map((b) =>
            edit?.id === b.id ? (
              <li key={b.id} className="grid gap-3 border-b border-dd-line px-4 py-3 last:border-b-0 sm:grid-cols-3">
                <TextInput label={t('Nama barang')} value={edit.nama} maxLength={80} onChange={(e) => setEdit({ ...edit, nama: e.target.value })} className={INPUT} />
                <TextInput label={t('Satuan')} value={edit.satuan} maxLength={20} onChange={(e) => setEdit({ ...edit, satuan: e.target.value })} className={INPUT} />
                <TextInput
                  label={t('Harga jual (Rp)')}
                  inputMode="numeric"
                  value={edit.harga}
                  onChange={(e) => setEdit({ ...edit, harga: e.target.value.replace(/\D/g, '') })}
                  className={INPUT}
                />
                <div className="grid grid-cols-2 gap-2 sm:col-span-3 sm:flex">
                  <Button
                    loading={sibuk}
                    disabled={edit.nama.trim().length < 2 || !edit.satuan.trim()}
                    onClick={() =>
                      void jalankan(
                        () => client.ubahBarang(b.id, { nama: edit.nama.trim(), satuan: edit.satuan.trim(), hargaJualRp: harga(edit.harga) }),
                        t('{nama} disimpan.', { nama: edit.nama.trim() }),
                      ).then((ok) => ok && setEdit(null))
                    }
                  >
                    {t('Simpan')}
                  </Button>
                  <Button variant="secondary" disabled={sibuk} onClick={() => setEdit(null)}>
                    {t('Batal')}
                  </Button>
                </div>
              </li>
            ) : (
              <li key={b.id} className="grid gap-3 border-b border-dd-line px-4 py-3 last:border-b-0 sm:flex sm:items-center sm:justify-between">
                <div className="grid gap-0.5">
                  <span className="text-[15px] font-semibold text-dd-ink">{b.nama}</span>
                  <span className="text-sm text-dd-muted">
                    {b.satuan} · {b.hargaJualRp !== null ? t('jual {harga}', { harga: rupiah(b.hargaJualRp) }) : t('harga jual belum diisi')} ·{' '}
                    {b.aktif ? t('Aktif') : t('Nonaktif')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <Button
                    variant="secondary"
                    onClick={() => setEdit({ id: b.id, nama: b.nama, satuan: b.satuan, harga: b.hargaJualRp === null ? '' : String(b.hargaJualRp) })}
                  >
                    {t('Ubah')}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={sibuk}
                    onClick={() =>
                      void jalankan(
                        () => client.ubahBarang(b.id, { aktif: !b.aktif }),
                        b.aktif ? t('{nama} dinonaktifkan.', { nama: b.nama }) : t('{nama} aktif lagi.', { nama: b.nama }),
                      )
                    }
                  >
                    {b.aktif ? t('Nonaktifkan') : t('Aktifkan')}
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
