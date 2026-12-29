/**
 * Membaca notifikasi uang masuk dari aplikasi bank di HP bank, dan mencocokkannya dengan pesanan.
 * Murni (tanpa database) supaya mudah dites. Patokan: fitur "HP Notifikasi Bank" di SLM.
 */

export const BANK_NOTIFY_PATH = '/api/v1/bank-notifications/ingest';

/** Aplikasi bank yang notifikasinya boleh diteruskan HP. Tetap di kode, tidak bisa ditambah dari pengaturan. */
export const APLIKASI_BANK: Readonly<Record<string, string>> = {
  'com.bca.mybca.omni.android': 'myBCA',
  'com.bca': 'BCA mobile',
};

export function aplikasiBankDiizinkan(paket: string): boolean {
  return Object.prototype.hasOwnProperty.call(APLIKASI_BANK, paket);
}

export function namaAplikasiBank(paket: string): string {
  return APLIKASI_BANK[paket] ?? paket;
}

/** OTP, PIN, dan kata sandi tidak pernah disimpan, walau datang dari aplikasi bank. */
const RAHASIA =
  /\b(otp|pin|password|kata ?sandi)\b|kode (verifikasi|otp|aktivasi|rahasia|keamanan)|jangan (berikan|bagikan|sebarkan)/i;
/** BCA: uang masuk hanya notifikasi dengan kata "Pemasukan" ("Catatan Finansial"/"Financial Diary"). */
const MASUK = /\bpemasukan\b/i;
const KELUAR = /\b(pengeluaran|keluar|debit|tarik tunai|top ?up|purchase|pembelian|dibayar|berhasil (transfer|dikirim|membayar)|transfer berhasil)\b/i;

export type NotifikasiTerbaca = {
  rahasia: boolean;
  nominalRp: number | null;
  arah: 'masuk' | 'keluar' | 'lain';
  pengirim: string | null;
};

/** "1.250.000", "1.250.000,00", "1,250,000.00", "50000" menjadi rupiah utuh; null bila tidak terbaca. */
export function bacaRupiah(mentah: string): number | null {
  const nilai = mentah.trim().replace(/[.,]$/, '');
  if (!/^\d[\d.,]*$/.test(nilai)) return null;
  const titik = nilai.lastIndexOf('.');
  const koma = nilai.lastIndexOf(',');
  let baku: string;
  if (titik >= 0 && koma >= 0) {
    const desimal = titik > koma ? '.' : ',';
    const ribuan = desimal === '.' ? ',' : '.';
    baku = nilai.split(ribuan).join('').replace(desimal, '.');
  } else {
    const pemisah = titik >= 0 ? '.' : koma >= 0 ? ',' : '';
    if (!pemisah) baku = nilai;
    else {
      const bagian = nilai.split(pemisah);
      const ekor = bagian[bagian.length - 1] ?? '';
      // Satu pemisah dengan 1-2 angka di belakang = desimal; selain itu pemisah ribuan.
      baku = bagian.length === 2 && ekor.length <= 2 ? `${bagian[0]}.${ekor}` : bagian.join('');
    }
  }
  const angka = Number(baku);
  if (!Number.isFinite(angka) || angka <= 0) return null;
  // Pesanan Daily Dose selalu rupiah utuh; sen bukan nol berarti bukan pembayaran pesanan.
  return Number.isInteger(angka) ? angka : null;
}

export function bacaNotifikasiBank(judul: string | null | undefined, teks: string | null | undefined): NotifikasiTerbaca {
  const lengkap = `${judul ?? ''}\n${teks ?? ''}`.replace(/\s+/g, ' ').trim();
  const nominal = lengkap.match(/(?:Rp|IDR)\.?\s*(\d[\d.,]*)/i);
  const arah = MASUK.test(lengkap) && !/\bpengeluaran\b/i.test(lengkap) ? 'masuk' : KELUAR.test(lengkap) ? 'keluar' : 'lain';
  const dari = lengkap.match(
    /\bdari\s+([A-Za-z*][A-Za-z* .'-]{1,60}?)(?=\s+(?:ke|sebesar|senilai|Rp|IDR|pada|tgl|tanggal|di|via|ref)\b|[.,;:(]|$)/i,
  );
  const pengirim = dari?.[1]?.trim().replace(/\s+/g, ' ') ?? null;
  return {
    rahasia: RAHASIA.test(lengkap),
    nominalRp: nominal?.[1] ? bacaRupiah(nominal[1]) : null,
    arah,
    pengirim: pengirim && !/^(rekening|bca|bank)$/i.test(pengirim) ? pengirim.slice(0, 80) : null,
  };
}

/**
 * Jendela pencocokan. Pesanan Daily Dose dibuat dulu (kode unik terbit saat itu), lalu member
 * mentransfer; pesanan tetap terbuka sampai batas bayarnya, jadi jendela ke belakang 48 jam.
 */
export const JENDELA_SEBELUM_MS = 48 * 60 * 60 * 1000;
export const JENDELA_SESUDAH_MS = 2 * 60 * 60 * 1000;

export type PesananUntukCocok = { id: string; totalAmountRp: number; at: Date };

/** Pesanan yang nominalnya sama persis dalam jendela waktu, terdekat lebih dulu. */
export function kandidatPesanan(nominalRp: number, diterimaAt: Date, pesanan: PesananUntukCocok[]): string[] {
  const dari = diterimaAt.getTime() - JENDELA_SEBELUM_MS;
  const sampai = diterimaAt.getTime() + JENDELA_SESUDAH_MS;
  return pesanan
    .filter((p) => p.totalAmountRp === nominalRp && p.at.getTime() >= dari && p.at.getTime() <= sampai)
    .sort((a, b) => Math.abs(a.at.getTime() - diterimaAt.getTime()) - Math.abs(b.at.getTime() - diterimaAt.getTime()))
    .map((p) => p.id);
}
