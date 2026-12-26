import { cleanup, render, screen, within, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

// Screens of other sections load on demand; on a cold test run their first load can take longer than a second.
configure({ asyncUtilTimeout: 5000 });

// Stands in for the official file: the same format and licence block, with made-up words instead of the text.
vi.mock('../content/quran', async (original) => {
  const real = await original<typeof import('../content/quran')>();
  const lines = real.SURAHS.flatMap((s) => Array.from({ length: s.ayahs }, (_, i) => `${s.n}|${i + 1}|نص ${s.n}:${i + 1}`));
  const block = ['# PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK', '#  Tanzil Quran Text (Uthmani, Version 1.1)', '#  License: Creative Commons Attribution 3.0', '#  source: Tanzil Project, tanzil.net'];
  return { ...real, loadOfficialArabic: async () => [...lines, '', ...block].join('\n') };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 4, 10, 0));
  localStorage.clear();
  window.location.hash = '';
  window.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('an embedded Tanzil text', () => {
  it('is read without any import, named with its source and licence, and shown with its copyright block', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Пропустить настройку' }));
    await user.click(screen.getByRole('button', { name: 'Личное' }));
    await user.click(await screen.findByRole('radio', { name: 'Духовное' }));
    await user.click(await screen.findByRole('radio', { name: 'Коран' }));
    expect(await screen.findByText(/Встроен арабский текст проекта Tanzil \(Tanzil Project, tanzil\.net, лицензия Creative Commons Attribution 3\.0\)/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /^1\. Аль-Фатиха/ }));
    const page = screen.getByRole('article');
    expect(within(page).getByText('نص 1:1')).toBeTruthy();
    expect(within(page).queryByText(/Текст не добавлен/)).toBeNull();
    await user.click(within(page).getByText('Источник и лицензия текста'));
    expect(within(page).getByText(/DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK/)).toBeTruthy();
    expect(within(page).getByText(/Creative Commons Attribution 3\.0/)).toBeTruthy();
  });
});
