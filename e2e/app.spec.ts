import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, expectNoSidewaysScroll, openCalendar, sampleConfig, saved, test } from './support';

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

  await app.getByRole('button', { name: 'Цели' }).click();
  await expect(app.getByRole('heading', { name: 'Математика' })).toBeVisible();
  await saved(app);
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Математика' })).toBeVisible();
  await expectNoSidewaysScroll(app);
});

test('a goal fills the year, done sessions drive the progress, data survives a restart', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await app.getByRole('button', { name: 'Цели' }).click();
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
  await app.getByRole('button', { name: 'Цели' }).click();
  await expect(app.getByText('1 из 156 занятий')).toBeVisible();
});

test('a backup can be saved, everything erased, and the backup restored', async ({ app }, testInfo) => {
  await app.getByRole('checkbox', { name: /Чтение книг/ }).check();
  await app.getByRole('button', { name: 'Готово, составить план' }).click();
  await app.getByRole('button', { name: 'Настройки' }).click();
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  const file = testInfo.outputPath('backup.json');
  await (await download).saveAs(file);
  expect(JSON.parse(readFileSync(file, 'utf8')).data.goals).toHaveLength(1);

  await app.getByRole('button', { name: 'Стереть все данные' }).click();
  await app.getByRole('button', { name: 'Да, стереть всё' }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeVisible();

  await app.locator('input[type=file]').setInputFiles(file);
  await app.getByRole('button', { name: 'Цели' }).click();
  await expect(app.getByRole('heading', { name: 'Чтение книг' })).toBeVisible();
});

for (const version of [1, 2] as const) {
  test(`a configuration file in format ${version} loads during setup`, async ({ app }, testInfo) => {
    const file = testInfo.outputPath(`config-v${version}.json`);
    writeFileSync(file, JSON.stringify(sampleConfig(version)));
    await app.locator('input[type=file]').setInputFiles(file);
    await app.getByRole('button', { name: 'Цели' }).click();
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
  await app.getByRole('button', { name: 'Настройки' }).click();
  await app.getByRole('radio', { name: 'Тёмная' }).check({ force: true });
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
  await app.getByRole('button', { name: 'Цели' }).click();
  await expect(app.locator('.goal')).toHaveCount(expected.goals.length);
  await app.getByRole('button', { name: 'Настройки' }).click();
  await expect(app.locator('.profile-summary')).toBeVisible();
});
