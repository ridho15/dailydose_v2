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

export type TabTeman = 'sekelas' | 'ajakan' | 'teman';
const TAB: Array<{ id: TabTeman; label: string }> = [
  { id: 'sekelas', label: 'Sekelas' },
  { id: 'ajakan', label: 'Ajakan' },
  { id: 'teman', label: 'Teman' },
];
const JEDA_MUAT_MS = 15_000;

const tanggalKelas = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(iso));
const waktuPesan = (iso: string) => {
  const d = new Date(iso);
  const hariIni = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat('id-ID', hariIni ? { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' } : { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }).format(d);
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
  const [tab, setTab] = useState<TabTeman>(() => {
    if (tabAwal) return tabAwal;
    if (typeof window === 'undefined') return 'sekelas';
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'ajakan' || t === 'teman' ? t : 'sekelas';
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
      setGagal(sosialFailure(error, 'Daftar teman belum dapat dimuat. Muat ulang halaman.'));
    }
  }, [client]);

  useEffect(() => {
    void muat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void muat();
    }, JEDA_MUAT_MS);
    return () => window.clearInterval(timer);
  }, [muat]);

  const pilihTab = (t: TabTeman) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', t);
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
      setGagal(sosialFailure(error, 'Belum berhasil. Coba lagi.'));
    } finally {
      setSibuk(null);
    }
  };

  const jumlahAjakan = data?.ajakanMasuk.length ?? 0;

  return (
    <section aria-labelledby="teman-title" className="mx-auto max-w-2xl space-y-5 px-4 py-6 font-sans sm:px-0">
      <header>
        <h1 id="teman-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink">
          Teman
        </h1>
        <p className="m-0 mt-1 text-[15px] text-dd-muted">Kenalan dengan member yang satu kelas dengan Anda, lalu saling kirim pesan.</p>
      </header>

      {gagal && <Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback>}
      {pesan && <Feedback kind="status" onDismiss={() => setPesan('')}>{pesan}</Feedback>}

      <div role="tablist" aria-label="Bagian teman" className="grid grid-cols-3 gap-1 rounded-dd-lg bg-dd-surface-muted p-1">
        {TAB.map((t, i) => {
          const angka = t.id === 'ajakan' ? jumlahAjakan : t.id === 'teman' ? (data?.belumDibaca ?? 0) : 0;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => pilihTab(t.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-dd-md px-2 text-sm font-semibold ${tab === t.id ? 'bg-white text-dd-forest shadow-dd-soft' : 'text-dd-muted hover:text-dd-forest'}`}
            >
              {t.label}
              {angka > 0 && (
                <span className="rounded-full bg-dd-brass px-1.5 py-0.5 text-xs font-bold leading-none text-white" aria-label={`${angka} baru`}>
                  {angka}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!data && !gagal ? (
        <Skeleton label="Memuat teman" />
      ) : data && !data.siap ? (
        <Feedback kind="info">Fitur teman belum aktif di studio ini. Coba lagi nanti.</Feedback>
      ) : data ? (
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-4">
          {tab === 'sekelas' && (
            <>
              <div className="flex items-start justify-between gap-4 rounded-dd-lg border border-dd-line bg-white p-4">
                <span id="tampil-label" className="min-w-0">
                  <span className="block font-semibold text-dd-ink">Tampilkan saya ke member lain</span>
                  <span className="mt-0.5 block text-sm text-dd-muted">
                    Member yang sekelas hanya melihat nama, inisial, dan tahun bergabung Anda. Tanpa foto, nomor HP, atau email.
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={data.tampil}
                  aria-labelledby="tampil-label"
                  disabled={sibuk === 'tampil'}
                  onClick={() => void aksi('tampil', () => client.aturTampil(!data.tampil), data.tampil ? 'Anda tidak lagi terlihat oleh member lain.' : 'Sekarang member sekelas bisa melihat Anda.')}
                  className={`relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border-2 transition-colors motion-reduce:transition-none ${data.tampil ? 'border-dd-forest bg-dd-forest' : 'border-dd-border-interactive bg-dd-surface-muted'}`}
                >
                  <span className="sr-only">{data.tampil ? 'Aktif' : 'Mati'}</span>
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
                <h2 id="ajakan-masuk" className="m-0 text-lg font-semibold text-dd-ink">Ajakan untuk Anda</h2>
                {data.ajakanMasuk.length === 0 ? (
                  <p className="m-0 text-[15px] text-dd-muted">Belum ada ajakan berteman.</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                    {data.ajakanMasuk.map((a) => (
                      <Baris key={a.id} m={a.dari} keterangan={`Bergabung ${a.dari.tahunBergabung}`}>
                        <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `tolak:${a.id}`} loadingLabel="Menghapus..." onClick={() => void aksi(`tolak:${a.id}`, () => client.tolak(a.id), 'Ajakan dihapus.')}>
                          Hapus
                        </Button>
                        <Button size="sm" disabled={Boolean(sibuk)} loading={sibuk === `terima:${a.id}`} loadingLabel="Menerima..." onClick={() => void aksi(`terima:${a.id}`, () => client.terima(a.id), `Anda sekarang berteman dengan ${a.dari.nama}.`)}>
                          Terima
                        </Button>
                      </Baris>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="ajakan-keluar" className="space-y-2">
                <h2 id="ajakan-keluar" className="m-0 text-lg font-semibold text-dd-ink">Ajakan yang Anda kirim</h2>
                {data.ajakanTerkirim.length === 0 ? (
                  <p className="m-0 text-[15px] text-dd-muted">Tidak ada ajakan yang menunggu.</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                    {data.ajakanTerkirim.map((a) => (
                      <Baris key={a.id} m={a.ke} keterangan="Menunggu jawaban">
                        <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `batal:${a.id}`} loadingLabel="Membatalkan..." onClick={() => void aksi(`batal:${a.id}`, () => client.batal(a.id), 'Ajakan dibatalkan.')}>
                          Batalkan ajakan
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
                  <p className="m-0">Belum ada teman. Ajak member yang sekelas dengan Anda dari tab Sekelas.</p>
                </div>
              ) : (
                <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                  {data.teman.map((t) => (
                    <li key={t.id}>
                      <Link href={`/account/teman/${t.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 no-underline hover:bg-dd-surface-muted">
                        <Avatar m={t} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-semibold text-dd-ink">{t.nama}</span>
                            {t.pesanTerakhir && <span className="shrink-0 text-xs text-dd-muted">{waktuPesan(t.pesanTerakhir.dikirimPada)}</span>}
                          </span>
                          <span className={`block truncate text-sm ${t.belumDibaca ? 'font-semibold text-dd-ink' : 'text-dd-muted'}`}>
                            {t.pesanTerakhir ? `${t.pesanTerakhir.dariSaya ? 'Anda: ' : ''}${t.pesanTerakhir.isi}` : 'Belum ada pesan. Sapa duluan.'}
                          </span>
                        </span>
                        {t.belumDibaca > 0 && (
                          <span className="rounded-full bg-dd-forest px-2 py-0.5 text-xs font-bold text-white" aria-label={`${t.belumDibaca} pesan belum dibaca`}>
                            {t.belumDibaca}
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
                  {lihatBlokir ? 'Sembunyikan member yang diblokir' : `Lihat member yang diblokir (${data.diblokir.length})`}
                </Button>
                {lihatBlokir && (
                  data.diblokir.length === 0 ? (
                    <p className="m-0 mt-2 text-[15px] text-dd-muted">Tidak ada member yang Anda blokir.</p>
                  ) : (
                    <ul className="m-0 mt-2 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0">
                      {data.diblokir.map((b) => (
                        <Baris key={b.id} m={b} keterangan="Diblokir">
                          <Button size="sm" variant="secondary" disabled={Boolean(sibuk)} loading={sibuk === `buka:${b.id}`} loadingLabel="Membuka..." onClick={() => void aksi(`buka:${b.id}`, () => client.bukaBlokir(b.id), `Blokir ${b.nama} dibuka.`)}>
                            Buka blokir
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
  if (!data.tampil)
    return (
      <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        Nyalakan &ldquo;Tampilkan saya ke member lain&rdquo; untuk melihat dan mengajak member yang sekelas dengan Anda.
      </p>
    );
  if (data.kelasTerhadiri === 0)
    return (
      <div className="rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        <p className="m-0">Belum ada kelas yang Anda hadiri dalam 7 hari terakhir. Setelah check-in di kelas, member yang ikut kelas yang sama muncul di sini.</p>
        <Link href="/account" className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-dd-forest">
          <QrCode className="size-4" aria-hidden="true" />
          Buka QR check-in di Beranda
        </Link>
      </div>
    );
  if (data.sekelas.length === 0)
    return (
      <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
        Belum ada member lain dari kelas Anda (7 hari terakhir) yang menyalakan &ldquo;Tampilkan saya&rdquo;.
      </p>
    );
  return (
    <ul className="m-0 list-none divide-y divide-dd-line/70 rounded-dd-lg border border-dd-line bg-white p-0" aria-label="Member sekelas">
      {data.sekelas.map((m: MemberSekelas) => (
        <Baris key={m.id} m={m} keterangan={`${m.kelasTerakhir.nama}, ${tanggalKelas(m.kelasTerakhir.mulai)} · bergabung ${m.tahunBergabung}`}>
          {m.hubungan === 'TEMAN' ? (
            <Link href={`/account/teman/${m.id}`} className="inline-flex min-h-11 items-center rounded-dd-md border border-dd-border-interactive px-4 text-sm font-semibold text-dd-forest no-underline">
              Kirim pesan
            </Link>
          ) : m.hubungan === 'AJAKAN_MASUK' && m.ajakanId ? (
            <Button size="sm" disabled={Boolean(sibuk)} loading={sibuk === `terima:${m.ajakanId}`} loadingLabel="Menerima..." onClick={() => void aksi(`terima:${m.ajakanId}`, () => client.terima(m.ajakanId!), `Anda sekarang berteman dengan ${m.nama}.`)}>
              Terima ajakan
            </Button>
          ) : m.hubungan === 'MENUNGGU' ? (
            <span className="inline-flex min-h-11 items-center text-sm font-semibold text-dd-muted">Menunggu</span>
          ) : (
            <Button size="sm" leadingIcon={<UserPlus className="size-4" aria-hidden="true" />} disabled={Boolean(sibuk)} loading={sibuk === `ajak:${m.id}`} loadingLabel="Mengirim..." onClick={() => void aksi(`ajak:${m.id}`, () => client.ajak(m.id), `Ajakan terkirim ke ${m.nama}.`)}>
              Ajak berteman
            </Button>
          )}
        </Baris>
      ))}
    </ul>
  );
}
