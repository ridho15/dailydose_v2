'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Printer, Search } from 'lucide-react';
import {
  asetFailure,
  browserAsetClient,
  formatRupiah,
  KONDISI_ASET,
  type Aset,
  type AsetClient,
  type DaftarAset,
  type IzinAset,
} from '@/api-clients/aset-client';
import { Button } from '../../components/actions';
import { DestructiveDialog } from '../../components/app-feedback';
import { CheckboxInput, SelectInput, TextInput } from '../../components/forms';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { useBahasa } from '../../lib/bahasa';
import { useSessionContext } from '../../session-context';
import { FormAset } from './form-aset';

export const NADA_KONDISI = { BAIK: 'success', PERLU_PERBAIKAN: 'warning', RUSAK: 'danger' } as const;
export const labelKondisi = (k: Aset['kondisi']) => KONDISI_ASET.find((x) => x.id === k)?.label ?? k;

/**
 * Aset equipment per cabang dengan label nomor + QR. Admin dan Manager hanya menambah; Owner,
 * Finance, dan Super Owner mengisi harga; Owner dan Super Owner mengubah dan menghapus. Semua
 * aturan itu dicek di server; tampilan hanya menyembunyikan tombol yang tidak berlaku.
 */
export function AsetView({ client = browserAsetClient }: { client?: AsetClient }) {
  const { t } = useBahasa();
  const router = useRouter();
  const ctx = useSessionContext();
  const cabang = useMemo(() => (ctx?.session?.branches ?? []).map((b) => ({ id: b.id, name: b.name })), [ctx?.session?.branches]);
  const [branchId, setBranchId] = useState('');
  const [cari, setCari] = useState('');
  const [kueri, setKueri] = useState('');
  const [data, setData] = useState<DaftarAset | null>(null);
  const [izin, setIzin] = useState<IzinAset>({
    tambah: Boolean(ctx?.hasCapability('asset:create')),
    harga: Boolean(ctx?.hasCapability('asset:price')),
    kelola: Boolean(ctx?.hasCapability('asset:manage')),
  });
  const [galat, setGalat] = useState('');
  const [info, setInfo] = useState('');
  const [memuatLagi, setMemuatLagi] = useState(false);
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<{ aset: Aset | null } | null>(null);
  const [hapus, setHapus] = useState<Aset | null>(null);
  const [sibukHapus, setSibukHapus] = useState(false);
  const [galatHapus, setGalatHapus] = useState('');
  const permintaan = useRef(0);

  useEffect(() => {
    const jeda = setTimeout(() => setKueri(cari.trim()), 300);
    return () => clearTimeout(jeda);
  }, [cari]);

  const muat = useCallback(
    async (cursor?: string) => {
      const nomor = ++permintaan.current;
      try {
        const hasil = await client.daftar({ branchId: branchId || undefined, q: kueri || undefined, cursor });
        if (nomor !== permintaan.current) return;
        setIzin(hasil.izin);
        setData((lama) => (cursor && lama ? { ...hasil, items: [...lama.items, ...hasil.items], ringkasan: lama.ringkasan } : hasil));
        setGalat('');
      } catch (error) {
        if (nomor !== permintaan.current) return;
        setGalat(asetFailure(error, 'Daftar aset belum dapat dimuat. Muat ulang halaman.'));
      }
    },
    [branchId, client, kueri],
  );

  useEffect(() => {
    setData(null);
    setPilih(new Set());
    void muat();
  }, [muat]);

  const tandai = (id: string, ya: boolean) =>
    setPilih((s) => {
      const baru = new Set(s);
      if (ya) baru.add(id);
      else baru.delete(id);
      return baru;
    });

  const cetak = (ids: string[]) => router.push(`/workspace/aset/label?ids=${ids.map(encodeURIComponent).join(',')}`);

  const konfirmasiHapus = async () => {
    if (!hapus || sibukHapus) return;
    setSibukHapus(true);
    setGalatHapus('');
    try {
      await client.hapus(hapus.id);
      setInfo(t('Aset {kode} dihapus. Nomornya tidak akan dipakai ulang.', { kode: hapus.kode }));
      setHapus(null);
      await muat();
    } catch (error) {
      setGalatHapus(asetFailure(error, 'Aset belum terhapus. Coba lagi.'));
    } finally {
      setSibukHapus(false);
    }
  };

  const ringkasan = data?.ringkasan;

  return (
    <section aria-labelledby="aset-title" className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="aset-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink">
            {t('Aset equipment')}
          </h1>
          <p className="m-0 mt-1 max-w-[68ch] text-[15px] text-dd-muted">
            {t('Daftar equipment per cabang dengan nomor aset dan label QR. Pindai QR di label untuk membuka data aset.')}
          </p>
        </div>
        {izin.tambah && (
          <Button onClick={() => setForm({ aset: null })}>
            <Plus className="size-4" aria-hidden="true" />
            {t('Tambah equipment')}
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-end gap-3">
        {cabang.length > 1 && (
          <SelectInput label={t('Cabang')} value={branchId} onChange={(e) => setBranchId(e.target.value)} wrapperClassName="w-full sm:max-w-xs">
            <option value="">{t('Semua cabang')}</option>
            {cabang.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectInput>
        )}
        <TextInput
          label={t('Cari')}
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          placeholder={t('Nomor, nama, merek, atau lokasi')}
          leadingIcon={<Search className="size-4" aria-hidden="true" />}
          wrapperClassName="w-full sm:max-w-sm"
          type="search"
        />
      </div>

      {ringkasan && (
        <dl className="m-0 grid gap-3 sm:grid-cols-3">
          <div className="rounded-dd-lg border border-dd-line bg-white p-4">
            <dt className="text-sm text-dd-muted">{t('Jumlah aset')}</dt>
            <dd className="m-0 mt-1 text-2xl font-semibold tabular-nums text-dd-ink">{ringkasan.jumlah}</dd>
          </div>
          {ringkasan.totalHargaRp !== undefined && (
            <>
              <div className="rounded-dd-lg border border-dd-line bg-white p-4">
                <dt className="text-sm text-dd-muted">{t('Total nilai aset')}</dt>
                <dd className="m-0 mt-1 text-2xl font-semibold tabular-nums text-dd-ink">{formatRupiah(ringkasan.totalHargaRp)}</dd>
              </div>
              <div className="rounded-dd-lg border border-dd-line bg-white p-4">
                <dt className="text-sm text-dd-muted">{t('Belum ada harga')}</dt>
                <dd className="m-0 mt-1 text-2xl font-semibold tabular-nums text-dd-ink">{ringkasan.tanpaHarga ?? 0}</dd>
              </div>
            </>
          )}
        </dl>
      )}

      {galat && (
        <Feedback kind="error" onDismiss={() => setGalat('')}>
          {galat}
        </Feedback>
      )}
      {info && (
        <Feedback kind="status" onDismiss={() => setInfo('')}>
          {info}
        </Feedback>
      )}

      {pilih.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-dd-lg border border-dd-forest/30 bg-dd-forest-soft p-3">
          <span className="text-sm font-semibold text-dd-forest">{t('{n} aset dipilih', { n: pilih.size })}</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setPilih(new Set())}>
              {t('Batal pilih')}
            </Button>
            <Button onClick={() => cetak([...pilih])}>
              <Printer className="size-4" aria-hidden="true" />
              {t('Cetak label')}
            </Button>
          </div>
        </div>
      )}

      {!data && !galat ? (
        <Skeleton label={t('Memuat aset')} />
      ) : data && data.items.length === 0 ? (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
          {kueri
            ? t('Tidak ada aset yang cocok dengan "{q}".', { q: kueri })
            : izin.tambah
              ? t('Belum ada aset di sini. Klik "Tambah equipment" untuk mulai mencatat.')
              : t('Belum ada aset di sini.')}
        </p>
      ) : data ? (
        <ul className="m-0 list-none space-y-3 p-0">
          {data.items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start gap-3 rounded-dd-lg border border-dd-line bg-white p-4">
              <CheckboxInput
                label={<span className="sr-only">{t('Pilih aset {kode} untuk cetak label', { kode: a.kode })}</span>}
                checked={pilih.has(a.id)}
                onChange={(e) => tandai(a.id, e.target.checked)}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-semibold tracking-wide text-dd-ink">{a.kode}</span>
                  <StatusBadge tone={NADA_KONDISI[a.kondisi]}>{t(labelKondisi(a.kondisi))}</StatusBadge>
                </p>
                <Link href={`/workspace/aset/${a.id}`} className="mt-1 block break-words text-[15px] font-semibold text-dd-forest">
                  {a.label}
                </Link>
                <p className="m-0 mt-1 text-sm text-dd-muted">
                  {a.cabang}
                  {a.lokasi ? ` · ${a.lokasi}` : ''}
                  {a.hargaRp !== undefined && ` · ${a.hargaRp === null ? t('Harga belum diisi') : formatRupiah(a.hargaRp)}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => cetak([a.id])}>
                  <Printer className="size-4" aria-hidden="true" />
                  {t('Label')}
                </Button>
                {(izin.kelola || izin.harga) && (
                  <Button variant="ghost" onClick={() => setForm({ aset: a })}>
                    {izin.kelola ? t('Ubah') : t('Isi harga')}
                  </Button>
                )}
                {izin.kelola && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setGalatHapus('');
                      setHapus(a);
                    }}
                  >
                    {t('Hapus')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {data?.nextCursor && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            loading={memuatLagi}
            loadingLabel={t('Memuat…')}
            onClick={async () => {
              setMemuatLagi(true);
              await muat(data.nextCursor ?? undefined);
              setMemuatLagi(false);
            }}
          >
            {t('Muat lebih banyak')}
          </Button>
        </div>
      )}

      <FormAset
        open={form !== null}
        aset={form?.aset ?? null}
        izin={izin}
        cabang={cabang}
        cabangAwal={branchId || ctx?.activeBranchId || cabang[0]?.id || ''}
        client={client}
        onClose={() => setForm(null)}
        onSaved={(aset, baru) => {
          setForm(null);
          setInfo(
            baru
              ? t('Aset {kode} tersimpan. Klik "Label" untuk mencetak stikernya.', { kode: aset.kode })
              : t('Aset {kode} diperbarui.', { kode: aset.kode }),
          );
          void muat();
        }}
      />

      <DestructiveDialog
        open={hapus !== null}
        busy={sibukHapus}
        onClose={() => !sibukHapus && setHapus(null)}
        title={hapus ? t('Hapus aset {kode}?', { kode: hapus.kode }) : t('Hapus aset')}
        impact="Aset hilang dari daftar dan labelnya tidak bisa dibuka lagi. Nomor aset tidak dipakai ulang. Tercatat di audit log."
        scope={hapus?.label}
      >
        {galatHapus && (
          <Feedback kind="error" onDismiss={() => setGalatHapus('')}>
            {galatHapus}
          </Feedback>
        )}
        <div className="mt-4 flex justify-end gap-3">
          <Button variant="ghost" disabled={sibukHapus} onClick={() => setHapus(null)}>
            {t('Batal')}
          </Button>
          <Button variant="danger" loading={sibukHapus} loadingLabel={t('Menghapus…')} onClick={() => void konfirmasiHapus()}>
            {t('Hapus aset')}
          </Button>
        </div>
      </DestructiveDialog>
    </section>
  );
}
