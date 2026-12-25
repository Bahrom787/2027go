import { readFileSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { addGoal, dragByHandle, expect, expectNoSidewaysScroll, openCalendar, openView, sampleConfig, saved, test } from './support';

const skip = (page: Page) => page.getByRole('button', { name: 'Пропустить настройку' }).click();

async function quickTask(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'Быстрая задача' }).fill(title);
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
}

async function addEvent(page: Page, title: string, start: string, end: string, remind?: string) {
  await page.getByRole('button', { name: 'Событие', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill(title);
  await dialog.getByLabel('Начало').fill(start);
  await dialog.getByLabel('Конец').fill(end);
  if (remind) await dialog.getByLabel('Напоминание').selectOption({ label: remind });
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog).toBeHidden();
}

test('a task carries a deadline, subtasks, tags and a reminder, and shows up where it matters', async ({ app }) => {
  await skip(app);
  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('button', { name: 'Добавить задачу' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Эссе');
  await dialog.getByLabel('Дедлайн').fill('2027-01-08');
  await dialog.getByLabel('Напоминание').selectOption({ label: 'За 15 мин' });
  await dialog.getByLabel('Теги').fill('Школа, срочно');
  for (const step of ['План', 'Черновик']) {
    await dialog.getByRole('textbox', { name: 'Новая подзадача' }).fill(step);
    await dialog.getByRole('button', { name: 'Добавить', exact: true }).click();
  }
  await dialog.getByRole('checkbox', { name: 'Отметить: План' }).check();
  await dialog.getByRole('button', { name: 'Сохранить' }).click();

  const card = app.locator('.task-card', { hasText: 'Эссе' });
  await expect(card).toContainText('до 8 янв.');
  await expect(card).toContainText('1 из 2');
  await expect(card).toContainText('школа');
  await app.getByRole('radio', { name: 'Предстоящие' }).check({ force: true });
  await expect(card).toBeVisible();
  await saved(app);
  await app.reload();
  await app.getByRole('button', { name: 'Главная' }).click();
  await expect(app.locator('.tile', { hasText: 'Ближайшие дедлайны' })).toContainText('Эссе');
});

test('inbox, trash with restore, and archive', async ({ app }) => {
  await skip(app);
  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('radio', { name: 'Входящие' }).check({ force: true });
  await quickTask(app, 'Идея');
  const card = app.locator('.task-card', { hasText: 'Идея' });
  await expect(card).toContainText('без дня');
  await openCalendar(app, 'День');
  await expect(app.locator('.block.task')).toHaveCount(0);

  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('radio', { name: 'Входящие' }).check({ force: true });
  await card.locator('.task-card-main').click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Без дня (во входящие)' }).uncheck();
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.getByText('Входящие пусты')).toBeVisible();
  await app.getByRole('radio', { name: 'Список', exact: true }).check({ force: true });
  await expect(card).toBeVisible();

  await card.locator('.task-card-main').click();
  await dialog.getByRole('button', { name: 'В корзину' }).click();
  await expect(card).toHaveCount(0);
  await app.getByRole('radio', { name: 'Корзина' }).check({ force: true });
  await card.getByRole('button', { name: 'Восстановить' }).click();
  await expect(app.getByText('Корзина пуста.')).toBeVisible();

  await app.getByRole('radio', { name: 'Список', exact: true }).check({ force: true });
  await card.getByLabel('Статус: Идея').selectOption({ label: 'Выполнено' });
  await card.getByRole('checkbox', { name: 'Выбрать: Идея' }).check();
  await app.getByRole('button', { name: 'В архив' }).click();
  await expect(card).toHaveCount(0);
  await app.getByRole('radio', { name: 'Архив' }).check({ force: true });
  await expect(card).toBeVisible();
  await saved(app);
  await app.reload();
  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('radio', { name: 'Архив' }).check({ force: true });
  await card.getByRole('button', { name: 'Вернуть из архива' }).click();
  await expect(card).toHaveCount(0);
});

test('many tasks move to another day at once and keep that day through restarts and replanning', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Английский');
  await app.getByRole('button', { name: 'Задачи' }).click();
  await expect(app.locator('.task-card')).toHaveCount(3);
  await app.getByRole('button', { name: 'Выбрать все' }).click();
  await app.getByLabel('Новая дата').fill('2027-01-09');
  await app.getByRole('button', { name: 'Перенести', exact: true }).click();
  await expect(app.locator('.task-card', { hasText: 'сб, 9 янв.' })).toHaveCount(3);
  await expect(app.locator('.task-card.moved')).toHaveCount(3);

  // A restart, a new limit and a new all-day event: the confirmed manual change stays where it was put.
  await saved(app);
  await app.reload();
  await openView(app, 'Настройки');
  await app.getByLabel('Дневной лимит, мин').fill('60');
  await app.goto('/#/calendar/2027-01-09/day');
  await addEvent(app, 'Гости', '09:00', '21:00');
  await app.goto('/#/calendar/2027-01-09/week');
  await expect(app.getByRole('region', { name: 'суббота, 9 января' }).locator('.chip-task')).toHaveCount(3);
  await expect(app.getByRole('region', { name: 'понедельник, 4 января' }).locator('.chip-task')).toHaveCount(0);
});

test('tasks and events move by the hour with the handle: keyboard and pointer', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Английский');
  await openCalendar(app, 'День');
  const block = app.locator('.block.task');
  await expect(block).toContainText('12:00–12:30');
  const handle = app.getByRole('button', { name: /Сдвинуть «Английский»/ });
  await handle.press('ArrowDown');
  await handle.press('ArrowDown');
  await expect(block).toContainText('12:30–13:00');

  const box = (await handle.boundingBox())!;
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await app.mouse.down();
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25, { steps: 4 });
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 51, { steps: 4 });
  await app.mouse.up();
  await expect(block).toContainText('13:30–14:00');

  await addEvent(app, 'Врач', '15:00', '16:00');
  await app.getByRole('button', { name: /Сдвинуть «Врач»/ }).press('ArrowUp');
  await expect(app.getByRole('button', { name: 'Врач, 14:45–15:45' })).toBeVisible();
  await expectNoSidewaysScroll(app);
  await saved(app);
  await app.reload();
  await expect(app.locator('.block.task')).toContainText('13:30–14:00');
});

test('a day saved as a template can be put on another day', async ({ app }) => {
  await skip(app);
  await openCalendar(app, 'День');
  await addEvent(app, 'Уборка', '10:00', '11:00');
  await app.getByRole('textbox', { name: 'Название шаблона' }).fill('Выходной');
  await app.getByRole('button', { name: 'Сохранить день как шаблон' }).click();
  await app.goto('/#/calendar/2027-01-10/day');
  await expect(app.getByRole('button', { name: 'Уборка, 10:00–11:00' })).toHaveCount(0);
  await app.getByRole('button', { name: 'Применить к этому дню' }).click();
  await expect(app.getByRole('button', { name: 'Уборка, 10:00–11:00' })).toBeVisible();
  await app.getByRole('button', { name: 'Применить к этому дню' }).click();
  await expect(app.getByRole('button', { name: 'Уборка, 10:00–11:00' })).toHaveCount(1);
  await openView(app, 'Настройки');
  await expect(app.locator('.panel', { hasText: 'Шаблоны дня' })).toContainText('Выходной');
});

test('the week timeline and the agenda show the plan; the agenda searches the whole year', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Английский');
  await openCalendar(app, 'День');
  await addEvent(app, 'Врач', '15:00', '16:00');
  await openCalendar(app, 'Лента');
  await expect(app.locator('.tl-day')).toHaveCount(7);
  await expect(app.locator('.tl-day').first()).toContainText('Врач');
  await expectNoSidewaysScroll(app);
  await openCalendar(app, 'Список');
  await expect(app.getByRole('region', { name: 'понедельник, 4 января' })).toContainText('Английский');
  await app.goto('/#/calendar/2027-06-01/agenda');
  await expect(app.getByText('Врач')).toHaveCount(0);
  await app.getByRole('searchbox').fill('врач');
  await expect(app.getByRole('region', { name: 'понедельник, 4 января' })).toContainText('Врач');
  await expectNoSidewaysScroll(app);
});

test('a reminder appears on the screen, silently, at its moment', async ({ app }) => {
  await skip(app);
  await openCalendar(app, 'День');
  await addEvent(app, 'Созвон', '10:05', '11:00', 'За 5 мин');
  const toast = app.locator('.toast');
  await expect(toast).toContainText('Через 5 мин: Созвон');
  await toast.getByRole('button', { name: 'Закрыть' }).click();
  await expect(toast).toHaveCount(0);
  expect(await app.evaluate(() => document.querySelectorAll('audio, video').length)).toBe(0);
});

test('dashboard widgets can be hidden, reordered and reset, and the layout is remembered', async ({ app }) => {
  await skip(app);
  await app.getByRole('button', { name: 'Настроить' }).click();
  const panel = app.getByRole('region', { name: 'Настроить' });
  await panel.getByRole('checkbox', { name: 'Год', exact: true }).uncheck();
  await panel.getByRole('button', { name: 'Ниже: Сегодня' }).click();
  await panel.getByRole('button', { name: 'Ниже: Сегодня' }).click();
  await expect(app.locator('#tile-year')).toHaveCount(0);
  await expect(app.locator('.tile').first()).toHaveAttribute('aria-labelledby', 'tile-next');
  await saved(app);
  await app.reload();
  await expect(app.locator('.tile').first()).toHaveAttribute('aria-labelledby', 'tile-next');
  await expect(app.locator('#tile-year')).toHaveCount(0);
  await app.getByRole('button', { name: 'Настроить' }).click();
  await app.getByRole('button', { name: 'Вернуть стандартный вид' }).click();
  await expect(app.locator('.tile').first()).toHaveAttribute('aria-labelledby', 'tile-today');
  await expect(app.locator('#tile-year')).toBeVisible();

  // Dragging a block by its handle puts it in the place of the block it is dropped on.
  // The neighbouring block is used as the target: on a phone the blocks stand in one column and only it is on the screen.
  await dragByHandle(app, app.getByRole('button', { name: 'Перетащить блок «Сегодня»' }), app.locator('.tile[data-drop="year"]'));
  await expect(app.locator('.tile').first()).toHaveAttribute('aria-labelledby', 'tile-year');
  await expect(app.locator('.tile').nth(1)).toHaveAttribute('aria-labelledby', 'tile-today');
});

test('events export to a calendar file and import from one', async ({ app }, testInfo) => {
  await skip(app);
  await openCalendar(app, 'День');
  await addEvent(app, 'Врач', '15:00', '16:00');
  await openView(app, 'Настройки');
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Экспорт событий в ICS' }).click();
  const file = testInfo.outputPath('calendar.ics');
  await (await download).saveAs(file);
  expect(readFileSync(file, 'utf8')).toContain('SUMMARY:Врач');

  const incoming = testInfo.outputPath('incoming.ics');
  writeFileSync(incoming, ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Кружок', 'DTSTART:20270104T170000', 'DTEND:20270104T180000', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
  await app.locator('input[type=file][accept*="calendar"]').setInputFiles(incoming);
  await expect(app.getByText('Добавлено событий: 1. Пропущено: 0.')).toBeVisible();
  await openCalendar(app, 'День');
  await expect(app.getByRole('button', { name: 'Кружок, 17:00–18:00' })).toBeVisible();
});

test('a file attached to a task stays with it', async ({ app }) => {
  await skip(app);
  await app.getByRole('button', { name: 'Задачи' }).click();
  await quickTask(app, 'Реферат');
  const card = app.locator('.task-card', { hasText: 'Реферат' });
  await card.locator('.task-card-main').click();
  const dialog = app.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('Введение, главы, вывод') });
  await expect(dialog.getByRole('button', { name: 'plan.txt', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await saved(app);
  await app.reload();
  await app.getByRole('button', { name: 'Задачи' }).click();
  await card.locator('.task-card-main').click();
  const download = app.waitForEvent('download');
  await dialog.getByRole('button', { name: 'plan.txt', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('plan.txt');
});

test('every screen fits its width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sizes are set by the test itself');
  test.setTimeout(120_000);
  const file = testInfo.outputPath('config.json');
  writeFileSync(file, JSON.stringify(sampleConfig(2)));
  await app.locator('input[type=file]').setInputFiles(file);
  await expect(app.locator('.bento')).toBeVisible();
  const routes = ['home', 'study', 'calendar/2027-01-05/day', 'calendar/2027-01-05/week', 'calendar/2027-01-05/timeline', 'calendar/2027-01-05/agenda', 'calendar/2027-01-05/month', 'calendar/2027-01-05/year', 'tasks', 'goals', 'settings'];
  for (const [width, height] of [[320, 640], [375, 700], [390, 844], [768, 1024], [1024, 768], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]] as const) {
    await app.setViewportSize({ width, height });
    for (const route of routes) {
      await app.goto(`/#/${route}`);
      const overflow = await app.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect([width, route, overflow]).toEqual([width, route, 0]);
    }
  }
});
