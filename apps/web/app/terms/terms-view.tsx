'use client';

import Link from 'next/link';
import { PublicFooter } from '../components/public/public-footer';
import { PublicHeader } from '../components/public/public-header';
import { PublicPageHero } from '../components/public/public-page';
import { useBahasa } from '../lib/bahasa';
import { BERLAKU_SEJAK, CATATAN_TERJEMAHAN_SYARAT, PASAL_SYARAT, VERSI_SYARAT } from '../lib/syarat-ketentuan';

/** Pasal yang paling sering ditanyakan; ditebalkan di daftar isi supaya mudah ditemukan. */
const PENTING = new Set(['masa-berlaku', 'perpanjangan', 'hak-studio', 'pembatalan', 'refund']);

export function TermsView() {
  const { t, bahasa } = useBahasa();
  return (
    <div className="ed-scope min-w-0 overflow-x-clip bg-ed-cream text-ed-ink">
      <a className="skip-link" href="#terms-main">
        {t('Langsung ke isi syarat & ketentuan')}
      </a>
      <PublicHeader variant="editorial" />
      <main id="terms-main">
        <PublicPageHero
          eyebrow={t('Ketentuan Keanggotaan & Layanan')}
          title={t('Syarat & Ketentuan Studio')}
          description={t('Berlaku untuk pendaftaran akun, pembelian paket, perpanjangan, pemesanan kelas, dan penggunaan studio Daily Dose Pilates.')}
        />

        <section className="py-[clamp(48px,7vw,104px)]">
          <div className="ed-wrap">
            <div className="mx-auto grid max-w-3xl gap-8">
              <p className="m-0 text-sm text-ed-muted">
                {t('Versi {versi} · berlaku sejak {tanggal}', { versi: VERSI_SYARAT, tanggal: t(BERLAKU_SEJAK) })}
              </p>
              {bahasa !== 'id' && <p className="m-0 text-sm italic text-ed-muted">{t(CATATAN_TERJEMAHAN_SYARAT)}</p>}

              <div className="border border-ed-line bg-white p-5 text-[15px] leading-[1.7] text-ed-ink">
                <p className="m-0 font-semibold">{t('Yang paling penting:')}</p>
                <ul className="m-0 mt-2 list-disc space-y-1 pl-5 text-ed-muted">
                  <li>{t('Masa berlaku sesuai paket yang dibeli. Lewat masa berlaku, paket dan sisa sesinya hangus otomatis.')}</li>
                  <li>{t('Perpanjangan berbayar, lamanya sesuai paket perpanjangan yang dibeli, dan maksimal 3 kali per paket.')}</li>
                  <li>{t('Batal, ganti jadwal, atau pindah sesi paling lambat 12 jam sebelum kelas dan tergantung kondisi di lapangan. Lewat dari itu atau tidak hadir, sesi tetap terpotong.')}</li>
                  <li>{t('Pembayaran final dan tidak dapat dikembalikan.')}</li>
                  <li>{t('Studio berhak memotong, membekukan, atau membatalkan paket sesuai Pasal 7.')}</li>
                </ul>
              </div>

              <nav aria-labelledby="daftar-isi" className="border-t border-ed-line pt-6">
                <h2 id="daftar-isi" className="m-0 text-lg font-medium text-ed-ink">
                  {t('Daftar isi')}
                </h2>
                <ol className="m-0 mt-3 grid list-none gap-1 p-0 text-[15px] sm:grid-cols-2">
                  {PASAL_SYARAT.map((p) => (
                    <li key={p.id}>
                      <a
                        href={`#${p.id}`}
                        className={`inline-flex min-h-11 items-center text-ed-green underline-offset-4 hover:underline ${PENTING.has(p.id) ? 'font-semibold' : ''}`}
                      >
                        {t(p.judul)}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>

              {PASAL_SYARAT.map((p) => (
                <article key={p.id} id={p.id} className="scroll-mt-24 space-y-3 border-t border-ed-line pt-6">
                  <h2 className="m-0 text-xl font-medium tracking-[-0.03em] text-ed-ink">{t(p.judul)}</h2>
                  <ol className="m-0 list-decimal space-y-2 pl-5 text-[15px] leading-[1.7] text-ed-muted marker:text-ed-ink">
                    {p.butir.map((b) => (
                      <li key={b}>{t(b)}</li>
                    ))}
                  </ol>
                </article>
              ))}

              <article className="space-y-3 border-t border-ed-line pt-6">
                <h2 className="m-0 text-xl font-medium tracking-[-0.03em] text-ed-ink">{t('Pertanyaan')}</h2>
                <p className="m-0 text-[15px] leading-[1.7] text-ed-muted">
                  {t('Hubungi WhatsApp studio atau front desk cabang terdekat. Baca juga')}{' '}
                  <Link href="/privacy" className="text-ed-green underline underline-offset-4">
                    {t('Kebijakan Privasi')}
                  </Link>
                  .
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <Link
                    href="/contact"
                    className="inline-flex min-h-11 items-center bg-ed-green px-4 text-sm font-semibold text-white no-underline transition hover:bg-ed-forest"
                  >
                    {t('Hubungi Kami')}
                  </Link>
                </div>
              </article>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter variant="editorial" />
    </div>
  );
}
