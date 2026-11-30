'use client';

import Link from 'next/link';
import { ChevronRight, QrCode, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  browserSosialClient,
  sosialFailure,
  type MemberPublik,
  type MemberSekelas,
  type RingkasanSosial,
  type SosialClient,
} from '@/api-clients/sosial-client';
import { Button } from '../../components/actions';
import { Feedback, Skeleton } from '../../ui';
import { localeIntl, useBahasa } from '../../lib/bahasa';

export type TabTeman = 'sekelas' | 'ajakan' | 'teman';
const TAB: Array<{ id: TabTeman; label: string }> = [
  { id: 'sekelas', label: 'Sekelas' },
  { id: 'ajakan', label: 'Ajakan' },
  { id: 'teman', label: 'Teman' },
];
const JEDA_MUAT_MS = 15_000;

const tanggalKelas = (iso: string, locale = 'id-ID') =>
  new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(iso));
const waktuPesan = (iso: string, locale = 'id-ID') => {
  const d = new Date(iso);
  const hariIni = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat(locale, hariIni ? { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' } : { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }).format(d);
};

export function Avatar({ m, besar = false }: { m: Pick<MemberPublik, 'inisial'>; besar?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-dd-success-soft font-semibold text-dd-forest ${besar ? 'size-12 text-base' : 'size-10 text-sm'}`}
    >
      {m.inisial}
    </span>
  );
}

function Baris({ m, keterangan, children }: { m: MemberPublik; keterangan: string; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
      <Avatar m={m} />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-semibold text-dd-ink">{m.nama}</span>
        <span className="block text-sm text-dd-muted">{keterangan}</span>
      </span>
      {children && <span className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">{children}</span>}
    </li>
  );
}

/**
 * Teman member: kenalan dengan member yang sekelas (check-in di kelas yang sama, 7 hari terakhir),
 * ajakan berteman, dan daftar teman untuk chat. Hanya nama, inisial, dan tahun bergabung yang
 * terlihat oleh member lain.
 */
export function TemanView({ client = browserSosialClient, tabAwal }: { client?: SosialClient; tabAwal?: TabTeman }) {
  const { t, bahasa } = useBahasa();
  const [tab, setTab] = useState<TabTeman>(() => {
    if (tabAwal) return tabAwal;
    if (typeof window === 'undefined') return 'sekelas';
    const q = new URLSearchParams(window.location.search).get('tab');
    return q === 'ajakan' || q === 'teman' ? q : 'sekelas';
  });
  const [data, setData] = useState<RingkasanSosial | null>(null);
  const [gagal, setGagal] = useState('');
  const [pesan, setPesan] = useState('');
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [lihatBlokir, setLihatBlokir] = useState(false);
  const tabRefs = useRef<Record<TabTeman, HTMLButtonElement | null>>({ sekelas: null, ajakan: null, teman: null });

  const muat = useCallback(async () => {
    try {
      setData(await client.ringkasan());
      setGagal('');
    } catch (error) {
      setGagal(t(sosialFailure(error, 'Daftar teman belum dapat dimuat. Muat ulang halaman.')));
    }
  }, [client]);

  useEffect(() => {
    void muat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void muat();
    }, JEDA_MUAT_MS);
    return () => window.clearInterval(timer);
  }, [muat]);

  const pilihTab = (pilihan: TabTeman) => {
    setTab(pilihan);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', pilihan);
    window.history.replaceState(null, '', url);
  };

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const arah = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!arah) return;
    e.preventDefault();
    const next = TAB[(i + arah + TAB.length) % TAB.length]!.id;
    pilihTab(next);
    tabRefs.current[next]?.focus();
  };

  const aksi = async (kunci: string, jalan: () => Promise<unknown>, berhasil: string) => {
    if (sibuk) return;
    setSibuk(kunci);
    setGagal('');
    try {
      await jalan();
      setPesan(berhasil);
      await muat();
    } catch (error) {
      setGagal(t(sosialFailure(error, 'Belum berhasil. Coba lagi.')));
    } finally {
      setSibuk(null);
    }
  };

  const jumlahAjakan = data?.ajakanMasuk.length ?? 0;

  return (
    <section aria-labelledby="teman-title" className="mx-auto max-w-2xl space-y-5 px-4 py-6 font-sans sm:px-0">
      <header>
        <h1 id="teman-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink">
          {t('Teman')}
        </h1>
        <p className="m-0 mt-1 text-[15px] text-dd-muted">{t('Kenalan dengan member yang satu kelas dengan Anda, lalu saling kirim pesan.')}</p>
      </header>

      {gagal && <Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback>}
      {pesan && <Feedback kind="status" onDismiss={() => setPesan('')}>{pesan}</Feedback>}

      <div role="tablist" aria-label={t('Bagian teman')} className="grid grid-cols-3 gap-1 rounded-dd-lg bg-dd-surface-muted p-1">
        {TAB.map((tb, i) => {
          const angka = tb.id === 'ajakan' ? jumlahAjakan : tb.id === 'teman' ? (data?.belumDibaca ?? 0) : 0;
          return (
            <button
              key={tb.id}
              ref={(el) => {
                tabRefs.current[tb.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tb.id}`}
              aria-selected={tab === tb.id}
              aria-controls={`panel-${tb.id}`}
              tabIndex={tab === tb.id ? 0 : -1}
              onClick={() => pilihTab(tb.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-dd-md px-1 text-[13px] font-semibold sm:px-2 sm:text-sm ${tab === tb.id ? 'bg-white text-dd-forest shadow-dd-soft' : 'text-dd-muted hover:text-dd-forest'}`}
            >
              {t(tb.label)}
              {angka > 0 && (
                <span className="rounded-full bg-dd-brass px-1.5 py-0.5 text-xs font-bold leading-none text-white" aria-label={t('{n} baru', { n: angka })}>
                  {angka}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!data && !gagal ? (
        <Skeleton label={t('Memuat teman')} />
      ) : data && !data.siap ? (
        <Feedback kind="info">{t('Fitur teman belum aktif di studio ini. Coba lagi nanti.')}</Feedback>
      ) : data ? (
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-4">
          {tab === 'sekelas' && (
            <>
              <div className="flex items-start justify-between gap-4 rounded-dd-lg border border-dd-line bg-white p-4">
                <span id="tampil-label" className="min-w-0">
                  <span className="block font-semibold text-dd-ink">{t('Tampilkan saya ke member lain')}</span>
                  <span className="mt-0.5 block text-sm text-dd-muted">
                    {t('Member yang sekelas hanya melihat nama, inisial, dan tahun bergabung Anda. Tanpa foto, nomor HP, atau email.')}
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={data.tampil}
                  aria-labelledby="tampil-label"
                  disabled={sibuk === 'tampil'}
                  onClick={() => void aksi('tampil', () => client.aturTampil(!data.tampil), data.tampil ? t('Anda tidak lagi terlihat oleh member lain.') : t('Sekarang member sekelas bisa melihat Anda.'))}
                  className={`relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border-2 transition-colors motion-reduce:transition-none ${data.tampil ? 'border-dd-forest bg-dd-forest' : 'border-dd-border-interactive bg-dd-surface-muted'}`}
                >
                  <span className="sr-only">{data.tampil ? t('Aktif||sakelar') : t('Mati')}</span>
                  <span
                    aria-hidden="true"
                    className={`inline-block size-8 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${data.tampil ? 'translate-x-[26px]' : 'translate-x-[2px]'}`}
                  />
                </button>
              </div>
              <SekelasDaftar data={data} sibuk={sibuk} aksi={aksi} client={client} />
            </>
          )}

          {tab === 'ajakan' && (
            <>
              <section aria-labelledby="ajakan-masuk" className="space-y-2">
                <h2 id="ajakan-masuk" className="m-0 text-lg font-semibold text-dd-ink">{t('Ajakan untuk Anda')}</h2>
                {data.ajakanMasuk.length === 0 ? (
                  <p className="m-0 text-[15px] text-dd-muted">{t('Belum ada ajakan berteman.')}</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                    {data.ajakanMasuk.map((a) => (
                      <Baris key={a.id} m={a.dari} keterangan={t('Bergabung {tahun}', { tahun: a.dari.tahunBergabung })}>
                        <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `tolak:${a.id}`} loadingLabel={t('Menghapus...')} onClick={() => void aksi(`tolak:${a.id}`, () => client.tolak(a.id), t('Ajakan dihapus.'))}>
                          {t('Hapus')}
                        </Button>
                        <Button size="sm" disabled={Boolean(sibuk)} loading={sibuk === `terima:${a.id}`} loadingLabel={t('Menerima...')} onClick={() => void aksi(`terima:${a.id}`, () => client.terima(a.id), t('Anda sekarang berteman dengan {nama}.', { nama: a.dari.nama }))}>
                          {t('Terima')}
                        </Button>
                      </Baris>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="ajakan-keluar" className="space-y-2">
                <h2 id="ajakan-keluar" className="m-0 text-lg font-semibold text-dd-ink">{t('Ajakan yang Anda kirim')}</h2>
                {data.ajakanTerkirim.length === 0 ? (
                  <p className="m-0 text-[15px] text-dd-muted">{t('Tidak ada ajakan yang menunggu.')}</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                    {data.ajakanTerkirim.map((a) => (
                      <Baris key={a.id} m={a.ke} keterangan={t('Menunggu jawaban')}>
                        <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `batal:${a.id}`} loadingLabel={t('Membatalkan...')} onClick={() => void aksi(`batal:${a.id}`, () => client.batal(a.id), t('Ajakan dibatalkan.'))}>
                          {t('Batalkan ajakan')}
                        </Button>
                      </Baris>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {tab === 'teman' && (
            <>
              {data.teman.length === 0 ? (
                <div className="rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
                  <Users className="mb-2 size-6 text-dd-forest" aria-hidden="true" />
                  <p className="m-0">{t('Belum ada teman. Ajak member yang sekelas dengan Anda dari tab Sekelas.')}</p>
                </div>
              ) : (
                <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                  {data.teman.map((tm) => (
                    <li key={tm.id}>
                      <Link href={`/account/teman/${tm.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 no-underline hover:bg-dd-surface-muted">
                        <Avatar m={tm} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-semibold text-dd-ink">{tm.nama}</span>
                            {tm.pesanTerakhir && <span className="shrink-0 text-xs text-dd-muted">{waktuPesan(tm.pesanTerakhir.dikirimPada, localeIntl(bahasa))}</span>}
                          </span>
                          <span className={`block truncate text-sm ${tm.belumDibaca ? 'font-semibold text-dd-ink' : 'text-dd-muted'}`}>
                            {tm.pesanTerakhir ? `${tm.pesanTerakhir.dariSaya ? t('Anda: ') : ''}${tm.pesanTerakhir.isi}` : t('Belum ada pesan. Sapa duluan.')}
                          </span>
                        </span>
                        {tm.belumDibaca > 0 && (
                          <span className="rounded-full bg-dd-forest px-2 py-0.5 text-xs font-bold text-white" aria-label={t('{n} pesan belum dibaca', { n: tm.belumDibaca })}>
                            {tm.belumDibaca}
                          </span>
                        )}
                        <ChevronRight className="size-4 shrink-0 text-dd-muted" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <Button variant="link" onClick={() => setLihatBlokir((v) => !v)} aria-expanded={lihatBlokir}>
                  {lihatBlokir ? t('Sembunyikan member yang diblokir') : t('Lihat member yang diblokir ({n})', { n: data.diblokir.length })}
                </Button>
                {lihatBlokir && (
                  data.diblokir.length === 0 ? (
                    <p className="m-0 mt-2 text-[15px] text-dd-muted">{t('Tidak ada member yang Anda blokir.')}</p>
                  ) : (
                    <ul className="m-0 mt-2 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                      {data.diblokir.map((b) => (
                        <Baris key={b.id} m={b} keterangan={t('Diblokir')}>
                          <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `buka:${b.id}`} loadingLabel={t('Membuka...')} onClick={() => void aksi(`buka:${b.id}`, () => client.bukaBlokir(b.id), t('Blokir {nama} dibuka.', { nama: b.nama }))}>
                            {t('Buka blokir')}
                          </Button>
                        </Baris>
                      ))}
                    </ul>
                  )
                )}
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

function SekelasDaftar({
  data,
  sibuk,
  aksi,
  client,
}: {
  data: RingkasanSosial;
  sibuk: string | null;
  aksi: (kunci: string, jalan: () => Promise<unknown>, berhasil: string) => Promise<void>;
  client: SosialClient;
}) {
  const { t, bahasa } = useBahasa();
  if (!data.tampil)
    return (
      <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        {t('Nyalakan “Tampilkan saya ke member lain” untuk melihat dan mengajak member yang sekelas dengan Anda.')}
      </p>
    );
  if (data.kelasTerhadiri === 0)
    return (
      <div className="rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        <p className="m-0">{t('Belum ada kelas yang Anda hadiri dalam 7 hari terakhir. Setelah check-in di kelas, member yang ikut kelas yang sama muncul di sini.')}</p>
        <Link href="/account" className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-dd-forest">
          <QrCode className="size-4" aria-hidden="true" />
          {t('Buka QR check-in di Beranda')}
        </Link>
      </div>
    );
  if (data.sekelas.length === 0)
    return (
      <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        {t('Belum ada member lain dari kelas Anda (7 hari terakhir) yang menyalakan “Tampilkan saya”.')}
      </p>
    );
  return (
    <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0" aria-label={t('Member sekelas')}>
      {data.sekelas.map((m: MemberSekelas) => (
        <Baris key={m.id} m={m} keterangan={`${m.kelasTerakhir.nama}, ${tanggalKelas(m.kelasTerakhir.mulai, localeIntl(bahasa))} · ${t('bergabung {tahun}', { tahun: m.tahunBergabung })}`}>
          {m.hubungan === 'TEMAN' ? (
            <Link href={`/account/teman/${m.id}`} className="inline-flex min-h-11 items-center rounded-dd-md border border-dd-border-interactive px-4 text-sm font-semibold text-dd-forest no-underline">
              {t('Kirim pesan')}
            </Link>
          ) : m.hubungan === 'AJAKAN_MASUK' && m.ajakanId ? (
            <Button size="sm" disabled={Boolean(sibuk)} loading={sibuk === `terima:${m.ajakanId}`} loadingLabel={t('Menerima...')} onClick={() => void aksi(`terima:${m.ajakanId}`, () => client.terima(m.ajakanId!), t('Anda sekarang berteman dengan {nama}.', { nama: m.nama }))}>
              {t('Terima ajakan')}
            </Button>
          ) : m.hubungan === 'MENUNGGU' ? (
            <span className="inline-flex min-h-11 items-center text-sm font-semibold text-dd-muted">{t('Menunggu')}</span>
          ) : (
            <Button size="sm" leadingIcon={<UserPlus className="size-4" aria-hidden="true" />} disabled={Boolean(sibuk)} loading={sibuk === `ajak:${m.id}`} loadingLabel={t('Mengirim...')} onClick={() => void aksi(`ajak:${m.id}`, () => client.ajak(m.id), t('Ajakan terkirim ke {nama}.', { nama: m.nama }))}>
              {t('Ajak berteman')}
            </Button>
          )}
        </Baris>
      ))}
    </ul>
  );
}
