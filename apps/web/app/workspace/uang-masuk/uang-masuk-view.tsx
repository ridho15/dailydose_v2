'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  browserNotifikasiBankClient,
  PESAN_BANK_BELUM_SIAP,
  pesanGalatBank,
  type HpBank,
  type NotifikasiBank,
  type NotifikasiBankClient,
} from '@/api-clients/notifikasi-bank-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { SelectInput, TextInput } from '../../components/forms';
import { Feedback, Skeleton } from '../../ui';
import { useSessionContext } from '../../session-context';
import { formatRupiah } from '../../lib/formatters';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../../lib/bahasa';

type Tab = 'sudah_dibayar' | 'perlu_dicek' | 'hp';

const jamWib = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat(localeIntl(bahasaAktif()), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(iso))
    : '-';

/**
 * Uang masuk yang dibaca HP bank cabang. "Sudah dibayar": uang masuk sudah dipasangkan ke pesanan dan
 * tinggal dikonfirmasi. "Perlu dicek": tidak ada atau lebih dari satu pesanan bernominal sama.
 * "HP bank": HP yang terhubung, jam terakhir aktif, dan cabut.
 */
export function UangMasukView({ client = browserNotifikasiBankClient }: { client?: NotifikasiBankClient }) {
  const { t } = useBahasa();
  const ctx = useSessionContext();
  const roles = ctx?.session?.roles ?? [];
  // Sama dengan persetujuan pembayaran di API: payment:decide atau purchase:decide.
  const bolehPutus = Boolean(ctx?.hasCapability('payment:decide') || ctx?.hasCapability('purchase:decide'));
  // Owner cabang boleh memasangkan manual dan menandai bukan penjualan, tetapi konfirmasi lunas tetap Manager atau Super Owner.
  const bolehPasang = bolehPutus || Boolean(ctx?.hasCapability('branch:own'));
  const bolehKelolaHp = roles.includes('SUPER_OWNER') || roles.includes('OWNER');
  const cabangList = ctx?.session?.branches ?? [];
  const [branchId, setBranchId] = useState(ctx?.activeBranchId || '');
  const [tab, setTab] = useState<Tab>('sudah_dibayar');
  const [items, setItems] = useState<NotifikasiBank[]>([]);
  const [jumlah, setJumlah] = useState({ sudahDibayar: 0, perluDicek: 0 });
  const [tersedia, setTersedia] = useState(true);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState('');
  const [hasil, setHasil] = useState('');
  const [konfirmasi, setKonfirmasi] = useState<NotifikasiBank | null>(null);
  const [pasang, setPasang] = useState<NotifikasiBank | null>(null);
  const [invoice, setInvoice] = useState('');
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    if (tab === 'hp') return;
    setMemuat(true);
    setGalat('');
    try {
      const data = await client.daftar(tab, branchId || undefined);
      setItems(data.items);
      setJumlah(data.jumlah);
      setTersedia(data.tersedia);
    } catch (error) {
      setItems([]);
      setGalat(tr(pesanGalatBank(error)));
    } finally {
      setMemuat(false);
    }
  }, [client, tab, branchId]);

  useEffect(() => {
    void muat();
  }, [muat]);

  async function jalankan(aksi: () => Promise<unknown>, pesan: string) {
    setSibuk(true);
    setGalat('');
    setHasil('');
    try {
      await aksi();
      setHasil(pesan);
      setKonfirmasi(null);
      setPasang(null);
      setInvoice('');
      await muat();
    } catch (error) {
      setGalat(t(pesanGalatBank(error)));
    } finally {
      setSibuk(false);
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'sudah_dibayar', label: `${t('Sudah dibayar')}${jumlah.sudahDibayar ? ` (${jumlah.sudahDibayar})` : ''}` },
    { id: 'perlu_dicek', label: `${t('Perlu dicek')}${jumlah.perluDicek ? ` (${jumlah.perluDicek})` : ''}` },
    ...(bolehKelolaHp ? [{ id: 'hp' as const, label: t('HP bank') }] : []),
  ];

  return (
    <main className="mx-auto grid w-full max-w-4xl gap-4 px-4 py-5">
      <header className="grid gap-1">
        <h1 className="m-0 text-2xl font-semibold text-dd-ink">{t('Uang Masuk Bank')}</h1>
        <p className="m-0 text-[15px] text-dd-muted">
          {t('Notifikasi uang masuk dari HP bank cabang, dicocokkan otomatis dengan pesanan yang nominalnya sama persis.')}
        </p>
      </header>

      {cabangList.length > 1 && (
        <SelectInput label={t('Cabang')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          {roles.includes('SUPER_OWNER') && <option value="">{t('Semua cabang')}</option>}
          {cabangList.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectInput>
      )}

      <div role="tablist" aria-label={t('Uang Masuk Bank')} className="flex flex-wrap gap-2">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`min-h-11 rounded-full border px-4 text-[15px] font-semibold motion-safe:transition-colors ${
              tab === x.id ? 'border-dd-forest bg-dd-forest text-white' : 'border-dd-line bg-white text-dd-ink'
            }`}
          >
            {x.label}
          </button>
        ))}
      </div>

      {hasil && <Feedback kind="status">{hasil}</Feedback>}
      {galat && !konfirmasi && !pasang && <Feedback kind="error">{galat}</Feedback>}
      {!tersedia && tab !== 'hp' && <Feedback kind="warning">{t(PESAN_BANK_BELUM_SIAP)}</Feedback>}

      {tab === 'hp' ? (
        <DaftarHp client={client} branchId={branchId} cabangList={cabangList} />
      ) : (
        <>
          {memuat && items.length === 0 && <Skeleton label={t('Memuat uang masuk')} />}
          {!memuat && !galat && tersedia && items.length === 0 && (
            <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px] text-dd-muted">
              {tab === 'sudah_dibayar'
                ? t('Belum ada uang masuk yang menunggu konfirmasi.')
                : t('Tidak ada uang masuk yang perlu dicek.')}
            </p>
          )}
          {items.length > 0 && (
            <ul className="m-0 grid list-none gap-0 rounded-dd-lg border border-dd-line bg-white p-0">
              {items.map((n) => (
                <li key={n.id} className="grid gap-1 border-b border-dd-line px-4 py-3 last:border-b-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="m-0 text-lg font-semibold tabular-nums text-dd-ink">{formatRupiah(n.nominalRp)}</p>
                    <p className="m-0 text-sm text-dd-muted">
                      {n.aplikasi} · {jamWib(n.diterimaAt)}
                      {n.hpNama ? ` · ${n.hpNama}` : ''}
                    </p>
                  </div>
                  {n.pengirim && <p className="m-0 text-[15px] text-dd-ink">{t('Dari {nama}', { nama: n.pengirim })}</p>}
                  {n.pesanan ? (
                    <p className="m-0 break-words text-[15px] text-dd-ink">
                      {n.pesanan.customerName} · {n.pesanan.packageName ?? t('Paket')} · {n.pesanan.invoiceNumber}
                      <span className="text-dd-muted"> · {t('dipasangkan {nama}', { nama: n.dicocokkanOleh ?? '-' })}</span>
                    </p>
                  ) : n.kandidat.length > 1 ? (
                    <p className="m-0 text-[15px] text-dd-warning">{t('{n} pesanan bernominal sama. Pilih yang benar.', { n: n.kandidat.length })}</p>
                  ) : (
                    <p className="m-0 text-[15px] text-dd-muted">{t('Belum ada pesanan dengan nominal ini.')}</p>
                  )}
                  {n.teks && (
                    <details className="text-sm text-dd-muted">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center">{t('Teks notifikasi')}</summary>
                      <p className="m-0 break-words">{n.teks}</p>
                    </details>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {tab === 'sudah_dibayar' && n.pesanan && bolehPutus && (
                      <Button onClick={() => setKonfirmasi(n)}>{t('Konfirmasi')}</Button>
                    )}
                    {tab === 'sudah_dibayar' && !bolehPutus && (
                      <p className="m-0 text-sm text-dd-muted">{t('Konfirmasi dilakukan Manager atau Super Owner.')}</p>
                    )}
                    {tab === 'sudah_dibayar' && bolehPasang && (
                      <Button variant="ghost" disabled={sibuk} onClick={() => void jalankan(() => client.bukaLagi(n.id), t('Pasangan dilepas. Uang masuk kembali ke Perlu dicek.'))}>
                        {t('Lepas pasangan')}
                      </Button>
                    )}
                    {tab === 'perlu_dicek' && bolehPasang && (
                      <>
                        <Button variant="secondary" onClick={() => { setPasang(n); setInvoice(n.kandidat[0]?.invoiceNumber ?? ''); }}>
                          {t('Pasangkan')}
                        </Button>
                        <Button variant="ghost" disabled={sibuk} onClick={() => void jalankan(() => client.bukanPenjualan(n.id), t('Ditandai bukan penjualan.'))}>
                          {t('Bukan penjualan')}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Modal
        open={Boolean(konfirmasi)}
        title={t('Konfirmasi pembayaran')}
        onClose={() => { setKonfirmasi(null); setGalat(''); }}
        busy={sibuk}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={sibuk} onClick={() => setKonfirmasi(null)}>
              {t('Batal')}
            </Button>
            <Button
              loading={sibuk}
              onClick={() =>
                konfirmasi?.pesanan &&
                void jalankan(() => client.konfirmasi(konfirmasi.pesanan!.id), t('Pembayaran dikonfirmasi. Paket member sudah aktif.'))
              }
            >
              {t('Konfirmasi')}
            </Button>
          </div>
        }
      >
        {galat && <Feedback kind="error">{galat}</Feedback>}
        {konfirmasi?.pesanan && (
          <p className="m-0 text-[15px] text-dd-ink">
            {t('Pesanan {invoice} atas nama {nama} senilai {nominal} akan dinyatakan lunas dan paketnya aktif.', {
              invoice: konfirmasi.pesanan.invoiceNumber,
              nama: konfirmasi.pesanan.customerName,
              nominal: formatRupiah(konfirmasi.pesanan.totalAmountRp),
            })}
          </p>
        )}
      </Modal>

      <Modal
        open={Boolean(pasang)}
        title={t('Pasangkan dengan pesanan')}
        onClose={() => { setPasang(null); setGalat(''); }}
        busy={sibuk}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={sibuk} onClick={() => setPasang(null)}>
              {t('Batal')}
            </Button>
            <Button
              loading={sibuk}
              disabled={!invoice.trim()}
              onClick={() => pasang && void jalankan(() => client.pasangkan(pasang.id, invoice.trim()), t('Uang masuk dipasangkan. Pesanan pindah ke Sudah dibayar.'))}
            >
              {t('Pasangkan')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          {galat && <Feedback kind="error">{galat}</Feedback>}
          {pasang && (
            <p className="m-0 text-[15px] text-dd-ink">
              {t('Uang masuk {nominal} pada {jam}.', { nominal: formatRupiah(pasang.nominalRp), jam: jamWib(pasang.diterimaAt) })}
            </p>
          )}
          {pasang && pasang.kandidat.length > 0 && (
            <fieldset className="m-0 grid gap-1 border-0 p-0">
              <legend className="mb-1 text-sm font-semibold text-dd-ink">{t('Pesanan bernominal sama')}</legend>
              {pasang.kandidat.map((k) => (
                <label key={k.id} className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] text-dd-ink">
                  <input type="radio" name="kandidat" checked={invoice === k.invoiceNumber} onChange={() => setInvoice(k.invoiceNumber)} className="size-4" />
                  <span className="break-words">
                    {k.customerName} · {k.invoiceNumber} · {jamWib(k.createdAt)}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <TextInput label={t('Nomor invoice')} value={invoice} onChange={(e) => setInvoice(e.target.value)} />
        </div>
      </Modal>
    </main>
  );
}

function DaftarHp({
  client,
  branchId,
  cabangList,
}: {
  client: NotifikasiBankClient;
  branchId: string;
  cabangList: ReadonlyArray<{ id: string; name: string }>;
}) {
  const { t } = useBahasa();
  const [items, setItems] = useState<HpBank[]>([]);
  const [galat, setGalat] = useState('');
  const [memuat, setMemuat] = useState(false);
  const [cabut, setCabut] = useState<HpBank | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    if (!branchId) return;
    setMemuat(true);
    setGalat('');
    try {
      const data = await client.daftarHp(branchId);
      setItems(data.items);
      if (!data.tersedia) setGalat(tr(PESAN_BANK_BELUM_SIAP));
    } catch (error) {
      setGalat(tr(pesanGalatBank(error)));
    } finally {
      setMemuat(false);
    }
  }, [client, branchId]);

  useEffect(() => {
    void muat();
  }, [muat]);

  if (!branchId)
    return <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px] text-dd-muted">{t('Pilih cabang untuk melihat HP bank-nya.')}</p>;

  return (
    <section className="grid gap-3" aria-label={t('HP bank')}>
      <p className="m-0 text-[15px] text-dd-muted">
        {t('Untuk menambah HP: pasang aplikasi Daily Dose HP Bank di HP itu, masuk sebagai Owner atau Super Owner, lalu klik Hubungkan HP ini.')}
      </p>
      {galat && <Feedback kind="error">{galat}</Feedback>}
      {memuat && items.length === 0 && <Skeleton label={t('Memuat HP bank')} />}
      {!memuat && !galat && items.length === 0 && (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px] text-dd-muted">
          {t('Belum ada HP yang terhubung untuk {cabang}.', { cabang: cabangList.find((b) => b.id === branchId)?.name ?? '-' })}
        </p>
      )}
      {items.length > 0 && (
        <ul className="m-0 grid list-none gap-0 rounded-dd-lg border border-dd-line bg-white p-0">
          {items.map((hp) => {
            const diam = !hp.terakhirAktifAt || Date.now() - new Date(hp.terakhirAktifAt).getTime() > 24 * 3_600_000;
            return (
              <li key={hp.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-dd-line px-4 py-3 last:border-b-0">
                <div className="grid min-w-0 gap-0.5">
                  <p className="m-0 text-[15px] font-semibold text-dd-ink">{hp.nama}</p>
                  <p className={`m-0 text-sm ${diam ? 'font-semibold text-dd-danger' : 'text-dd-muted'}`}>
                    {t('Terakhir aktif {jam}', { jam: jamWib(hp.terakhirAktifAt) })}
                  </p>
                  <p className="m-0 text-sm text-dd-muted">
                    {t('Dihubungkan {nama} · {jam}', { nama: hp.dibuatOlehNama ?? '-', jam: jamWib(hp.createdAt) })}
                  </p>
                </div>
                <Button variant="danger" onClick={() => setCabut(hp)}>
                  {t('Cabut')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Modal
        open={Boolean(cabut)}
        title={t('Cabut HP bank')}
        onClose={() => setCabut(null)}
        busy={sibuk}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={sibuk} onClick={() => setCabut(null)}>
              {t('Batal')}
            </Button>
            <Button
              variant="danger"
              loading={sibuk}
              onClick={async () => {
                if (!cabut) return;
                setSibuk(true);
                try {
                  await client.cabutHp(cabut.id);
                  setCabut(null);
                  await muat();
                } catch (error) {
                  setGalat(t(pesanGalatBank(error)));
                } finally {
                  setSibuk(false);
                }
              }}
            >
              {t('Cabut')}
            </Button>
          </div>
        }
      >
        <p className="m-0 text-[15px] text-dd-ink">
          {t('{nama} tidak bisa lagi mengirim notifikasi. Untuk memakainya lagi, hubungkan ulang dari HP itu.', { nama: cabut?.nama ?? '' })}
        </p>
      </Modal>
    </section>
  );
}
