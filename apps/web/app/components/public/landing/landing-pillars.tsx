'use client';

import { useBahasa } from '../../../lib/bahasa';
import { Reveal } from './reveal';

const pillars = [
  {
    number: '01',
    title: 'Kelas Kecil dan Eksklusif',
    subtitle: 'Maksimal 4 orang per sesi',
    description:
      'Maksimal 4 orang per kelas, jadi Anda mendapat perhatian personal dalam suasana yang nyaman, aman, dan terarah.',
  },
  {
    number: '02',
    title: 'Instruktur Bersertifikat',
    subtitle: 'Berpengalaman & penuh perhatian',
    description: 'Setiap sesi dipandu instruktur bersertifikat yang berdedikasi.',
  },
  {
    number: '03',
    title: 'Alat Pilates Modern',
    subtitle: 'Presisi, halus & aman',
    description: 'Alat Pilates berkualitas untuk latihan yang aman, halus, dan presisi.',
  },
  {
    number: '04',
    title: 'Studio yang Tenang',
    subtitle: '5 studio pilihan',
    description:
      'Berlatih di 5 studio kami di Jakarta, Tangerang, dan Surabaya, dengan jadwal fleksibel sesuai ritme Anda.',
  },
] as const;

// Garis pemisah antarkolom bergantung pada jumlah kolom (1 → 2 → 4), jadi diatur per indeks.
const cellLayout = [
  'sm:pr-6 lg:pr-5',
  'sm:border-l sm:border-ed-line sm:pl-6 lg:pr-5',
  'sm:pr-6 lg:border-l lg:border-ed-line lg:pl-6 lg:pr-5',
  'sm:border-l sm:border-ed-line sm:pl-6 lg:pr-0',
] as const;

/** Empat keunggulan studio sebagai grid bergaris tipis tanpa kartu. */
export function LandingPillars() {
  const { t } = useBahasa();
  return (
    <Reveal className="mt-12 border-t border-ed-line sm:mt-[75px]">
      <ul className="m-0 grid list-none grid-cols-1 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {pillars.map(({ number, title, subtitle, description }, index) => (
          <li
            key={number}
            className={`flex min-h-[220px] flex-col gap-10 border-b border-ed-line py-6 transition-colors duration-200 hover:bg-ed-tint ${cellLayout[index]}`}
          >
            <span className="text-xs font-bold text-ed-green">{number}</span>
            <div>
              <h3 className="m-0 text-[clamp(22px,2.2vw,30px)] leading-[1.25] font-medium tracking-[-0.02em]">
                {t(title)}
              </h3>
              <p className="ed-eyebrow mt-3 mb-0 text-ed-green">{t(subtitle)}</p>
              <p className="mt-4 mb-0 text-[15px] leading-[1.65] text-ed-muted">{t(description)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Reveal>
  );
}
