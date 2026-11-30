'use client';

import { UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Alamat foto profil sendiri; `versi` dari sesi mencegah browser menampilkan foto lama. */
export const alamatFotoSaya = (versi: string) => `/api/v1/me/profile-photo?v=${encodeURIComponent(versi)}`;
/** Foto profil pengguna lain (khusus staf dengan izin data member). */
export const alamatFotoPengguna = (userId: string) => `/api/v1/users/${encodeURIComponent(userId)}/profile-photo`;

/**
 * Foto profil bulat; jatuh ke ikon bila belum ada atau gagal dimuat (mis. foto sudah dihapus).
 * Dekoratif di tombol (label ada di tombolnya), jadi `alt` kosong secara bawaan.
 */
export function FotoProfil({
  src,
  ukuran = 32,
  alt = '',
  className = '',
}: {
  src: string | null | undefined;
  ukuran?: number;
  alt?: string;
  className?: string;
}) {
  const [gagal, setGagal] = useState(false);
  useEffect(() => setGagal(false), [src]);
  if (!src || gagal)
    return (
      <span
        aria-hidden={alt ? undefined : true}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        className={`grid shrink-0 place-items-center rounded-full bg-dd-ink text-white ${className}`}
        style={{ width: ukuran, height: ukuran }}
      >
        <UserRound style={{ width: ukuran / 2, height: ukuran / 2 }} aria-hidden="true" />
      </span>
    );
  return (
    <img
      src={src}
      alt={alt}
      width={ukuran}
      height={ukuran}
      onError={() => setGagal(true)}
      className={`block max-w-none shrink-0 rounded-full object-cover ${className}`}
      style={{ width: ukuran, height: ukuran }}
    />
  );
}
