import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { STORAGE_KEY } from './storage/storage';

// Monday, 4 January 2027.
const NOW = new Date(2027, 0, 4, 10, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  window.location.hash = '';
  window.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function addGoal(title: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Цели' }));
  await user.click(screen.getByRole('button', { name: 'Новая цель' }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByLabelText('Название'), title);
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
  return user;
}

describe('the app', () => {
  it('opens in Russian with an empty schedule and a way forward', () => {
    render(<App />);
    expect(document.documentElement.lang).toBe('ru');
    expect(screen.getByRole('heading', { level: 1, name: '4 января' })).toBeTruthy();
    expect(screen.getByText(/Добавьте цель, и весь 2027 год заполнится/)).toBeTruthy();
  });

  it('fills the year when a goal is added and shows a live preview before saving', async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Цели' }));
    await user.click(screen.getByRole('button', { name: 'Новая цель' }));
    const dialog = screen.getByRole('dialog');
    // Monday, Wednesday, Friday by 30 minutes, from today (4 January) to the end of the year.
    expect(within(dialog).getByText('Получится 156 занятий, всего 78 ч.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Введите название цели.');
    await user.type(within(dialog).getByLabelText('Название'), 'Английский');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Английский' })).toBeTruthy();
    expect(screen.getByText('0 из 156 занятий')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Год' }));
    expect(screen.getByRole('button', { name: '31 декабря: запланировано, 30 мин' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5 января: свободно' })).toBeTruthy();
  });

  it('calculates progress from what is actually marked done', async () => {
    render(<App />);
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'День' }));
    await user.click(screen.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }));
    await user.click(screen.getByRole('button', { name: 'Цели' }));
    expect(screen.getByText('1 из 156 занятий')).toBeTruthy();
    expect(screen.getByText('Сделано 30 мин из 78 ч')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Прогресс цели «Английский»' }).getAttribute('aria-valuenow')).toBe('1');
  });

  it('lets a scheduled task be edited and keeps the edit', async () => {
    render(<App />);
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'День' }));
    await user.click(screen.getByRole('button', { name: 'Изменить: Английский' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Название'), 'Разговорный клуб');
    const minutes = within(dialog).getByLabelText('План, мин');
    await user.clear(minutes);
    await user.type(minutes, '45');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    expect(screen.getByText('Разговорный клуб')).toBeTruthy();
    expect(screen.getByText('Запланировано 45 мин из 3 ч')).toBeTruthy();
  });

  it('adds a one-off task and warns before a day gets overloaded', async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Добавить задачу' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Название'), 'Генеральная уборка');
    const minutes = within(dialog).getByLabelText('План, мин');
    await user.clear(minutes);
    await user.type(minutes, '240');
    expect(within(dialog).getByRole('status').textContent).toContain('День будет перегружен');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    expect(screen.getByText(/День перегружен на 1 ч/)).toBeTruthy();
  });

  it('keeps goals, tasks and settings after a restart', async () => {
    const first = render(<App />);
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Настройки' }));
    await user.click(screen.getByRole('radio', { name: 'English' }));
    expect(screen.getByRole('button', { name: 'Goals' })).toBeTruthy();
    first.unmount();

    expect(localStorage.getItem(STORAGE_KEY)).toContain('Английский');
    render(<App />);
    expect(document.documentElement.lang).toBe('en');
    await user.click(screen.getByRole('button', { name: 'Goals' }));
    expect(screen.getByRole('heading', { name: 'Английский' })).toBeTruthy();
    expect(screen.getByText('0 of 156 sessions')).toBeTruthy();
  });

  it('replans future sessions when a rest day is added', async () => {
    render(<App />);
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Настройки' }));
    await user.click(screen.getByRole('checkbox', { name: 'Пн' }));
    await user.click(screen.getByRole('button', { name: 'Год' }));
    // Monday became a rest day: its session moved to Tuesday.
    expect(screen.getByRole('button', { name: '11 января: свободно' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '12 января: запланировано, 30 мин' })).toBeTruthy();
  });
});
