'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { tautanAset } from '@/api-clients/aset-client';

/**
 * Satu stiker aset ukuran 50 x 30 mm, mengikuti label equipment yang sudah ada di studio:
 * logo dan nomor aset di kiri, QR di kanan, nama equipment di bawah. QR berisi tautan ke detail
 * aset di aplikasi (perlu login staf).
 */
export function LabelAset({ aset, origin }: { aset: { id: string; kode: string; label: string }; origin?: string }) {
  const [qr, setQr] = useState('');

  useEffect(() => {
    let batal = false;
    QRCode.toDataURL(tautanAset(aset.id, origin), { margin: 0, width: 240, errorCorrectionLevel: 'M' })
      .then((url) => !batal && setQr(url))
      .catch(() => !batal && setQr(''));
    return () => {
      batal = true;
    };
  }, [aset.id, origin]);

  return (
    <div
      className="label-aset flex h-[30mm] w-[50mm] flex-col justify-between overflow-hidden rounded-[1.5mm] border border-dd-line bg-white px-[2.5mm] py-[2mm] text-black print:rounded-none print:border-0"
      data-testid="label-aset"
    >
      <div className="flex items-start justify-between gap-[2mm]">
        <div className="flex min-w-0 flex-col justify-between self-stretch">
          {/* eslint-disable-next-line @next/next/no-img-element -- gambar statis kecil, juga dicetak */}
          <img src="/images/logo.png" alt="" className="h-[9mm] w-auto self-start object-contain grayscale" />
          <span className="font-mono text-[15pt] leading-none tracking-[0.06em]">{aset.kode}</span>
        </div>
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URL hasil generator QR
          <img src={qr} alt={`QR ${aset.kode}`} className="size-[17mm] shrink-0" />
        ) : (
          <span className="size-[17mm] shrink-0 bg-dd-surface-muted" aria-hidden="true" />
        )}
      </div>
      <p className="m-0 truncate text-[7pt] leading-tight text-neutral-700">{aset.label}</p>
    </div>
  );
}
