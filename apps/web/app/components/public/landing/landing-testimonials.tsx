'use client';

import { useBahasa } from '../../../lib/bahasa';
import { Reveal } from './reveal';

const testimonials = [
  {
    quote:
      'Kelas reformer di Daily Dose terasa nyaman dan privat. Instruktur dengan teliti memperbaiki postur saya sejak sesi pertama.',
    name: 'Maya S.',
    role: 'Member Daily Dose Green Garden',
    studio: 'Jakarta Barat',
  },
  {
    quote:
      'Alat reformernya halus dan presisi. Jadwal yang fleksibel sangat membantu meredakan sakit punggung saya.',
    name: 'Ronald K.',
    role: 'Member Daily Dose Muara Karang',
    studio: 'Jakarta Utara',
  },
  {
    quote:
      'Sebagai pemula Pilates, coach-nya sabar dan suportif. Dengan maksimal 4 orang per kelas, setiap sesi terasa personal.',
    name: 'Clarissa W.',
    role: 'Member Daily Dose Graha Family',
    studio: 'Surabaya',
  },
] as const;

type Testimonial = (typeof testimonials)[number];

function Attribution({ name, role, studio }: Pick<Testimonial, 'name' | 'role' | 'studio'>) {
  const { t } = useBahasa();
  return (
    <figcaption className="mt-6">
      <strong className="block text-sm font-bold">{name}</strong>
      <span className="mt-1 block text-[13px] text-ed-muted">
        {t(role)} · {t(studio)}
      </span>
    </figcaption>
  );
}

/**
 * Testimoni member: satu kutipan besar, dua kutipan bergaris tanpa kartu, lalu pita filosofi
 * studio. Isi kutipan tidak diubah dari versi sebelumnya.
 */
export function LandingTestimonials() {
  const { t } = useBahasa();
  const [featured, ...others] = testimonials;
  return (
    <section
      className="ed-scope bg-ed-cream text-ed-ink"
      id="testimonials"
      aria-labelledby="testimonials-title"
    >
      <div className="ed-wrap ed-section border-t border-ed-line">
        <Reveal>
          <span className="ed-eyebrow text-ed-green">{t('Cerita member')}</span>
          <h2
            className="ed-display mt-6 text-[clamp(40px,5vw,72px)] text-balance"
            id="testimonials-title"
          >
            {t('Gerakan yang Terarah.')} <span className="ed-serif">{t('Perubahan yang Nyata.')}</span>
          </h2>
        </Reveal>

        <Reveal className="mt-12 sm:mt-[75px]">
          <figure className="m-0 max-w-[1080px]">
            <blockquote className="m-0">
              <p className="m-0 text-[clamp(22px,2.8vw,40px)] leading-[1.38] font-normal tracking-[-0.015em] text-balance">
                “{t(featured.quote)}”
              </p>
            </blockquote>
            <Attribution name={featured.name} role={featured.role} studio={featured.studio} />
          </figure>
        </Reveal>

        <Reveal className="mt-14 grid border-t border-ed-line md:grid-cols-2">
          {others.map((item, index) => (
            <figure
              className={`m-0 py-8 ${
                index === 0 ? 'md:pr-10' : 'border-t border-ed-line md:border-t-0 md:border-l md:pl-10'
              }`}
              key={item.name}
            >
              <blockquote className="m-0">
                <p className="m-0 text-[17px] leading-[1.7]">“{t(item.quote)}”</p>
              </blockquote>
              <Attribution name={item.name} role={item.role} studio={item.studio} />
            </figure>
          ))}
        </Reveal>

        <Reveal className="bg-ed-mist px-6 py-8 text-center sm:px-10">
          <p className="ed-serif m-0 text-[clamp(22px,2.4vw,32px)] leading-[1.38] tracking-normal">
            “{t('Konsisten bukan berarti sempurna. Konsisten adalah memilih untuk kembali pada diri sendiri.')}”
          </p>
          <span className="ed-eyebrow mt-4 text-ed-green">{t('Filosofi Gerak Daily Dose')}</span>
        </Reveal>
      </div>
    </section>
  );
}
