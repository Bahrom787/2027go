import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, NOW, openCalendar, openView, saved, test } from './support';

const panel = (page: Page, title: string) => page.locator('section.panel', { has: page.getByRole('heading', { name: title, exact: true }) });
async function skip(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
}
function stored(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const get = open.result.transaction('kv').objectStore('kv').get('data');
      get.onsuccess = () => resolve(get.result as string);
    };
  }));
}
async function addExam(page: Page, title: string, date: string, time: string) {
  await openView(page, 'Учёба');
  const block = page.locator('.study-block', { has: page.getByRole('heading', { name: 'Даты экзаменов' }) });
  await block.getByRole('button', { name: 'Добавить экзамен' }).click();
  await block.getByLabel('Название', { exact: true }).fill(title);
  await block.getByLabel('Вид').selectOption('sat');
  await block.getByLabel('Дата', { exact: true }).fill(date);
  await block.getByLabel('Начало (если известно)').fill(time);
  await block.getByLabel('Место').fill('Тестовый центр');
  await block.getByRole('button', { name: 'Сохранить' }).click();
  await expect(block).toContainText(title);
  await saved(page);
}

test('mood and achievements widgets show only marks and titles, follow the wellbeing switch, and can be switched off', async ({ app }) => {
  await skip(app);
  const mood = app.locator('.tile', { has: app.getByRole('heading', { name: 'Настроение и силы' }) });
  const achievements = app.locator('.tile', { has: app.getByRole('heading', { name: 'Достижения' }) });
  await expect(mood).toContainText('На этой неделе отметок пока нет.');
  await expect(achievements).toContainText('Здесь появятся достижения');
  // A mark of today with a private text: the widget shows the marks, never the text.
  await mood.getByRole('button', { name: 'Записать' }).click();
  await app.getByLabel('Настроение', { exact: true }).selectOption('4');
  await app.getByLabel('Мысли', { exact: true }).fill('Очень личная мысль');
  await app.getByRole('button', { name: 'Сохранить запись' }).click();
  await saved(app);
  await openView(app, 'Главная');
  await expect(mood.locator('li[aria-label*="настроение 4 из 5"]')).toHaveCount(1);
  await expect(mood).not.toContainText('Очень личная');
  // An achievement written in Tools appears on the home screen.
  await openView(app, 'Инструменты');
  await app.locator('.segmented label').filter({ hasText: /^Достижения$/ }).click();
  await app.getByLabel('Что произошло').fill('Первый пробный SAT');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  await saved(app);
  await openView(app, 'Главная');
  await expect(achievements).toContainText('Записано 1 достижение');
  await expect(achievements).toContainText('Первый пробный SAT');
  // Both switch off like any widget.
  await app.getByRole('button', { name: 'Настроить' }).click();
  await app.getByRole('checkbox', { name: 'Настроение и силы' }).uncheck();
  await app.getByRole('checkbox', { name: 'Достижения' }).uncheck();
  await expect(mood).toHaveCount(0);
  await expect(achievements).toHaveCount(0);
});

test('under the password protection mood and energy marks are encrypted on the device, not only hidden', async ({ app }) => {
  const PASSWORD = 'тестовый пароль 2027';
  const vault = app.locator('section[aria-labelledby="vault-title"]');
  const mood = app.locator('.tile', { has: app.getByRole('heading', { name: 'Настроение и силы' }) });
  const hint = app.getByRole('region', { name: 'Восстановление' });
  const journalOf = async () => (JSON.parse(await stored(app)) as { life: { journal: Record<string, unknown>[] } }).life.journal;
  await skip(app);
  await mood.getByRole('button', { name: 'Записать' }).click();
  await app.getByLabel('Настроение', { exact: true }).selectOption('4');
  await app.getByLabel('Силы', { exact: true }).selectOption('2');
  await app.getByRole('button', { name: 'Сохранить запись' }).click();
  await saved(app);
  expect((await journalOf())[0]).toMatchObject({ mood: 4, energy: 2 });

  await openView(app, 'Настройки');
  await vault.getByLabel('Новый пароль').fill(PASSWORD);
  await vault.getByLabel('Пароль ещё раз').fill(PASSWORD);
  await vault.getByRole('checkbox', { name: /забытый пароль восстановить нельзя/ }).check();
  await vault.getByRole('button', { name: 'Включить защиту' }).click();
  await expect(vault.getByRole('status').filter({ hasText: 'Защита включена' })).toBeVisible();
  await saved(app);
  // On the device the marks are one encrypted text; the numbers are gone from the stored data.
  const sealed = (await journalOf())[0]!;
  expect(sealed).toMatchObject({ mood: null, energy: null });
  expect(String(sealed.marks)).toMatch(/^enc1:/);
  expect(await stored(app)).not.toMatch(/"mood":4|"energy":2/);
  await expect(vault).toContainText('отметки настроения и сил');

  // Unlocked on this device: the widget and the tiredness hint still work.
  await openView(app, 'Главная');
  await expect(mood.locator('li[aria-label*="настроение 4 из 5, силы 2 из 5"]')).toHaveCount(1);
  await expect(hint).toBeVisible();
  // Locked: the widget says the marks are encrypted, and nothing is read from them.
  await openView(app, 'Настройки');
  await vault.getByRole('button', { name: 'Закрыть записи сейчас' }).click();
  await openView(app, 'Главная');
  await expect(mood).toContainText('Отметки зашифрованы паролем защиты');
  await expect(mood.locator('li')).toHaveCount(0);
  await expect(hint).toHaveCount(0);
  // After a reload the key is gone as well.
  await app.reload();
  await expect(mood).toContainText('Отметки зашифрованы паролем защиты');

  // The password opens them; a changed mark is saved encrypted again.
  await mood.getByRole('button', { name: 'Записать' }).click();
  const main = app.locator('main');
  await main.getByLabel('Пароль защиты').fill(PASSWORD);
  await main.getByRole('button', { name: 'Открыть' }).click();
  await expect(app.getByLabel('Настроение', { exact: true })).toHaveValue('4');
  await expect(app.getByLabel('Силы', { exact: true })).toHaveValue('2');
  await app.getByLabel('Настроение', { exact: true }).selectOption('5');
  await app.getByRole('button', { name: 'Сохранить запись' }).click();
  await saved(app);
  const resealed = (await journalOf())[0]!;
  expect(resealed).toMatchObject({ mood: null, energy: null });
  expect(resealed.marks).not.toBe(sealed.marks);
  expect(await stored(app)).not.toMatch(/"mood":5/);
  await openView(app, 'Главная');
  await expect(mood.locator('li[aria-label*="настроение 5 из 5, силы 2 из 5"]')).toHaveCount(1);

  // Removing the protection gives the numbers back.
  await openView(app, 'Настройки');
  await vault.getByRole('button', { name: 'Снять защиту' }).click();
  await vault.getByRole('button', { name: 'Расшифровать и снять защиту' }).click();
  await expect(vault.getByRole('status').filter({ hasText: 'Защита снята' })).toBeVisible();
  await saved(app);
  const open = (await journalOf())[0]!;
  expect(open).toMatchObject({ mood: 5, energy: 2 });
  expect(open.marks).toBeUndefined();
});

test('an exam date shows in the study centre, on its day, as a dot in the month and year, in the agenda and the deadlines', async ({ app }) => {
  await skip(app);
  await addExam(app, 'SAT весенний', '2027-01-20', '08:00');
  await expect(app.locator('main')).toContainText('дата предварительная');
  await openCalendar(app, 'Месяц');
  await expect(app.locator('.month-grid.large .cell.exam')).toHaveCount(1);
  await expect(app.locator('.month-grid.large .cell.exam')).toHaveAttribute('aria-label', /Экзамен: SAT весенний/);
  await expect(app.locator('.exam-list')).toContainText('SAT весенний');
  await app.locator('.month-grid.large .cell.exam').click();
  await expect(app).toHaveURL(/2027-01-20\/day/);
  await expect(app.locator('.exam-list')).toContainText('08:00');
  await expect(app.locator('.exam-list')).toContainText('Тестовый центр');
  await openCalendar(app, 'Год');
  await expect(app.locator('.cell.exam')).toHaveCount(1);
  await openView(app, 'Главная');
  await expect(app.locator('.tile', { has: app.getByRole('heading', { name: 'Ближайшие дедлайны' }) })).toContainText('SAT весенний');
  // Confirmed: the mark changes.
  await openView(app, 'Учёба');
  await app.getByRole('button', { name: 'Изменить: SAT весенний' }).click();
  const block = app.locator('.study-block', { has: app.getByRole('heading', { name: 'Даты экзаменов' }) });
  await block.getByRole('checkbox', { name: /Дата подтверждена/ }).check();
  await block.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.locator('main')).toContainText('дата подтверждена');
});

test('after a reinstall everything comes back from a protected full copy: records, exams, layout, and private entries with their password', async ({ app, browser }, info) => {
  test.setTimeout(120_000);
  await skip(app);
  await app.getByPlaceholder('Что нужно сделать').fill('Задача до переустановки');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  await addExam(app, 'IELTS', '2027-02-06', '09:00');
  await openView(app, 'Инструменты');
  await app.locator('.segmented label').filter({ hasText: /^Дневник$/ }).click();
  const entry = app.locator('.study-block', { has: app.getByRole('heading', { name: 'Новая запись', exact: true }) });
  await entry.getByLabel('Текст').fill('Личная запись до переустановки');
  await entry.getByRole('button', { name: 'Сохранить' }).click();
  await openView(app, 'Настройки');
  const vault = app.locator('section[aria-labelledby="vault-title"]');
  await vault.getByLabel('Новый пароль').fill('пароль записей 2027');
  await vault.getByLabel('Пароль ещё раз').fill('пароль записей 2027');
  await vault.getByRole('checkbox', { name: /забытый пароль восстановить нельзя/ }).check();
  await vault.getByRole('button', { name: 'Включить защиту' }).click();
  await expect(vault.getByRole('status').filter({ hasText: 'Защита включена' })).toBeVisible();
  await saved(app);
  const before = JSON.parse(await stored(app)) as Record<string, unknown>;
  const data = panel(app, 'Данные и приватность');
  await data.getByRole('checkbox', { name: 'Защитить копию паролем' }).check();
  await data.getByLabel('Пароль копии').fill('пароль копии 2027');
  await data.getByLabel('Пароль ещё раз').fill('пароль копии 2027');
  const download = app.waitForEvent('download');
  await data.getByRole('button', { name: 'Полная копия с файлами' }).click();
  const file = await download;
  const bytes = readFileSync((await file.path())!);
  expect(bytes.includes(Buffer.from('Личная запись'))).toBe(false);

  // A new install: a fresh browser profile, nothing stored.
  const viewport = info.project.name === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, locale: 'ru-RU', timezoneId: 'Asia/Tashkent', serviceWorkers: 'block' });
  const fresh = await context.newPage();
  await fresh.clock.install({ time: NOW });
  await fresh.goto(app.url().split('#')[0]!);
  await skip(fresh);
  await openView(fresh, 'Настройки');
  const restore = panel(fresh, 'Данные и приватность');
  await restore.locator('input[type=file][accept*="2027go"]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes });
  await restore.getByLabel('Пароль этой копии').fill('пароль копии 2027');
  await restore.getByRole('button', { name: 'Открыть копию' }).click();
  await restore.getByRole('button', { name: 'Заменить текущие данные' }).click();
  await expect(restore.getByRole('status')).toHaveText('Данные восстановлены из файла.');
  await saved(fresh);
  const after = JSON.parse(await stored(fresh)) as Record<string, unknown>;
  for (const key of ['tasks', 'study', 'tools', 'vault', 'goals', 'events', 'life']) expect(after[key], key).toEqual(before[key]);
  await openView(fresh, 'Инструменты');
  await fresh.locator('.segmented label').filter({ hasText: /^Дневник$/ }).click();
  await fresh.locator('main').getByLabel('Пароль защиты').fill('пароль записей 2027');
  await fresh.locator('main').getByRole('button', { name: 'Открыть' }).click();
  await expect(fresh.locator('main')).toContainText('Личная запись до переустановки');
  await openCalendar(fresh, 'День');
  await context.close();
});
