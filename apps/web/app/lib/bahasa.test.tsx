import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { BahasaProvider, bacaBahasaCookie, terjemahkan } from './bahasa';
import fs from 'node:fs';
import path from 'node:path';
import { KAMUS, KAMUS_PER_AREA } from './kamus';
import { PilihBahasa } from '../components/pilih-bahasa';
import { LandingIntro } from '../components/public/landing/landing-intro';
import { SignInView } from '../sign-in/sign-in-view';

const hapusCookie = () => {
  document.cookie = 'dd_bahasa=; Path=/; Max-Age=0';
};

describe('Bahasa tampilan', () => {
  afterEach(hapusCookie);

  it('bawaan bahasa Indonesia untuk pengunjung baru', () => {
    render(
      <BahasaProvider>
        <PilihBahasa />
        <LandingIntro />
      </BahasaProvider>,
    );
    expect(screen.getByRole('combobox', { name: /Bahasa \/ Language \/ 语言/ })).toHaveValue('id');
    expect(screen.getByRole('heading', { name: /Ruang kecil untuk bergerak dengan cara berbeda\./ })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('id');
  });

  it('ganti ke Mandarin dan Inggris kapan saja; pilihan tersimpan setelah halaman dimuat ulang', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <BahasaProvider>
        <PilihBahasa />
        <LandingIntro />
      </BahasaProvider>,
    );
    const pilih = screen.getByRole('combobox', { name: /Language/ });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['ID', 'EN', '中文']);
    await user.selectOptions(pilih, 'zh');
    expect(screen.getByRole('heading', { name: /一个小小的空间，/ })).toBeInTheDocument();
    expect(screen.getByText('小班专属课程')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('zh-Hans');
    expect(bacaBahasaCookie(document.cookie)).toBe('zh');
    await user.selectOptions(pilih, 'en');
    expect(screen.getByRole('heading', { name: /A small space to move differently\./ })).toBeInTheDocument();
    unmount();

    // "Muat ulang": provider baru membaca cookie.
    render(
      <BahasaProvider>
        <LandingIntro />
      </BahasaProvider>,
    );
    expect(await screen.findByText('Small, Exclusive Classes')).toBeInTheDocument();
  });

  it('halaman login bawaan bahasa Indonesia dan punya tombol bahasa', async () => {
    const user = userEvent.setup();
    render(
      <BahasaProvider>
        <SignInView client={{} as never} />
      </BahasaProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Masuk ke Daily Dose' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email, username, atau WhatsApp')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Language/ }), 'zh');
    expect(screen.getByRole('heading', { name: '登录 Daily Dose' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument();
  });

  it('teks yang belum diterjemahkan tetap tampil dalam bahasa Indonesia; variabel diisi', () => {
    expect(terjemahkan('zh', 'Teks yang belum ada di kamus')).toBe('Teks yang belum ada di kamus');
    expect(terjemahkan('en', 'Lihat semua {n} kelas', { n: 9 })).toBe('See all 9 classes');
    expect(terjemahkan('zh', 'Lihat semua {n} kelas', { n: 9 })).toBe('查看全部 9 门课程');
    expect(terjemahkan('id', 'Lihat semua {n} kelas', { n: 9 })).toBe('Lihat semua 9 kelas');
  });

  it('kata dengan penanda konteks: bahasa Indonesia tanpa penanda, terjemahan sesuai konteks', () => {
    expect(terjemahkan('id', 'Masuk||uang')).toBe('Masuk');
    expect(terjemahkan('en', 'Masuk||uang')).toBe('Money in');
    expect(terjemahkan('en', 'Masuk')).toBe('Sign in');
    expect(terjemahkan('en', 'Selesai||jam')).toBe('End');
    expect(terjemahkan('zh', 'Aktif||sakelar')).toBe('已开启');
    expect(terjemahkan('en', 'Aktif')).toBe('Active');
    // Penanda yang belum ada di kamus tetap tidak bocor ke layar.
    expect(terjemahkan('zh', 'Kata baru||konteks')).toBe('Kata baru');
  });

  it('setiap entri kamus punya terjemahan Inggris dan Mandarin dengan variabel yang sama', () => {
    const variabel = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const masalah = Object.entries(KAMUS).flatMap(([id, { en, zh }]) => [
      ...(!en.trim() ? [`${id}: en kosong`] : []),
      ...(!zh.trim() ? [`${id}: zh kosong`] : []),
      ...(JSON.stringify(variabel(en)) !== JSON.stringify(variabel(id)) ? [`${id}: variabel en beda`] : []),
      ...(JSON.stringify(variabel(zh)) !== JSON.stringify(variabel(id)) ? [`${id}: variabel zh beda`] : []),
      // Mandarin harus benar-benar berisi aksara Han (bukan salinan teks Indonesia/Inggris), kecuali nama/angka.
      ...(!/[一-鿿]/.test(zh) && !/^[A-Z][a-z]+$/.test(zh) ? [`${id}: zh tanpa aksara Han`] : []),
    ]);
    expect(masalah).toEqual([]);
  });

  it('setiap kunci t()/tr() di kode ada di kamus (tidak ada teks yang lupa diterjemahkan)', () => {
    const akar = path.resolve(__dirname, '..');
    const berkas: string[] = [];
    const jelajah = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) jelajah(p);
        else if (/\.(tsx?|ts)$/.test(e.name) && !/\.test\./.test(e.name)) berkas.push(p);
      }
    };
    jelajah(akar);
    const hilang = new Set<string>();
    for (const f of berkas) {
      const src = fs.readFileSync(f, 'utf8');
      if (!/useBahasa|\btr\b/.test(src)) continue;
      for (const m of src.matchAll(/\b(?:t|tr)\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const kunci = m[1]!.replace(/\\'/g, "'");
        if (!KAMUS[kunci]) hilang.add(`${path.relative(akar, f)}: ${kunci}`);
      }
    }
    // Contoh di komentar dokumentasi bahasa.tsx.
    const nyata = [...hilang].filter((h) => !h.endsWith(': Teks Indonesia'));
    expect(nyata).toEqual([]);
  });

  it('kunci yang sama di dua berkas kamus punya terjemahan yang sama', () => {
    const lihat = new Map<string, { area: string; en: string; zh: string }>();
    const bentrok: string[] = [];
    for (const [area, isi] of Object.entries(KAMUS_PER_AREA))
      for (const [kunci, e] of Object.entries(isi)) {
        const ada = lihat.get(kunci);
        if (ada && (ada.en !== e.en || ada.zh !== e.zh)) bentrok.push(`${kunci} (${ada.area} vs ${area})`);
        else if (!ada) lihat.set(kunci, { area, ...e });
      }
    expect(bentrok).toEqual([]);
  });
});
