import { writeFileSync } from 'node:fs';
import { addGoal, dragByHandle, expect, expectNoSidewaysScroll, openCalendar, sampleConfig, saved, test } from './support';

async function addEvent(page: import('@playwright/test').Page, title: string, start: string, end: string) {
  await page.getByRole('button', { name: 'Событие', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill(title);
  await dialog.getByLabel('Начало').fill(start);
  await dialog.getByLabel('Конец').fill(end);
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog).toBeHidden();
}

test('data kept in localStorage by the previous version moves to IndexedDB without loss', async ({ page }) => {
  const old = JSON.stringify(sampleConfig(2).data);
  await page.addInitScript((text) => {
    if (!localStorage.getItem('2027go:data:before-indexeddb')) localStorage.setItem('2027go:data', text);
  }, old);
  await page.clock.install({ time: new Date('2027-01-04T10:00:00+05:00') });
  await page.goto('/#/goals');
  await expect(page.getByRole('heading', { name: 'Испанский' })).toBeVisible();
  await expect(page.getByText('0 из 104 занятий')).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Испанский' })).toBeVisible();
  const keys = await page.evaluate(() => [localStorage.getItem('2027go:data'), localStorage.getItem('2027go:data:before-indexeddb')]);
  expect(keys[0]).toBeNull();
  expect(keys[1]).toBe(old);
  // The weekly commitment of the old profile is now a repeating event in the calendar.
  await openCalendar(page, 'День');
  await expect(page.getByRole('button', { name: 'Работа, 09:00–18:00' })).toBeVisible();
});

test('timed events build the hourly schedule, overlaps are reported, tasks take the free gaps', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await openCalendar(app, 'День');
  await addEvent(app, 'Школа', '08:00', '15:00');
  await addEvent(app, 'Врач', '14:00', '16:00');
  await expect(app.getByRole('button', { name: 'Школа, 08:00–15:00' })).toBeVisible();
  await expect(app.getByText('«Школа» и «Врач» пересекаются по времени.')).toBeVisible();
  // The 30-minute session of the afternoon goes to the first free gap after the events.
  await expect(app.locator('.block.task')).toContainText('16:00–16:30');
  await expectNoSidewaysScroll(app);
  await saved(app);
  await app.reload();
  await expect(app.getByRole('button', { name: 'Врач, 14:00–16:00' })).toBeVisible();
});

test('a repeating event appears every second week only', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openCalendar(app, 'День');
  await app.getByRole('button', { name: 'Событие', exact: true }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Парикмахер');
  await dialog.getByRole('radio', { name: 'По дням недели' }).check({ force: true });
  await dialog.getByRole('checkbox', { name: 'Пн' }).check({ force: true });
  await dialog.getByLabel('Как часто').selectOption({ label: 'Раз в 2 недели' });
  await dialog.getByLabel('С', { exact: true }).fill('2027-01-04');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.getByRole('button', { name: /^Парикмахер,/ })).toBeVisible();
  await app.goto('/#/calendar/2027-01-11/day');
  await expect(app.getByRole('button', { name: /^Парикмахер,/ })).toHaveCount(0);
  await app.goto('/#/calendar/2027-01-18/day');
  await expect(app.getByRole('button', { name: /^Парикмахер,/ })).toBeVisible();
});

test('"Plans changed" shows the new plan first and applies it only after confirmation', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await app.getByRole('button', { name: 'Главная' }).click();
  await app.getByRole('button', { name: 'Планы изменились' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Нужен отдых' }).check();
  await expect(dialog.getByText('«Английский»: пн, 4 янв. → вт, 5 янв.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(app.locator('.agenda-task')).toHaveCount(1);

  await app.getByRole('button', { name: 'Планы изменились' }).click();
  await dialog.getByRole('radio', { name: 'Нужен отдых' }).check();
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(app.locator('.agenda-task')).toHaveCount(0);
  await expect(app.getByText('восстановление')).toBeVisible();
  await app.goto('/#/calendar/2027-01-05/day');
  await expect(app.locator('.block.task')).toContainText('Английский');
});

test('unfinished tasks of the last week are offered new dates, never moved silently', async ({ page }, testInfo) => {
  const task = (id: string, date: string) => ({ id, goalId: null, title: `Дело ${id}`, date, minutes: 30, slot: 'day', status: 'planned', origin: 'manual' });
  const config = { app: '2027go', formatVersion: 3, data: { version: 3, onboarded: true, goals: [], tasks: [task('1', '2027-01-05'), task('2', '2027-01-06'), task('3', '2026-12-20')] } };
  const file = testInfo.outputPath('config.json');
  writeFileSync(file, JSON.stringify(config));
  await page.clock.install({ time: new Date('2027-01-07T10:00:00+05:00') });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('За последние 7 дней остались 2 невыполненные задачи.')).toBeVisible();
  await page.goto('/#/calendar/2027-01-07/day');
  await expect(page.locator('.block.task')).toHaveCount(0);

  await page.getByRole('button', { name: 'Главная' }).click();
  await page.getByRole('button', { name: 'Предложить перенос' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.changes li')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(page.getByText(/За последние 7 дней/)).toHaveCount(0);
  await expect(page.locator('.agenda-task')).toHaveCount(2);
});

test('the week shows events and tasks; both can be dragged to another day by the handle', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await openCalendar(app, 'День');
  await addEvent(app, 'Врач', '15:00', '16:00');
  await openCalendar(app, 'Неделя');
  const monday = app.getByRole('region', { name: 'понедельник, 4 января' });
  const tuesday = app.getByRole('region', { name: 'вторник, 5 января' });
  await expect(monday.locator('.chip-task')).toHaveCount(1);
  await expectNoSidewaysScroll(app);
  await dragByHandle(app, app.getByRole('button', { name: 'Перетащить «Английский» на другой день' }).first(), tuesday);
  await expect(tuesday.locator('.chip-task')).toHaveCount(1);
  await expect(monday.locator('.chip-task')).toHaveCount(0);
  await dragByHandle(app, app.getByRole('button', { name: 'Перетащить «Врач» на другой день' }), tuesday);
  await expect(tuesday.locator('.chip-event')).toHaveCount(1);
  await expect(monday.locator('.chip-event')).toHaveCount(0);
});

test('tasks: quick add, search, board columns by status', async ({ app }, testInfo) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('textbox', { name: 'Быстрая задача' }).fill('Купить тетради');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(app.locator('.task-card')).toHaveCount(4);
  await app.getByRole('searchbox').fill('тетр');
  await expect(app.locator('.task-card')).toHaveCount(1);
  await app.getByRole('searchbox').fill('');

  await app.getByRole('radio', { name: 'Канбан' }).check({ force: true });
  const planned = app.getByRole('region', { name: 'Запланировано' });
  const done = app.getByRole('region', { name: 'Выполнено' });
  await expect(planned.locator('.task-card')).toHaveCount(4);
  await planned.getByLabel('Статус: Купить тетради').selectOption({ label: 'В процессе' });
  await expect(app.getByRole('region', { name: 'В процессе' }).locator('.task-card')).toHaveCount(1);
  await expectNoSidewaysScroll(app);
  if (testInfo.project.name !== 'phone') {
    // On a phone the columns are stacked and the target is off screen; the status list above does the same there.
    await dragByHandle(app, planned.locator('.task-card .grip').first(), done);
    await expect(done.locator('.task-card')).toHaveCount(1);
  }
});

test('each month has its own goals and they survive a restart', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openCalendar(app, 'Месяц');
  await expect(app.getByRole('heading', { level: 1, name: 'Январь' })).toBeVisible();
  await app.getByRole('textbox', { name: 'Новая цель месяца' }).fill('Определить уровень английского');
  await app.getByRole('button', { name: 'Добавить' }).click();
  await app.getByRole('checkbox', { name: 'Отметить: Определить уровень английского' }).check();
  await expectNoSidewaysScroll(app);
  await saved(app);
  await app.reload();
  await expect(app.getByRole('checkbox', { name: 'Отметить: Определить уровень английского' })).toBeChecked();
  await app.getByRole('button', { name: 'Главная' }).click();
  await expect(app.getByRole('heading', { name: 'Цели месяца: Январь' })).toBeVisible();
});

test('a confirmed holiday switches study-only events off', async ({ app }) => {
  await app.getByRole('button', { name: 'Добавить дело' }).click();
  await app.getByLabel('Название дела').fill('Школа');
  await app.getByLabel('Когда действует').selectOption({ label: 'Только учебные недели' });
  await app.getByRole('button', { name: 'Готово, составить план' }).click();
  await openCalendar(app, 'День');
  await expect(app.getByRole('button', { name: 'Школа, 08:00–15:00' })).toBeVisible();

  await app.getByRole('button', { name: 'Настройки' }).click();
  await app.getByRole('button', { name: 'Добавить период' }).click();
  await app.getByLabel('Название периода').fill('Каникулы');
  await openCalendar(app, 'День');
  await expect(app.getByRole('button', { name: 'Школа, 08:00–15:00' })).toHaveCount(0);
});
