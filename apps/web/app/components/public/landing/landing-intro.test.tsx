import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it, vi } from 'vitest';
import { LandingIntro } from './landing-intro';

// Tes ini memeriksa salinan berbahasa Inggris: render dalam bahasa EN (bawaan aplikasi bahasa Indonesia).
vi.mock('../../../lib/bahasa', async (asli) => {
  const m = await asli<typeof import('../../../lib/bahasa')>();
  return { ...m, useBahasa: () => ({ bahasa: 'en' as const, setBahasa: () => undefined, t: (x: string, v?: Record<string, string | number>) => m.terjemahkan('en', x, v) }) };
});


describe('LandingIntro', () => {
  it('menampilkan judul pengantar dan empat keunggulan studio dengan anchor lama', async () => {
    const view = render(<LandingIntro />);

    const section = view.container.querySelector('section');
    expect(section).toHaveAttribute('id', 'about');
    expect(section).toHaveClass('ed-scope');
    expect(
      screen.getByRole('heading', { level: 2, name: 'A small space to move differently.' }),
    ).toBeInTheDocument();

    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    [
      'Small, Exclusive Classes',
      'Certified Instructors',
      'Modern Pilates Equipment',
      'A Calm Studio',
    ].forEach((title, index) => {
      expect(within(items[index]!).getByRole('heading', { level: 3, name: title })).toBeVisible();
    });
    expect(within(items[0]!).getByText('Up to 4 people per session')).toBeInTheDocument();
    expect((await axe(view.container)).violations).toHaveLength(0);
  });
});
