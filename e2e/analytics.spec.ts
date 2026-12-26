import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { addGoal, expect, expectNoSidewaysScroll, openCalendar, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
const BLAME = /пропущен|провал|штраф|плохо|отста|должн|не справ|виноват|рейтинг|балл продуктивности|серия/i;

async function start(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(page, 'Английский');
}
async function problemsOn(page: Page): Promise<string[]> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
async function fileOf(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: download.suggestedFilename(), text: await readFile((await download.path())!, 'utf8') };
}

test('reviews of a day, a quarter and the year: real numbers, a kept snapshot, comparison, files', async ({ app }) => {
  await start(app);
  // The day review opens from the day page of the calendar.
  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await app.getByRole('button', { name: 'Обзор дня' }).click();
  await expect(app.locator('.review-title')).toHaveText('понедельник, 4 января');
  const plan = block(app, 'План и сделанное');
  await expect(plan).toContainText('1 из 1');
  await expect(plan.locator('.facts li').filter({ hasText: 'Осталось свободного времени' })).toBeVisible();
  // The day before had no sessions: the table says "no data" and shows no difference, instead of inventing a zero.
  const compare = block(app, 'Рядом с предыдущим периодом');
  const doneRow = compare.getByRole('row', { name: /Занятий сделано/ });
  await expect(doneRow.getByRole('cell')).toHaveText(['Нет данных', '1', '—']);

  // The words of a day are its own three questions; all of them optional.
  const own = block(app, 'Свои слова');
  await expect(own.getByRole('button', { name: 'Сохранить обзор' })).toBeDisabled();
  await own.getByLabel('Личная заметка о дне').fill('Спокойный день');
  await own.getByLabel('Что хочется перенести').fill('Чтение на среду');
  await own.getByRole('button', { name: 'Сохранить обзор' }).click();
  await expect(own.getByRole('status')).toHaveText('Обзор сохранён.');
  await expect(own).toContainText('и с тех пор не изменились');

  // The week: saved with numbers only, then the records change — the saved numbers stay, both are shown.
  await pick(app, /^Неделя$/);
  await expect(app.locator('.review-title')).toHaveText('4 января — 10 января');
  await own.getByRole('button', { name: 'Сохранить только цифры' }).click();
  await expect(own.getByRole('status')).toHaveText('Цифры периода сохранены.');
  await expect(block(app, 'Сохранённые обзоры').locator('.rows > li')).toHaveCount(2);
  await expect(block(app, 'Сохранённые обзоры')).toContainText('только цифры');
  // The second session of the week is opened from the week page and marked done on its day.
  await openCalendar(app, 'Неделя');
  await app.getByRole('button', { name: 'ср, 6', exact: true }).click();
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await openCalendar(app, 'Неделя');
  await app.getByRole('button', { name: 'Обзор недели' }).click();
  await expect(own).toContainText('С тех пор записи изменились');
  await expect(own.locator('.facts li').filter({ hasText: 'Занятий сделано' })).toHaveText(/тогда 1, сейчас 2/);
  await expect(own).toContainText('Сохранённые цифры не переписываются');
  await saved(app);
  await app.reload();
  await openView(app, 'Цели');
  await pick(app, /^Обзоры$/);
  await pick(app, /^Неделя$/);
  await expect(own.locator('.facts li').filter({ hasText: 'Занятий сделано' })).toHaveText(/тогда 1, сейчас 2/);

  // The quarter and its own questions.
  await pick(app, /^Квартал$/);
  await expect(app.locator('.review-title')).toHaveText('1-й квартал: Январь – Март');
  await expect(app.getByRole('button', { name: 'Предыдущий период' })).toBeDisabled();
  await expect(own.getByLabel('Приоритеты на следующий квартал')).toBeVisible();
  await expect(plan).toContainText('2 из');
  await app.getByRole('button', { name: 'Следующий период' }).click();
  await expect(app.locator('.review-title')).toHaveText('2-й квартал: Апрель – Июнь');
  await expect(app.locator('.review')).toContainText('Этот период ещё не начался');
  await expect(compare).toBeVisible();

  // Files: a table, the full record, and the print window for PDF.
  await app.getByRole('button', { name: 'Предыдущий период' }).click();
  const csv = await fileOf(app, () => app.getByRole('button', { name: 'Таблица CSV' }).click());
  expect(csv.name).toBe('2027-review-quarter-2027-01-01.csv');
  expect(csv.text.charCodeAt(0)).toBe(0xfeff);
  expect(csv.text).toContain('sessionsDone,2');
  expect(csv.text).toContain('goal: Английский,2/');
  const json = await fileOf(app, () => app.getByRole('button', { name: 'Файл JSON' }).click());
  expect(json.name).toBe('2027-review-quarter-2027-01-01.json');
  expect(JSON.parse(json.text)).toMatchObject({ app: '2027go', kind: 'review', period: { kind: 'quarter', start: '2027-01-01', end: '2027-03-31' }, numbers: { sessionsDone: 2 }, words: null });
  await app.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed += 1; };
  });
  await app.getByRole('button', { name: 'Печать или PDF' }).click();
  expect(await app.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // The year: the overview by chapters, from records only.
  await openCalendar(app, 'Год');
  await app.getByRole('button', { name: 'Обзор года' }).click();
  await expect(app.locator('.review-title')).toHaveText('2027 год');
  const replay = app.getByRole('region', { name: '2027: год по вашим записям' });
  await expect(replay.locator('.replay-numbers li').first()).toContainText('2');
  await replay.getByRole('tab', { name: 'Проекты и навыки' }).click();
  await expect(replay.getByRole('tabpanel')).toContainText('Нет данных');
  await replay.getByRole('tab', { name: 'Ваши слова' }).click();
  await expect(replay.getByRole('tabpanel')).toContainText('Спокойный день');
  await expect(replay.getByRole('tabpanel')).toContainText('Чтение на среду');
  await replay.getByRole('button', { name: 'Предыдущая глава' }).click();
  await expect(replay.getByRole('tab', { name: 'Время' })).toHaveAttribute('aria-selected', 'true');
  await expect(replay.getByRole('tabpanel')).toContainText('Учёба');
  await expect(own.getByLabel('План на 2028 год')).toBeVisible();
  await expect(app.locator('.review')).not.toContainText(BLAME);
  await expectNoSidewaysScroll(app);
  expect(await problemsOn(app)).toEqual([]);
});

test('analytics: charts from real records, "no data" where there is none, blocks hidden and reordered, a CSV table', async ({ app }) => {
  await start(app);
  await pick(app, /^Аналитика$/);
  const view = app.locator('.analytics');
  // Before anything is marked: the plan is there, the rest says there is no data.
  await expect(view.locator('.study-block')).toHaveCount(10);
  await expect(block(app, 'Сон')).toContainText('Нет данных');
  await expect(block(app, 'Тренировки')).toContainText('Нет данных');
  await expect(block(app, 'Проекты')).toContainText('Нет данных');
  await expect(block(app, 'Календарь года').getByRole('img', { name: /^Год: \d+%$/ })).toBeVisible();
  await expect(block(app, 'Календарь года')).toContainText('Прошло дней: 4. Осталось: 361.');

  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await openView(app, 'Цели');
  await pick(app, /^Аналитика$/);
  const plan = block(app, 'План и сделанное');
  await expect(plan.getByRole('img', { name: 'План и сделанное' })).toBeVisible();
  await expect(plan.locator('.chart-bar')).toHaveCount(1);
  await plan.getByText('Показать таблицей').click();
  await expect(plan.getByRole('row').nth(2)).toContainText('0,5 ч');
  await expect(block(app, 'Цели')).toContainText('Английский');
  await expect(block(app, 'Распределение времени')).toContainText('сделано 0,5 ч');
  await expect(block(app, 'Этот период и предыдущий').getByRole('row', { name: /Занятий сделано/ }).getByRole('cell')).toHaveText(['Нет данных', '1', '—']);
  await expect(view).not.toContainText(BLAME);

  // Months instead of weeks.
  await app.getByLabel('Период', { exact: true }).selectOption('m12');
  await expect(plan.locator('.chart-label')).toHaveText(['Янв']);

  // Blocks: hide one, move one up; the choice survives a restart.
  await app.getByRole('button', { name: 'Настроить блоки' }).click();
  const setup = block(app, 'Настроить блоки');
  await setup.getByRole('checkbox', { name: 'Календарь года' }).uncheck();
  await setup.getByRole('button', { name: 'Выше: Сон' }).click();
  await expect(view.locator('.study-grid .study-block')).toHaveCount(9);
  await expect(block(app, 'Календарь года')).toHaveCount(0);
  await saved(app);
  await app.reload();
  await openView(app, 'Цели');
  await pick(app, /^Аналитика$/);
  await expect(view.locator('.study-grid .study-block')).toHaveCount(9);
  const titles = await view.locator('.study-grid .study-block h2, .study-grid .study-block h3').allTextContents();
  expect(titles.indexOf('Сон')).toBeLessThan(titles.indexOf('Тренировки'));

  const csv = await fileOf(app, () => app.getByRole('button', { name: 'Таблица CSV' }).click());
  expect(csv.name).toBe('2027-analytics-week-2027-01-04.csv');
  const lines = csv.text.slice(1).trim().split('\r\n');
  expect(lines[0]).toBe('from,to,planned_minutes,done_minutes,sessions,sessions_done,study_minutes,project_minutes,trainings,training_minutes,sleep_average_minutes,sleep_nights,rest_days,free_days,cards_reviewed');
  expect(lines.at(-1)).toMatch(/^2027-01-04,2027-01-10,90,30,3,1,30,0,0,0,,0,/);

  expect(await problemsOn(app)).toEqual([]);
  for (const width of [320, 768, 1440]) {
    await app.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(app);
  }

  // On paper: no menu and no buttons, dark ink on white, whatever the theme on screen.
  await app.setViewportSize({ width: 1280, height: 900 });
  await openView(app, 'Настройки');
  await pick(app, /^Тёмная$/);
  await openView(app, 'Цели');
  await pick(app, /^Аналитика$/);
  await app.emulateMedia({ media: 'print' });
  await expect(app.locator('.nav')).toBeHidden();
  await expect(app.getByRole('button', { name: 'Таблица CSV' })).toBeHidden();
  expect(await app.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
  expect(await app.evaluate(() => getComputedStyle(document.querySelector('.study-block')!).backgroundColor)).toBe('rgb(255, 255, 255)');
  await app.emulateMedia({ media: 'screen' });

  // A week later the two weeks stand side by side: a plain difference, with no verdict attached.
  await app.clock.fastForward(7 * 24 * 3600 * 1000);
  const compare = block(app, 'Этот период и предыдущий');
  await expect(compare.getByRole('row', { name: /Занятий сделано/ }).getByRole('cell')).toHaveText(['1', '0', '−1']);
  await expect(compare).not.toContainText(BLAME);
});
