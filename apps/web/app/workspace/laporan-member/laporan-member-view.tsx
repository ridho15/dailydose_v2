'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  browserLaporanMemberClient,
  sosialFailure,
  type DaftarLaporan,
  type LaporanMember,
  type LaporanMemberClient,
} from '@/api-clients/sosial-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../../lib/bahasa';

const waktu = (iso: string) =>
  new Intl.DateTimeFormat(localeIntl(bahasaAktif()), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(iso));

/**
 * Laporan member dari fitur teman dan chat. Hanya Manager, Owner, dan Super Owner (izin
 * `member-report:manage`, dibatasi cabang di server). Tandai selesai wajib dengan catatan tindakan.
 */
export function LaporanMemberView({ client = browserLaporanMemberClient }: { client?: LaporanMemberClient }) {
  const { t } = useBahasa();
  const [status, setStatus] = useState<'OPEN' | 'HANDLED'>('OPEN');
  const [data, setData] = useState<DaftarLaporan | null>(null);
  const [gagal, setGagal] = useState('');
  const [pesan, setPesan] = useState('');
  const [pilih, setPilih] = useState<LaporanMember | null>(null);
  const [catatan, setCatatan] = useState('');
  const [galatDialog, setGalatDialog] = useState('');
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    try {
      setData(await client.daftar(status));
      setGagal('');
    } catch (error) {
      setData(null);
      setGagal(tr(sosialFailure(error, 'Laporan belum dapat dimuat. Muat ulang halaman.')));
    }
  }, [client, status]);

  useEffect(() => {
    setData(null);
    void muat();
  }, [muat]);

  const tutup = () => {
    if (sibuk) return;
    setPilih(null);
    setGalatDialog('');
  };

  const simpan = async () => {
    if (!pilih || sibuk) return;
    if (catatan.trim().length < 5 || catatan.trim().length > 500) {
      setGalatDialog(t('Tulis catatan tindakan 5 sampai 500 karakter, misalnya "Member ditegur lewat telepon".'));
      return;
    }
    setSibuk(true);
    setGalatDialog('');
    try {
      await client.tandaiSelesai(pilih.id, catatan.trim());
      setPesan(t('Laporan dari {nama} ditandai selesai.', { nama: pilih.pelapor.nama }));
      setPilih(null);
      await muat();
    } catch (error) {
      setGalatDialog(t(sosialFailure(error, 'Laporan belum tersimpan. Coba lagi.')));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <section aria-labelledby="laporan-title" className="space-y-5">
      <header>
        <h1 id="laporan-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink">
          {t('Laporan member')}
        </h1>
        <p className="m-0 mt-1 max-w-[68ch] text-[15px] text-dd-muted">
          {t('Laporan gangguan dari fitur teman dan chat member. Member yang dilaporkan otomatis diblokir oleh pelapor. Periksa pesan terakhir, hubungi member bila perlu, lalu tandai selesai dengan catatan tindakan.')}
        </p>
      </header>

      <div role="group" aria-label={t('Status laporan')} className="flex gap-2">
        {(['OPEN', 'HANDLED'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-dd-md border px-4 text-sm font-semibold ${status === s ? 'border-dd-forest bg-dd-forest text-white' : 'border-dd-border-interactive bg-white text-dd-forest'}`}
          >
            {s === 'OPEN' ? t('Belum ditangani') : t('Selesai')}
            {s === 'OPEN' && (data?.terbuka ?? 0) > 0 && (
              <span className="rounded-full bg-dd-brass px-1.5 py-0.5 text-xs font-bold leading-none text-white">{data!.terbuka}</span>
            )}
          </button>
        ))}
      </div>

      {gagal && <Feedback kind="error" onDismiss={() => setGagal('')}>{gagal}</Feedback>}
      {pesan && <Feedback kind="status" onDismiss={() => setPesan('')}>{pesan}</Feedback>}

      {!data && !gagal ? (
        <Skeleton label={t('Memuat laporan')} />
      ) : data && !data.siap ? (
        <Feedback kind="info">{t('Fitur teman member belum aktif di server (tabel belum dibuat). Hubungi pengembang.')}</Feedback>
      ) : data && data.laporan.length === 0 ? (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
          {status === 'OPEN' ? t('Tidak ada laporan yang menunggu.') : t('Belum ada laporan yang selesai.')}
        </p>
      ) : data ? (
        <ul className="m-0 list-none space-y-3 p-0">
          {data.laporan.map((l) => (
            <li key={l.id} className="rounded-dd-lg border border-dd-line bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 font-semibold text-dd-ink">
                    <Link href={`/customers/${l.pelapor.id}`} className="text-dd-forest">{l.pelapor.nama}</Link>
                    {` ${t('melaporkan')} `}
                    <Link href={`/customers/${l.dilapor.id}`} className="text-dd-forest">{l.dilapor.nama}</Link>
                  </p>
                  <p className="m-0 text-sm text-dd-muted">
                    {waktu(l.dibuatPada)}
                    {l.cabang ? ` · ${l.cabang}` : ''}
                  </p>
                </div>
                <StatusBadge tone={l.status === 'OPEN' ? 'warning' : 'success'}>{l.status === 'OPEN' ? t('Belum ditangani') : t('Selesai')}</StatusBadge>
              </div>
              <p className="m-0 mt-3 whitespace-pre-wrap break-words text-[15px] text-dd-ink">{l.alasan}</p>
              <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-dd-forest">
                  {t('Pesan terakhir ({n})', { n: l.pesanTerakhir.length })}
                </summary>
                {l.pesanTerakhir.length === 0 ? (
                  <p className="m-0 text-sm text-dd-muted">{t('Tidak ada pesan di antara keduanya.')}</p>
                ) : (
                  <ol className="m-0 list-none space-y-1.5 p-0 text-sm">
                    {l.pesanTerakhir.map((p, i) => (
                      <li key={i} className="break-words">
                        <span className="font-semibold">{p.dari === 'PELAPOR' ? l.pelapor.nama : l.dilapor.nama}</span>
                        <span className="text-dd-muted"> · {waktu(p.waktu)}</span>
                        <span className="block whitespace-pre-wrap">{p.isi}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </details>
              {l.ditangani ? (
                <p className="m-0 mt-3 rounded-dd-md bg-dd-success-soft p-3 text-sm text-dd-ink">
                  {t('Ditangani {nama}, {waktu}:', { nama: l.ditangani.oleh, waktu: waktu(l.ditangani.pada) })} {l.ditangani.catatan}
                </p>
              ) : (
                <div className="mt-3 flex justify-end">
                  <Button
                    onClick={() => {
                      setCatatan('');
                      setGalatDialog('');
                      setPilih(l);
                    }}
                  >
                    {t('Tandai selesai')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <Modal
        open={pilih !== null}
        busy={sibuk}
        onClose={tutup}
        title={t('Tandai laporan selesai')}
        description={
          pilih
            ? t('Laporan {pelapor} tentang {dilapor}. Catatan tindakan tersimpan di audit log.', {
                pelapor: pilih.pelapor.nama,
                dilapor: pilih.dilapor.nama,
              })
            : undefined
        }
      >
        <div className="flex flex-col gap-4">
          <label className="text-sm font-medium text-dd-ink">
            {t('Catatan tindakan (wajib, 5 sampai 500 karakter)')}
            <textarea
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              maxLength={500}
              rows={4}
              required
              aria-required="true"
              disabled={sibuk}
              className="mt-1 block w-full rounded-dd-md border border-dd-border-interactive px-3 py-2 text-[15px]"
            />
          </label>
          {galatDialog && <Feedback kind="error" onDismiss={() => setGalatDialog('')}>{galatDialog}</Feedback>}
          <div className="flex justify-end gap-3">
            <Button variant="ghost" disabled={sibuk} onClick={tutup}>
              {t('Batal')}
            </Button>
            <Button loading={sibuk} loadingLabel={t('Menyimpan...')} onClick={() => void simpan()}>
              {t('Simpan dan tandai selesai')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
