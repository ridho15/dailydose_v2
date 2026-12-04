'use client';

import Link from 'next/link';
import { ArrowLeft, MoreVertical, SendHorizontal } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserSosialClient, sosialFailure, type Percakapan, type SosialClient } from '@/api-clients/sosial-client';
import { Button, IconButton } from '../../../components/actions';
import { Modal } from '../../../components/app-feedback';
import { Feedback, Skeleton } from '../../../ui';
import { Avatar } from '../teman-view';
import { localeIntl, useBahasa } from '../../../lib/bahasa';

const JEDA_MUAT_MS = 5_000;
const MAKS = 1000;
const jam = (iso: string, locale = 'id-ID') =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(iso));

type Konfirmasi = 'hapus' | 'blokir' | 'lapor' | null;

/** Chat dengan satu teman: pesan teks, "Dibaca", dan menu Hapus dari teman / Blokir / Laporkan. */
export function ChatView({ lawanId, client = browserSosialClient }: { lawanId: string; client?: SosialClient }) {
  const router = useRouter();
  const { t, bahasa } = useBahasa();
  const [data, setData] = useState<Percakapan | null>(null);
  const [gagal, setGagal] = useState('');
  const [teks, setTeks] = useState('');
  const [kirim, setKirim] = useState(false);
  const [menu, setMenu] = useState(false);
  const [konfirmasi, setKonfirmasi] = useState<Konfirmasi>(null);
  const [alasan, setAlasan] = useState('');
  const [galatDialog, setGalatDialog] = useState('');
  const [sibukDialog, setSibukDialog] = useState(false);
  const bawah = useRef<HTMLDivElement>(null);
  const tombolMenu = useRef<HTMLButtonElement>(null);
  const panelMenu = useRef<HTMLDivElement>(null);
  const jumlahPesan = useRef(0);

  const muat = useCallback(async () => {
    try {
      setData(await client.percakapan(lawanId));
      setGagal('');
    } catch (error) {
      setGagal(t(sosialFailure(error, 'Percakapan belum dapat dimuat. Muat ulang halaman.')));
    }
  }, [client, lawanId]);

  useEffect(() => {
    void muat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void muat();
    }, JEDA_MUAT_MS);
    return () => window.clearInterval(timer);
  }, [muat]);

  useLayoutEffect(() => {
    const n = data?.pesan.length ?? 0;
    if (n !== jumlahPesan.current) bawah.current?.scrollIntoView?.({ block: 'end' });
    jumlahPesan.current = n;
  }, [data]);

  useEffect(() => {
    if (!menu) return;
    panelMenu.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const tutup = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(false);
        tombolMenu.current?.focus();
      }
    };
    const luar = (e: PointerEvent) => {
      if (!panelMenu.current?.contains(e.target as Node) && !tombolMenu.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener('keydown', tutup);
    window.addEventListener('pointerdown', luar);
    return () => {
      window.removeEventListener('keydown', tutup);
      window.removeEventListener('pointerdown', luar);
    };
  }, [menu]);

  const kirimPesan = async () => {
    const isi = teks.trim();
    if (!isi || kirim) return;
    if (isi.length > MAKS) {
      setGagal(t('Pesan paling banyak 1.000 karakter. Persingkat pesan Anda.'));
      return;
    }
    setKirim(true);
    try {
      const baru = await client.kirimPesan(lawanId, isi);
      setTeks('');
      setData((d) => (d ? { ...d, pesan: [...d.pesan, baru] } : d));
      setGagal('');
    } catch (error) {
      setGagal(t(sosialFailure(error, 'Pesan belum terkirim. Coba lagi.')));
    } finally {
      setKirim(false);
    }
  };

  const tutupDialog = () => {
    if (sibukDialog) return;
    setKonfirmasi(null);
    setGalatDialog('');
    tombolMenu.current?.focus();
  };

  const jalankan = async () => {
    if (sibukDialog || !konfirmasi) return;
    if (konfirmasi === 'lapor' && (alasan.trim().length < 5 || alasan.trim().length > 500)) {
      setGalatDialog(t('Tulis alasan laporan 5 sampai 500 karakter.'));
      return;
    }
    setSibukDialog(true);
    setGalatDialog('');
    try {
      if (konfirmasi === 'hapus') await client.hapusTeman(lawanId);
      if (konfirmasi === 'blokir') await client.blokir(lawanId);
      if (konfirmasi === 'lapor') await client.laporkan(lawanId, alasan.trim());
      setKonfirmasi(null);
      router.push('/account/teman?tab=teman');
    } catch (error) {
      setGalatDialog(t(sosialFailure(error, 'Belum berhasil. Coba lagi.')));
    } finally {
      setSibukDialog(false);
    }
  };

  const terakhirMilikSaya = data ? [...data.pesan].reverse().find((p) => p.dariSaya) : undefined;
  const nama = data?.lawan.nama ?? t('Teman');

  return (
    <section aria-labelledby="chat-title" className="mx-auto flex min-h-[70dvh] max-w-2xl flex-col font-sans">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-dd-line bg-white px-2 py-2">
        <Link href="/account/teman?tab=teman" aria-label={t('Kembali ke daftar teman')} className="inline-flex size-11 items-center justify-center rounded-dd-md text-dd-forest hover:bg-dd-surface-muted">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </Link>
        {data && <Avatar m={data.lawan} />}
        <h1 id="chat-title" className="m-0 min-w-0 flex-1 truncate text-lg font-semibold text-dd-ink">
          {nama}
        </h1>
        <div className="relative">
          <IconButton
            ref={tombolMenu}
            label={t('Pilihan percakapan')}
            variant="ghost"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
          >
            <MoreVertical className="size-5" aria-hidden="true" />
          </IconButton>
          {menu && (
            <div ref={panelMenu} role="menu" className="absolute right-0 z-20 mt-1 w-60 rounded-dd-lg border border-dd-line bg-white p-1 shadow-dd-float">
              {data?.bisaKirim && (
                <button role="menuitem" type="button" className="flex min-h-11 w-full items-center rounded-dd-md px-3 text-left text-sm font-semibold text-dd-ink hover:bg-dd-surface-muted" onClick={() => { setMenu(false); setKonfirmasi('hapus'); }}>
                  {t('Hapus dari teman')}
                </button>
              )}
              <button role="menuitem" type="button" className="flex min-h-11 w-full items-center rounded-dd-md px-3 text-left text-sm font-semibold text-dd-ink hover:bg-dd-surface-muted" onClick={() => { setMenu(false); setKonfirmasi('blokir'); }}>
                {t('Blokir')}
              </button>
              <button role="menuitem" type="button" className="flex min-h-11 w-full items-center rounded-dd-md px-3 text-left text-sm font-semibold text-dd-danger hover:bg-dd-danger-soft" onClick={() => { setMenu(false); setAlasan(''); setKonfirmasi('lapor'); }}>
                {t('Laporkan ke manajemen')}
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 bg-dd-canvas px-3 py-4" aria-live="polite" aria-relevant="additions">
        {gagal && <div className="mb-3"><Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback></div>}
        {!data && !gagal && <Skeleton label={t('Memuat pesan')} />}
        {data && data.pesan.length === 0 && (
          <p className="m-0 mt-8 text-center text-[15px] text-dd-muted">{t('Belum ada pesan. Sapa {nama} duluan.', { nama })}</p>
        )}
        {data && (
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {data.pesan.map((p) => (
              <li key={p.id} className={`flex flex-col ${p.dariSaya ? 'items-end' : 'items-start'}`}>
                <span
                  className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-snug ${p.dariSaya ? 'rounded-br-md bg-dd-forest text-white' : 'rounded-bl-md border border-dd-line bg-white text-dd-ink'}`}
                >
                  {p.isi}
                </span>
                <span className="mt-0.5 text-xs text-dd-muted">
                  <span className="sr-only">{p.dariSaya ? t('Anda, ') : `${nama}, `}</span>
                  {jam(p.dikirimPada, localeIntl(bahasa))}
                  {p.id === terakhirMilikSaya?.id && p.dibacaPada ? ` · ${t('Dibaca')}` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        <div ref={bawah} />
      </div>

      {data && !data.bisaKirim ? (
        <p className="sticky bottom-[var(--dd-nav-bawah,0px)] m-0 border-t border-dd-line bg-white px-4 py-3 text-sm text-dd-muted">
          {t('Kalian tidak lagi berteman. Riwayat tetap ada, tetapi pesan baru hanya bisa dikirim setelah berteman lagi.')}
        </p>
      ) : (
        <form
          className="sticky bottom-[var(--dd-nav-bawah,0px)] z-10 flex items-end gap-2 border-t border-dd-line bg-white px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            void kirimPesan();
          }}
        >
          <label htmlFor="isi-pesan" className="sr-only">
            {t('Tulis pesan untuk {nama}', { nama })}
          </label>
          <textarea
            id="isi-pesan"
            rows={1}
            value={teks}
            maxLength={MAKS}
            onChange={(e) => setTeks(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void kirimPesan();
              }
            }}
            placeholder={t('Tulis pesan')}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-dd-md border border-dd-border-interactive bg-white px-3 py-2.5 text-[15px] text-dd-ink"
          />
          <Button type="submit" loading={kirim} loadingLabel={t('Mengirim...')} disabled={!teks.trim()} leadingIcon={<SendHorizontal className="size-4" aria-hidden="true" />}>
            {t('Kirim')}
          </Button>
        </form>
      )}

      <Modal
        open={konfirmasi !== null}
        busy={sibukDialog}
        onClose={tutupDialog}
        title={konfirmasi === 'hapus' ? t('Hapus {nama} dari teman?', { nama }) : konfirmasi === 'blokir' ? t('Blokir {nama}?', { nama }) : t('Laporkan {nama} ke manajemen?', { nama })}
        description={
          konfirmasi === 'hapus'
            ? t('Riwayat pesan tetap ada, tetapi kalian tidak bisa saling kirim pesan sampai berteman lagi.')
            : konfirmasi === 'blokir'
              ? t('Kalian tidak akan saling terlihat, tidak bisa saling mengajak berteman, dan tidak bisa saling kirim pesan. Bisa dibuka lagi dari daftar Diblokir.')
              : t('Manajemen studio menerima laporan ini beserta 20 pesan terakhir kalian. Member ini juga otomatis diblokir.')
        }
      >
        <div className="flex flex-col gap-4">
          {konfirmasi === 'lapor' && (
            <label className="text-sm font-medium text-dd-ink">
              {t('Apa yang terjadi? (wajib, 5 sampai 500 karakter)')}
              <textarea
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                maxLength={500}
                rows={4}
                required
                aria-required="true"
                disabled={sibukDialog}
                className="mt-1 block w-full rounded-dd-md border border-dd-border-interactive px-3 py-2 text-[15px]"
              />
            </label>
          )}
          {galatDialog && <Feedback kind="error" onDismiss={() => setGalatDialog('')}>{galatDialog}</Feedback>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" disabled={sibukDialog} onClick={tutupDialog}>
              {t('Batal')}
            </Button>
            <Button
              variant={konfirmasi === 'hapus' ? 'primary' : 'danger'}
              loading={sibukDialog}
              loadingLabel={konfirmasi === 'lapor' ? t('Mengirim laporan...') : t('Memproses...')}
              onClick={() => void jalankan()}
            >
              {konfirmasi === 'hapus' ? t('Hapus dari teman') : konfirmasi === 'blokir' ? t('Blokir') : t('Kirim laporan')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
