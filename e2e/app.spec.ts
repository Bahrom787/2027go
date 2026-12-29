import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, expectNoSidewaysScroll, openCalendar, openView, sampleConfig, saved, test } from './support';

test('first run: setup can be skipped and leads to an empty, usable planner', async ({ app }) => {
  await expect(app.getByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeVisible();
  await expectNoSidewaysScroll(app);
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'понедельник, 4 января' })).toBeVisible();
  await expect(app.getByText('На сегодня ничего не запланировано.')).toBeVisible();
  await expectNoSidewaysScroll(app);
});

test('setup builds the year plan and reports a sleep conflict honestly', async ({ app }) => {
  await app.getByRole('button', { name: 'Добавить дело' }).click();
  await app.getByLabel('Название дела').fill('Учёба');
  await app.getByLabel('Конец').fill('23:30');
  await expect(app.getByText(/дела заканчиваются в 23:30, до подъёма остаётся 7 ч 30 мин/).first()).toBeVisible();
  await expect(app.getByText(/Сокращать сон приложение не предлагает/)).toBeVisible();
  await app.getByRole('checkbox', { name: /Математика/ }).check();
  await app.getByRole('button', { name: 'Готово, составить план' }).click();

  await openView(app, 'Цели');
  await expect(app.getByRole('heading', { name: 'Математика' })).toBeVisible();
  await saved(app);
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Математика' })).toBeVisible();
  await expectNoSidewaysScroll(app);
});

test('a goal fills the year, done sessions drive the progress, data survives a restart', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(app, 'Цели');
  await app.getByRole('button', { name: 'Новая цель' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Английский');
  await expect(dialog.getByText('Получится 156 занятий, всего 78 ч.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.getByText('0 из 156 занятий')).toBeVisible();

  await openCalendar(app, 'Год');
  await expect(app.locator('button.cell')).toHaveCount(365);
  await expect(app.getByRole('button', { name: '31 декабря: запланировано, 30 мин' })).toBeVisible();
  await expectNoSidewaysScroll(app);

  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await saved(app);
  await app.reload();
  await openView(app, 'Цели');
  await expect(app.getByText('1 из 156 занятий')).toBeVisible();
});

test('a backup can be saved, everything erased, and the backup restored', async ({ app }, testInfo) => {
  await app.getByRole('checkbox', { name: /Чтение книг/ }).check();
  await app.getByRole('button', { name: 'Готово, составить план' }).click();
  await openView(app, 'Настройки');
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  const file = testInfo.outputPath('backup.json');
  await (await download).saveAs(file);
  expect(JSON.parse(readFileSync(file, 'utf8')).data.goals).toHaveLength(1);

  await app.getByRole('button', { name: 'Стереть все данные' }).click();
  await app.getByRole('button', { name: 'Да, стереть всё' }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeVisible();

  await app.locator('input[type=file]').setInputFiles(file);
  await openView(app, 'Цели');
  await expect(app.getByRole('heading', { name: 'Чтение книг' })).toBeVisible();
});

for (const version of [1, 2] as const) {
  test(`a configuration file in format ${version} loads during setup`, async ({ app }, testInfo) => {
    const file = testInfo.outputPath(`config-v${version}.json`);
    writeFileSync(file, JSON.stringify(sampleConfig(version)));
    await app.locator('input[type=file]').setInputFiles(file);
    await openView(app, 'Цели');
    await expect(app.getByRole('heading', { name: 'Испанский' })).toBeVisible();
    await expect(app.getByText('0 из 104 занятий')).toBeVisible();
  });
}

test('a broken or foreign file is refused without touching the data', async ({ app }, testInfo) => {
  const file = testInfo.outputPath('broken.json');
  writeFileSync(file, '{"app":"other","data":');
  await app.locator('input[type=file]').setInputFiles(file);
  await expect(app.getByRole('alert')).toContainText('Это не файл копии «2027»');
  await expect(app.getByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeVisible();
});

test('language, theme and accent switch and are remembered', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(app, 'Настройки');
  await app.getByRole('radio', { name: 'Тёмная' }).check({ force: true });
  // On a low screen the bottom bar may lie over the colours until they are scrolled to the middle.
  await app.getByRole('radio', { name: 'Изумруд' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await app.getByRole('radio', { name: 'Изумруд' }).check({ force: true });
  await app.getByRole('radio', { name: 'English' }).check({ force: true });
  await saved(app);
  await app.reload();
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(app.locator('html')).toHaveAttribute('lang', 'en');
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(app.locator('html')).toHaveAttribute('data-accent', 'emerald');
  await expectNoSidewaysScroll(app);
});

// The owner's own configuration never enters the repository. Point PERSONAL_CONFIG at the file to check it locally.
test('the personal configuration file loads', async ({ app }) => {
  const file = process.env.PERSONAL_CONFIG;
  test.skip(!file || !existsSync(file), 'PERSONAL_CONFIG is not set');
  const expected = JSON.parse(readFileSync(file!, 'utf8')).data;
  await app.locator('input[type=file]').setInputFiles(file!);
  await openView(app, 'Цели');
  await expect(app.locator('.goal')).toHaveCount(expected.goals.length);
  await openView(app, 'Настройки');
  await expect(app.locator('.profile-summary')).toBeVisible();
});

// Read from the owner's own file at run time; nothing of it is written into the repository.
test('the personal configuration is ready for 1 January 2027: time zone, week, clock and the first day', async ({ app }) => {
  const file = process.env.PERSONAL_CONFIG;
  test.skip(!file || !existsSync(file), 'PERSONAL_CONFIG is not set');
  test.setTimeout(90_000);
  await app.clock.setSystemTime(new Date('2026-12-31T23:58:00+05:00'));
  await app.locator('input[type=file]').waitFor({ state: 'attached' });
  await app.waitForLoadState('networkidle');
  await app.reload();
  await app.locator('input[type=file]').setInputFiles(file!);
  await expect(app.locator('.home-view')).toContainText('До 1 января 2027 остался 1 день');
  await openView(app, 'Настройки');
  await expect(app.getByLabel('Часовой пояс')).toHaveValue('Asia/Tashkent');
  await expect(app.getByLabel('Начало недели')).toHaveValue('monday');
  await expect(app.getByLabel('Формат времени')).toHaveValue('24');
  await saved(app);
  const stored = await app.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const get = open.result.transaction('kv').objectStore('kv').get('data');
      get.onsuccess = () => resolve(get.result as string);
    };
  }));
  const data = JSON.parse(stored) as { version: number; tasks: { date: string; title: string; deletedAt: string | null; goalId: string | null }[] };
  expect(data.version).toBe(19);
  const firstDay = data.tasks.filter((t) => t.date === '2027-01-01' && t.deletedAt === null);

  // Midnight in Tashkent: the app moves to the first day by itself.
  await app.clock.fastForward('00:03:00');
  await openView(app, 'Главная');
  await expect(app.locator('.home-view')).toContainText(/пятница, 1 января/i);
  await expect(app.locator('.nav')).toContainText('день 1 из 365');
  await expect(app.locator('.home-view')).toContainText('00:01');
  await openCalendar(app, 'День');
  await expect(app).toHaveURL(/2027-01-01\/day/);
  for (const task of firstDay.filter((t) => t.goalId === null).slice(0, 5)) await expect(app.locator('main')).toContainText(task.title);
  await openCalendar(app, 'Неделя');
  await expect(app.locator('.week-grid > .week-col').first()).toContainText('1');
  await openCalendar(app, 'Год');
  await expect(app.locator('.months .month')).toHaveCount(12);
  await expectNoSidewaysScroll(app);
});

test('the personal plan for 2027 keeps sleep free on every day of the year', async ({ app: _app }) => {
  const file = process.env.PERSONAL_CONFIG;
  test.skip(!file || !existsSync(file), 'PERSONAL_CONFIG is not set');
  const { sanitize } = await import('../src/storage/storage');
  const { layoutDay, routineOf } = await import('../src/domain/day');
  const { yearDays } = await import('../src/domain/dates');
  const data = sanitize(JSON.parse(readFileSync(file!, 'utf8')).data);
  const { wake, bed } = routineOf(data);
  let placed = 0;
  for (const date of yearDays()) {
    const tasks = data.tasks.filter((t) => t.date === date && t.deletedAt === null && t.time === null);
    for (const p of layoutDay(data, date, tasks).placed) {
      placed += 1;
      // Sleep runs from `bed` (in minutes after the day's start, possibly past midnight) to the next wake-up.
      expect(p.start, `${date}: a task before waking`).toBeGreaterThanOrEqual(wake);
      expect(p.end, `${date}: a task in sleep time`).toBeLessThanOrEqual(bed);
    }
  }
  expect(placed).toBeGreaterThan(0);
});
