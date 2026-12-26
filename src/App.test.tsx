import { cleanup, render, screen, waitFor, within, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { readStored } from './storage/db';

// Screens of other sections load on demand; on a cold test run their first load can take longer than a second.
configure({ asyncUtilTimeout: 5000 });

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

/** Renders the app and leaves the first-run setup without filling anything in. */
async function start() {
  const view = render(<App />);
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Пропустить настройку' }));
  return view;
}

async function openCalendar(user: ReturnType<typeof userEvent.setup>, mode: 'День' | 'Год') {
  await user.click(screen.getByRole('button', { name: 'Календарь' }));
  await user.click(await screen.findByRole('radio', { name: mode }));
}

async function addGoal(title: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Цели' }));
  await user.click(await screen.findByRole('button', { name: 'Новая цель' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText('Название'), title);
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
  return user;
}

describe('the app', () => {
  it('opens in Russian with a setup screen that can be skipped entirely', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeTruthy();
    await waitFor(() => expect(document.documentElement.lang).toBe('ru'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Пропустить настройку' }));
    expect(screen.getByRole('heading', { level: 1, name: 'понедельник, 4 января' })).toBeTruthy();
    expect(screen.getByText('На сегодня ничего не запланировано.')).toBeTruthy();
  });

  it('builds the year plan from the setup: commitments, sleep and chosen goals', async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Добавить дело' }));
    await user.type(screen.getByLabelText('Название дела'), 'Учёба');
    const end = screen.getByLabelText('Конец');
    await user.clear(end);
    await user.type(end, '23:30');
    // Ending at 23:30 with a 07:00 wake-up leaves 7 h 30 min: the conflict is shown, not hidden.
    expect(screen.getAllByText(/дела заканчиваются в 23:30, до подъёма остаётся 7 ч 30 мин/)).toHaveLength(5);
    expect(screen.getByText(/Сокращать сон приложение не предлагает/)).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Математика/ }));
    await user.click(screen.getByRole('button', { name: 'Готово, составить план' }));

    await user.click(screen.getByRole('button', { name: 'Цели' }));
    expect(await screen.findByRole('heading', { name: 'Математика' })).toBeTruthy();
    // Thursday has no free time left after the commitment, so its sessions moved to the weekend.
    await openCalendar(user, 'Год');
    expect(screen.getByRole('button', { name: '7 января: свободно' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '9 января: запланировано, 45 мин' })).toBeTruthy();
    await waitFor(async () => expect((await readStored()).data.events[0]).toMatchObject({ title: 'Учёба', end: '23:30', repeat: { weekdays: [0, 1, 2, 3, 4] } }));
  });

  it('fills the year when a goal is added and shows a live preview before saving', async () => {
    await start();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Цели' }));
    await user.click(await screen.findByRole('button', { name: 'Новая цель' }));
    const dialog = await screen.findByRole('dialog');
    // Monday, Wednesday, Friday by 30 minutes, from today (4 January) to the end of the year.
    expect(within(dialog).getByText('Получится 156 занятий, всего 78 ч.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Введите название цели.');
    await user.type(within(dialog).getByLabelText('Название'), 'Английский');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Английский' })).toBeTruthy();
    expect(screen.getByText('0 из 156 занятий')).toBeTruthy();

    await openCalendar(user, 'Год');
    expect(screen.getByRole('button', { name: '31 декабря: запланировано, 30 мин' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5 января: свободно' })).toBeTruthy();
  });

  it('calculates progress from what is actually marked done', async () => {
    await start();
    const user = await addGoal('Английский');
    await openCalendar(user, 'День');
    await user.click(screen.getAllByRole('checkbox', { name: 'Отметить выполненной: Английский' })[0]!);
    await user.click(screen.getByRole('button', { name: 'Цели' }));
    expect(await screen.findByText('1 из 156 занятий')).toBeTruthy();
    expect(screen.getByText('Сделано 30 мин из 78 ч')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Прогресс цели «Английский»' }).getAttribute('aria-valuenow')).toBe('1');
  });

  it('lets a scheduled task be edited and keeps the edit', async () => {
    await start();
    const user = await addGoal('Английский');
    await openCalendar(user, 'День');
    await user.click(screen.getByRole('button', { name: 'Изменить: Английский' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Название'), 'Разговорный клуб');
    const minutes = within(dialog).getByLabelText('План, мин');
    await user.clear(minutes);
    await user.type(minutes, '45');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    // The task shows in the hourly schedule and in the list.
    expect(screen.getAllByText('Разговорный клуб')).toHaveLength(2);
    expect(screen.getByText('Запланировано 45 мин из 3 ч')).toBeTruthy();
  });

  it('adds a one-off task and warns before a day gets overloaded', async () => {
    await start();
    const user = userEvent.setup();
    await openCalendar(user, 'День');
    await user.click(screen.getByRole('button', { name: 'Добавить задачу' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Название'), 'Генеральная уборка');
    const minutes = within(dialog).getByLabelText('План, мин');
    await user.clear(minutes);
    await user.type(minutes, '240');
    expect(within(dialog).getByRole('status').textContent).toContain('День будет перегружен');
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    expect(screen.getByText(/День перегружен на 1 ч/)).toBeTruthy();
  });

  it('keeps goals, tasks and settings after a restart', async () => {
    const first = await start();
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Настройки' }));
    await user.click(await screen.findByRole('radio', { name: 'English' }));
    // English texts are a separate file loaded on first use, so the switch takes a moment.
    expect(await screen.findByRole('button', { name: 'Goals' })).toBeTruthy();
    first.unmount();

    await waitFor(async () => expect((await readStored()).data.goals[0]?.title).toBe('Английский'));
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Goals' }));
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(screen.getByRole('heading', { name: 'Английский' })).toBeTruthy();
    expect(screen.getByText('0 of 156 sessions')).toBeTruthy();
  });

  it('replans future sessions when a rest day is added', async () => {
    await start();
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Настройки' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Пн' }));
    await openCalendar(user, 'Год');
    // Monday became a rest day: its session moved to Tuesday.
    expect(screen.getByRole('button', { name: '11 января: свободно' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '12 января: запланировано, 30 мин' })).toBeTruthy();
  });

  it('shows what "Plans changed" would move and applies it only after confirmation', async () => {
    await start();
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Главная' }));
    await user.click(screen.getByRole('button', { name: 'Планы изменились' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Нужен отдых' }));
    expect(within(dialog).getByText('«Английский»: пн, 4 янв. → вт, 5 янв.')).toBeTruthy();
    // Nothing has moved yet.
    expect((await readStored()).data.dayModes).toEqual({});
    await user.click(within(dialog).getByRole('button', { name: 'Применить' }));
    await waitFor(async () => {
      const { data } = await readStored();
      expect(data.dayModes).toEqual({ '2027-01-04': 'recovery' });
      expect(data.tasks.find((t) => t.patternDate === '2027-01-04')).toMatchObject({ date: '2027-01-05', locked: true });
    });
    expect(screen.getByText('восстановление')).toBeTruthy();
  });

  it('adds a timed event, shows it in the hourly schedule and reports an overlap', async () => {
    await start();
    const user = userEvent.setup();
    await openCalendar(user, 'День');
    for (const [title, from, to] of [['Школа', '08:00', '15:00'], ['Врач', '14:00', '16:00']] as const) {
      await user.click(screen.getByRole('button', { name: 'Событие' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('Название'), title);
      for (const [label, value] of [['Начало', from], ['Конец', to]] as const) {
        const input = within(dialog).getByLabelText(label);
        await user.clear(input);
        await user.type(input, value);
      }
      await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    }
    expect(screen.getByRole('button', { name: 'Школа, 08:00–15:00' })).toBeTruthy();
    expect(screen.getByText('«Школа» и «Врач» пересекаются по времени.')).toBeTruthy();
  });

  it('moves a task across the board by changing its status and keeps month goals', async () => {
    await start();
    const user = await addGoal('Английский');
    await user.click(screen.getByRole('button', { name: 'Задачи' }));
    await user.click(await screen.findByRole('radio', { name: 'Канбан' }));
    const planned = screen.getByRole('region', { name: 'Запланировано' });
    expect(within(planned).getAllByRole('listitem')).toHaveLength(3);
    await user.selectOptions(within(planned).getAllByRole('combobox')[0]!, 'В процессе');
    expect(within(screen.getByRole('region', { name: 'В процессе' })).getAllByRole('listitem')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Календарь' }));
    await user.click(await screen.findByRole('radio', { name: 'Месяц' }));
    await user.type(screen.getByRole('textbox', { name: 'Новая цель месяца' }), 'Определить уровень английского');
    await user.click(screen.getByRole('button', { name: 'Добавить' }));
    await user.click(screen.getByRole('checkbox', { name: 'Отметить: Определить уровень английского' }));
    await waitFor(async () => expect((await readStored()).data.monthPlans['1']).toMatchObject([{ text: 'Определить уровень английского', done: true }]));
  });
});
