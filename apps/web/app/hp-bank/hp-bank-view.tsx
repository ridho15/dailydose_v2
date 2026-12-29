'use client';

import { useCallback, useEffect, useState } from 'react';
import { browserNotifikasiBankClient, pesanGalatBank, type NotifikasiBankClient } from '@/api-clients/notifikasi-bank-client';
import { Button, ButtonLink } from '../components/actions';
import { SelectInput, TextInput } from '../components/forms';
import { Feedback } from '../ui';
import { useSessionContext } from '../session-context';
import { bahasaAktif, localeIntl, useBahasa } from '../lib/bahasa';

/** Jembatan yang dipasang aplikasi Android Daily Dose HP Bank (addJavascriptInterface). */
export interface JembatanHpBank {
  setBankToken(token: string, url: string, packages: string): boolean;
  openNotificationAccess(): void;
  openStockAppInfo(): void;
  bankStatus(): string;
}

export interface StatusHp {
  linked: boolean;
  access: boolean;
  connectedAt: number;
  seenAt: number;
  sentAt: number;
  lastCode: number;
  queue: number;
}

declare global {
  interface Window {
    DailyDoseBank?: JembatanHpBank;
  }
}

const jam = (ms: number) =>
  ms > 0
    ? new Intl.DateTimeFormat(localeIntl(bahasaAktif()), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(ms))
    : null;

export function bacaStatus(jembatan: JembatanHpBank | undefined): StatusHp | null {
  if (!jembatan) return null;
  try {
    return JSON.parse(jembatan.bankStatus()) as StatusHp;
  } catch {
    return null;
  }
}

/**
 * Halaman yang dibuka aplikasi Android HP bank. Tidak menampilkan nominal atau isi notifikasi:
 * hanya status pembaca, jam terakhir, dan cara menghubungkan HP ke cabang.
 */
export function HpBankView({
  client = browserNotifikasiBankClient,
  jembatan: jembatanUji,
}: {
  client?: NotifikasiBankClient;
  jembatan?: JembatanHpBank;
}) {
  const { t } = useBahasa();
  const ctx = useSessionContext();
  const [jembatan, setJembatan] = useState<JembatanHpBank | undefined>(jembatanUji);
  const [status, setStatus] = useState<StatusHp | null>(null);
  const roles = ctx?.session?.roles ?? [];
  const bolehHubungkan = roles.includes('SUPER_OWNER') || roles.includes('OWNER');
  const cabangList = ctx?.session?.branches ?? [];
  const [branchId, setBranchId] = useState('');
  const [nama, setNama] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');
  const [hasil, setHasil] = useState('');

  useEffect(() => {
    if (!jembatanUji && typeof window !== 'undefined') setJembatan(window.DailyDoseBank);
  }, [jembatanUji]);

  useEffect(() => {
    if (!branchId && cabangList.length) setBranchId(ctx?.activeBranchId || cabangList[0]!.id);
  }, [branchId, cabangList, ctx?.activeBranchId]);

  const segarkan = useCallback(() => setStatus(bacaStatus(jembatan)), [jembatan]);
  useEffect(() => {
    segarkan();
    const timer = window.setInterval(segarkan, 5000);
    return () => window.clearInterval(timer);
  }, [segarkan]);

  async function hubungkan() {
    if (!jembatan || !branchId) return;
    setSibuk(true);
    setGalat('');
    setHasil('');
    try {
      const hp = await client.hubungkanHp(branchId, nama.trim() || `HP bank ${cabangList.find((b) => b.id === branchId)?.name ?? ''}`.trim());
      const url = `${window.location.origin}/api/v1/bank-notifications/ingest`;
      if (!jembatan.setBankToken(hp.token, url, hp.packages.join(','))) {
        setGalat(t('Aplikasi menolak menyimpan sambungan. Pastikan halaman ini dibuka dari aplikasi Daily Dose HP Bank di dailydosepilates.com, lalu coba lagi.'));
        return;
      }
      setHasil(t('HP terhubung ke {cabang}. Sekarang Anda boleh klik Keluar; HP tetap mengirim notifikasi.', { cabang: cabangList.find((b) => b.id === branchId)?.name ?? '-' }));
      segarkan();
    } catch (error) {
      setGalat(t(pesanGalatBank(error)));
    } finally {
      setSibuk(false);
    }
  }

  const statusServer = (kode: number) => {
    if (!kode) return t('belum pernah mengirim');
    if (kode >= 200 && kode < 300) return t('diterima server');
    if (kode === 401) return t('HP dicabut atau belum terhubung. Hubungkan ulang.');
    if (kode < 0) return t('tidak ada internet, akan dikirim ulang');
    return t('server menolak (kode {kode}), akan dikirim ulang', { kode });
  };

  const pembacaAktif = Boolean(status?.access && status.connectedAt > 0);

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-start gap-4 bg-dd-canvas px-4 py-6 text-dd-ink">
      <header className="grid gap-1">
        <h1 className="m-0 text-2xl font-semibold">{t('HP Notifikasi Bank')}</h1>
        <p className="m-0 text-[15px] text-dd-muted">
          {t('HP ini meneruskan notifikasi uang masuk dari myBCA atau BCA mobile ke Daily Dose. Isi notifikasi tidak ditampilkan di sini.')}
        </p>
      </header>

      {!jembatan ? (
        <Feedback kind="info">
          {t('Halaman ini dibuka dari aplikasi Daily Dose HP Bank di HP Android khusus. Di browser biasa, tombolnya tidak berfungsi.')}
        </Feedback>
      ) : (
        <section aria-label={t('Status HP')} className="grid gap-1 rounded-dd-lg border border-dd-line bg-white p-4 text-[15px]">
          <p className={`m-0 font-semibold ${pembacaAktif ? 'text-dd-success' : 'text-dd-danger'}`}>
            {pembacaAktif ? t('Pembaca notifikasi aktif') : status?.access ? t('Pembaca notifikasi terputus. Buka ulang aplikasi ini.') : t('Izin akses notifikasi belum diberikan')}
          </p>
          <p className="m-0">{t('Notifikasi bank terakhir terbaca: {jam}', { jam: jam(status?.seenAt ?? 0) ?? t('belum ada') })}</p>
          <p className="m-0">
            {t('Terakhir terkirim: {jam}', { jam: jam(status?.sentAt ?? 0) ?? t('belum ada') })} · {statusServer(status?.lastCode ?? 0)}
          </p>
          {Boolean(status?.queue) && <p className="m-0 text-dd-warning">{t('{n} notifikasi menunggu dikirim ulang', { n: status?.queue ?? 0 })}</p>}
          <p className="m-0 text-dd-muted">{status?.linked ? t('HP sudah terhubung ke Daily Dose.') : t('HP belum terhubung ke cabang mana pun.')}</p>
        </section>
      )}

      {hasil && <Feedback kind="status">{hasil}</Feedback>}
      {galat && <Feedback kind="error">{galat}</Feedback>}

      {jembatan && (
        <section className="grid gap-2">
          <Button variant="secondary" fullWidth onClick={() => jembatan.openNotificationAccess()}>
            {t('Buka izin notifikasi')}
          </Button>
          <Button variant="ghost" fullWidth onClick={() => jembatan.openStockAppInfo()}>
            {t('Saklar abu-abu? Buka info aplikasi')}
          </Button>
        </section>
      )}

      {jembatan && !status?.linked && (
        <section aria-label={t('Hubungkan HP ini')} className="grid gap-3 rounded-dd-lg border border-dd-line bg-white p-4">
          <h2 className="m-0 text-lg font-semibold">{t('Hubungkan HP ini')}</h2>
          {!ctx?.session ? (
            <>
              <p className="m-0 text-[15px] text-dd-muted">{t('Masuk dulu dengan akun Owner atau Super Owner cabang yang rekeningnya dipakai di HP ini.')}</p>
              <ButtonLink href="/sign-in?returnTo=/hp-bank" fullWidth>
                {t('Masuk')}
              </ButtonLink>
            </>
          ) : !bolehHubungkan ? (
            <p className="m-0 text-[15px] text-dd-danger">{t('Akun ini tidak bisa menghubungkan HP. Keluar, lalu masuk dengan akun Owner atau Super Owner.')}</p>
          ) : (
            <>
              <SelectInput label={t('Cabang (rekening bank di HP ini)')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {cabangList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectInput>
              <TextInput label={t('Nama HP (opsional)')} value={nama} maxLength={80} onChange={(e) => setNama(e.target.value)} />
              <Button fullWidth loading={sibuk} disabled={!branchId} onClick={() => void hubungkan()}>
                {t('Hubungkan HP ini')}
              </Button>
            </>
          )}
        </section>
      )}

      {ctx?.session && (
        <Button variant="ghost" fullWidth onClick={() => void ctx.logout()}>
          {t('Keluar')}
        </Button>
      )}

      <section aria-label={t('Panduan izin')} className="grid gap-2 text-[15px]">
        <h2 className="m-0 text-lg font-semibold">{t('Panduan izin')}</h2>
        <ol className="m-0 grid gap-1 pl-5">
          <li>{t('Klik Buka izin notifikasi, lalu nyalakan Daily Dose HP Bank.')}</li>
          <li>{t('Android 13 ke atas: bila saklarnya abu-abu, klik saklar itu sampai muncul pesan "App was denied access". Lalu klik Saklar abu-abu? Buka info aplikasi, klik titik tiga di kanan atas, pilih Allow restricted settings, dan ulangi langkah 1.')}</li>
          <li>{t('Xiaomi, Oppo, Vivo: nyalakan Autostart, atur Battery saver ke No restrictions, dan matikan Pause app activity if unused.')}</li>
          <li>{t('Login myBCA atau BCA mobile di HP ini dan pastikan notifikasi "Catatan Finansial" menyala.')}</li>
        </ol>
      </section>
    </main>
  );
}
