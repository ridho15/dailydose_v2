'use client';

import { useEffect, useState } from 'react';
import {
  asetFailure,
  KONDISI_ASET,
  type Aset,
  type AsetClient,
  type IsianAset,
  type IzinAset,
  type KondisiAset,
} from '@/api-clients/aset-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { DateInput, SelectInput, Textarea, TextInput } from '../../components/forms';
import { Feedback } from '../../ui';
import { useBahasa } from '../../lib/bahasa';

type Isian = {
  branchId: string;
  kode: string;
  nama: string;
  merek: string;
  model: string;
  lokasi: string;
  kondisi: KondisiAset;
  tanggalBeli: string;
  catatan: string;
  harga: string;
};

const kosong = (branchId: string): Isian => ({
  branchId,
  kode: '',
  nama: '',
  merek: '',
  model: '',
  lokasi: '',
  kondisi: 'BAIK',
  tanggalBeli: '',
  catatan: '',
  harga: '',
});

const dariAset = (a: Aset): Isian => ({
  branchId: a.branchId,
  kode: a.kode,
  nama: a.nama,
  merek: a.merek ?? '',
  model: a.model ?? '',
  lokasi: a.lokasi ?? '',
  kondisi: a.kondisi,
  tanggalBeli: a.tanggalBeli ?? '',
  catatan: a.catatan ?? '',
  harga: a.hargaRp === null || a.hargaRp === undefined ? '' : String(a.hargaRp),
});

/** Angka rupiah dari isian bebas ("35.000.000", "35000000"); `null` bila kosong, `NaN` bila tidak sah. */
export function bacaRupiah(teks: string): number | null {
  const bersih = teks.replace(/[Rp.\s]/gi, '');
  if (!bersih) return null;
  return /^\d+$/.test(bersih) ? Number(bersih) : Number.NaN;
}

/**
 * Tambah atau ubah aset. Tambah: semua peran `asset:create`; kolom harga hanya tampil untuk Owner,
 * Finance, dan Super Owner. Ubah: data hanya untuk Owner dan Super Owner, Finance hanya harga.
 */
export function FormAset({
  open,
  aset,
  izin,
  cabang,
  cabangAwal,
  client,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Kosong = tambah aset baru. */
  aset: Aset | null;
  izin: IzinAset;
  cabang: Array<{ id: string; name: string }>;
  cabangAwal: string;
  client: AsetClient;
  onClose(): void;
  onSaved(aset: Aset, baru: boolean): void;
}) {
  const { t } = useBahasa();
  const [isian, setIsian] = useState<Isian>(kosong(cabangAwal));
  const [galat, setGalat] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const baru = aset === null;
  const ubahData = baru || izin.kelola;
  const ubahHarga = izin.harga;

  useEffect(() => {
    if (!open) return;
    setIsian(aset ? dariAset(aset) : kosong(cabangAwal || cabang[0]?.id || ''));
    setGalat('');
  }, [open, aset, cabangAwal, cabang]);

  const atur = (k: keyof Isian) => (e: { target: { value: string } }) => setIsian((s) => ({ ...s, [k]: e.target.value }));

  const simpan = async () => {
    if (sibuk) return;
    if (ubahData && isian.nama.trim().length < 2) {
      setGalat(t('Nama equipment wajib diisi, 2 sampai 120 karakter.'));
      return;
    }
    if (ubahData && !isian.branchId) {
      setGalat(t('Pilih cabang tempat equipment ini berada.'));
      return;
    }
    const harga = bacaRupiah(isian.harga);
    if (ubahHarga && Number.isNaN(harga)) {
      setGalat(t('Harga harus angka rupiah tanpa koma, tidak boleh minus.'));
      return;
    }
    const kirim: IsianAset = {};
    if (ubahData) {
      Object.assign(kirim, {
        branchId: isian.branchId,
        nama: isian.nama,
        merek: isian.merek,
        model: isian.model,
        lokasi: isian.lokasi,
        kondisi: isian.kondisi,
        tanggalBeli: isian.tanggalBeli,
        catatan: isian.catatan,
      });
      if (baru) {
        if (isian.kode.trim()) kirim.kode = isian.kode.trim();
      } else if (isian.kode.trim() !== aset!.kode) kirim.kode = isian.kode.trim();
    }
    if (ubahHarga && (baru ? harga !== null : harga !== (aset!.hargaRp ?? null))) kirim.hargaRp = harga;
    if (!baru && Object.keys(kirim).length === 0) {
      onClose();
      return;
    }
    setSibuk(true);
    setGalat('');
    try {
      const hasil = baru ? await client.tambah(kirim) : await client.ubah(aset!.id, kirim);
      onSaved(hasil, baru);
    } catch (error) {
      setGalat(asetFailure(error, 'Aset belum tersimpan. Coba lagi.'));
    } finally {
      setSibuk(false);
    }
  };

  const judul = baru ? t('Tambah equipment') : ubahData ? t('Ubah aset {kode}', { kode: aset!.kode }) : t('Isi harga aset {kode}', { kode: aset!.kode });

  return (
    <Modal
      open={open}
      busy={sibuk}
      onClose={() => !sibuk && onClose()}
      title={judul}
      description={
        baru && !ubahHarga
          ? t('Harga equipment diisi oleh Owner atau Finance. Setelah disimpan, aset tidak bisa diubah atau dihapus dari akun Anda.')
          : undefined
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void simpan();
        }}
        noValidate
      >
        {ubahData ? (
          <>
            <TextInput label={t('Nama equipment')} value={isian.nama} onChange={atur('nama')} maxLength={120} required placeholder={t('mis. Pec Fly (Rear/Delt)')} disabled={sibuk} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput label={t('Merek')} value={isian.merek} onChange={atur('merek')} maxLength={60} placeholder="DHZ" disabled={sibuk} />
              <TextInput label={t('Model / seri')} value={isian.model} onChange={atur('model')} maxLength={60} placeholder="U2007C" disabled={sibuk} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {cabang.length > 1 ? (
                <SelectInput label={t('Cabang')} value={isian.branchId} onChange={atur('branchId')} required disabled={sibuk}>
                  {cabang.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectInput>
              ) : null}
              <TextInput label={t('Lokasi (opsional)')} value={isian.lokasi} onChange={atur('lokasi')} maxLength={80} placeholder={t('mis. Ruang gym lantai 2')} disabled={sibuk} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                label={t('Nomor aset')}
                description={baru ? t('Kosongkan supaya diisi otomatis. Isi bila equipment sudah punya label nomor.') : undefined}
                value={isian.kode}
                onChange={atur('kode')}
                maxLength={20}
                inputMode="text"
                disabled={sibuk}
              />
              <SelectInput label={t('Kondisi')} value={isian.kondisi} onChange={atur('kondisi')} disabled={sibuk}>
                {KONDISI_ASET.map((k) => (
                  <option key={k.id} value={k.id}>
                    {t(k.label)}
                  </option>
                ))}
              </SelectInput>
            </div>
            <DateInput label={t('Tanggal beli (opsional)')} type="date" value={isian.tanggalBeli} onChange={atur('tanggalBeli')} disabled={sibuk} />
            <Textarea label={t('Catatan (opsional)')} value={isian.catatan} onChange={atur('catatan')} maxLength={500} rows={3} disabled={sibuk} />
          </>
        ) : (
          <p className="m-0 text-[15px] text-dd-ink">{aset?.label}</p>
        )}
        {ubahHarga && (
          <TextInput
            label={t('Harga (Rp)')}
            description={t('Harga beli per unit. Hanya terlihat oleh Owner, Finance, dan Super Owner.')}
            value={isian.harga}
            onChange={atur('harga')}
            inputMode="numeric"
            placeholder="35.000.000"
            disabled={sibuk}
          />
        )}
        {galat && (
          <Feedback kind="error" onDismiss={() => setGalat('')}>
            {galat}
          </Feedback>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" type="button" disabled={sibuk} onClick={onClose}>
            {t('Batal')}
          </Button>
          <Button type="submit" loading={sibuk} loadingLabel={t('Menyimpan...')}>
            {baru ? t('Simpan aset') : t('Simpan perubahan')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
