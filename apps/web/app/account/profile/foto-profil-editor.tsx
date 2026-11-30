'use client';

import { Camera, ImagePlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { alamatFotoSaya, FotoProfil } from '../../components/foto-profil';
import { Feedback } from '../../ui';
import { useBahasa } from '../../lib/bahasa';

const MAKS_BYTE = 8_000_000;
const JENIS = ['image/jpeg', 'image/png', 'image/webp'];

export interface FotoProfilClient {
  unggah(berkas: File): Promise<{ fotoProfil: string | null }>;
  hapus(): Promise<{ fotoProfil: string | null }>;
}

export const browserFotoProfilClient: FotoProfilClient = {
  unggah(berkas) {
    const form = new FormData();
    form.set('foto', berkas);
    return apiFetch('/me/profile-photo', { method: 'POST', body: form, label: 'Mengunggah foto…' });
  },
  hapus: () => apiFetch('/me/profile-photo', { method: 'DELETE', label: 'Menghapus foto…' }),
};

/** Sebab dan solusi untuk galat unggah foto profil. */
export function fotoProfilFailure(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Tidak dapat terhubung ke server. Periksa koneksi internet, lalu coba lagi.';
  const data = error.data as { issues?: Array<{ issue?: string }> } | null;
  const issue = data?.issues?.[0]?.issue;
  if (issue === 'TOO_LARGE' || error.status === 413) return 'Foto lebih dari 8 MB. Pilih foto lain atau perkecil dulu.';
  if (issue === 'INVALID_IMAGE' || issue === 'REQUIRED')
    return 'Foto tidak terbaca. Gunakan foto JPG, PNG, atau WEBP minimal 160 x 160 piksel.';
  if (error.status === 401) return 'Sesi Anda berakhir. Masuk lagi, lalu ulangi.';
  if (error.status === 503) return 'Penyimpanan foto sedang tidak tersedia. Coba lagi beberapa menit lagi.';
  return 'Foto belum tersimpan. Coba lagi.';
}

/**
 * Foto muka sebagai foto profil. Hanya Anda dan staf studio yang bisa melihatnya; member lain
 * (termasuk teman) tidak. Berbeda dari selfie verifikasi: mengganti foto profil tidak mengubah
 * status verifikasi.
 */
export function FotoProfilEditor({
  versi,
  nama,
  onBerubah,
  client = browserFotoProfilClient,
}: {
  versi: string | null | undefined;
  nama: string;
  onBerubah: (versi: string | null) => void | Promise<void>;
  client?: FotoProfilClient;
}) {
  const { t } = useBahasa();
  const kamera = useRef<HTMLInputElement>(null);
  const galeri = useRef<HTMLInputElement>(null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');
  const [pesan, setPesan] = useState('');
  const [konfirmasi, setKonfirmasi] = useState(false);

  const pilih = async (berkas: File | undefined) => {
    if (!berkas || sibuk) return;
    if (!JENIS.includes(berkas.type)) {
      setGalat(t('Pilih foto JPG, PNG, atau WEBP.'));
      return;
    }
    if (berkas.size > MAKS_BYTE) {
      setGalat(t('Foto lebih dari 8 MB. Pilih foto lain atau perkecil dulu.'));
      return;
    }
    setSibuk(true);
    setGalat('');
    setPesan('');
    try {
      const hasil = await client.unggah(berkas);
      await onBerubah(hasil.fotoProfil);
      setPesan(t('Foto profil tersimpan.'));
    } catch (error) {
      setGalat(t(fotoProfilFailure(error)));
    } finally {
      setSibuk(false);
      if (kamera.current) kamera.current.value = '';
      if (galeri.current) galeri.current.value = '';
    }
  };

  const hapus = async () => {
    if (sibuk) return;
    setSibuk(true);
    setGalat('');
    try {
      await client.hapus();
      await onBerubah(null);
      setKonfirmasi(false);
      setPesan(t('Foto profil dihapus.'));
    } catch (error) {
      setGalat(t(fotoProfilFailure(error)));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <FotoProfil src={versi ? alamatFotoSaya(versi) : null} ukuran={80} alt={versi ? t('Foto profil {nama}', { nama }) : t('{nama} belum punya foto profil', { nama })} />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            loading={sibuk}
            loadingLabel={t('Menyimpan...')}
            leadingIcon={<Camera className="size-4" aria-hidden="true" />}
            onClick={() => kamera.current?.click()}
          >
            {versi ? t('Foto ulang') : t('Ambil foto muka')}
          </Button>
          <Button size="sm" variant="secondary" disabled={sibuk} leadingIcon={<ImagePlus className="size-4" aria-hidden="true" />} onClick={() => galeri.current?.click()}>
            {t('Pilih dari galeri')}
          </Button>
          {versi && (
            <Button size="sm" variant="ghost" disabled={sibuk} onClick={() => setKonfirmasi(true)}>
              {t('Hapus foto')}
            </Button>
          )}
        </div>
      </div>
      <p className="m-0 text-xs text-dd-muted">
        {t('Foto muka yang jelas membantu staf mengenali Anda di studio. Hanya Anda dan staf studio yang bisa melihatnya.')}
      </p>
      {/* Dua input: kamera depan langsung di HP, atau galeri. */}
      <input ref={kamera} type="file" accept={JENIS.join(',')} capture="user" className="sr-only" tabIndex={-1} aria-label={t('Ambil foto muka dengan kamera')} onChange={(e) => void pilih(e.target.files?.[0])} />
      <input ref={galeri} type="file" accept={JENIS.join(',')} className="sr-only" tabIndex={-1} aria-label={t('Pilih foto profil dari galeri')} onChange={(e) => void pilih(e.target.files?.[0])} />
      {galat && <Feedback kind="error" onDismiss={() => setGalat('')}>{galat}</Feedback>}
      {pesan && <Feedback kind="status" onDismiss={() => setPesan('')}>{pesan}</Feedback>}
      <Modal open={konfirmasi} busy={sibuk} onClose={() => !sibuk && setKonfirmasi(false)} title={t('Hapus foto profil?')} description={t('Foto dihapus dari penyimpanan studio. Anda bisa mengunggah foto baru kapan saja.')}>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" disabled={sibuk} onClick={() => setKonfirmasi(false)}>
            {t('Batal')}
          </Button>
          <Button variant="danger" loading={sibuk} loadingLabel={t('Menghapus...')} onClick={() => void hapus()}>
            {t('Hapus foto')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
