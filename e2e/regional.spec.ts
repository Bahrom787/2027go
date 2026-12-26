import type { Page } from '@playwright/test';
import { expect, openCalendar, openView, saved, test } from './support';

async function skip(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
}

test('Monday and 24 hours by default; Sunday and 12 hours when chosen, and the choice survives a reload', async ({ app }) => {
  await skip(app);
  await openCalendar(app, 'Месяц');
  await expect(app.locator('.month-grid.large .month-wd').first()).toHaveText('Пн');
  await openCalendar(app, 'День');
  await expect(app.locator('.week .week-name').first()).toHaveText('Пн');
  await openView(app, 'Главная');
  await expect(app.locator('.home-view')).toContainText('10:00');

  await openView(app, 'Настройки');
  await app.getByLabel('Начало недели').selectOption('sunday');
  await app.getByLabel('Формат времени').selectOption('12');
  await saved(app);
  await app.reload();
  await openCalendar(app, 'Месяц');
  await expect(app.locator('.month-grid.large .month-wd').first()).toHaveText('Вс');
  // January 2027 starts on a Friday: five empty cells from Sunday.
  await expect(app.locator('.month-grid.large > span:not(.month-wd):not([class])')).toHaveCount(5);
  await openCalendar(app, 'День');
  await expect(app.locator('.week .week-name').first()).toHaveText('Вс');
  await openView(app, 'Главная');
  await expect(app.locator('.home-view')).toContainText(/10:00\s?AM/);
  // The weekly limit still counts Monday weeks; the settings say so.
  await openView(app, 'Настройки');
  await expect(app.locator('main')).toContainText('Недельный лимит нагрузки и обзор недели считаются с понедельника');
});

test('a reminder becomes a silent system notification when allowed, and the calendar file carries it as an alarm', async ({ app, context }, info) => {
  test.skip(info.project.name === 'phone', 'one browser is enough for the notification check');
  await context.grantPermissions(['notifications']);
  await app.evaluate(() => {
    const shown: { title: string; body: string; silent: boolean }[] = [];
    (window as unknown as { shown: typeof shown }).shown = shown;
    class Fake {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title: string, options: { body: string; silent: boolean }) {
        shown.push({ title, body: options.body, silent: options.silent });
      }
    }
    (window as unknown as { Notification: unknown }).Notification = Fake;
  });
  await skip(app);
  await openView(app, 'Настройки');
  await app.getByRole('checkbox', { name: 'Показывать и системным уведомлением, без звука' }).check();
  await openCalendar(app, 'День');
  await app.getByRole('button', { name: 'Событие', exact: true }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Созвон');
  await dialog.getByLabel('Начало').fill('10:05');
  await dialog.getByLabel('Конец').fill('11:00');
  await dialog.getByLabel('Напоминание').selectOption({ label: 'За 5 мин' });
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.locator('.toast')).toContainText('Через 5 мин: Созвон');
  await expect.poll(() => app.evaluate(() => (window as unknown as { shown: unknown[] }).shown)).toEqual([{ title: '2027', body: 'Через 5 мин: Созвон', silent: true }]);
  await openView(app, 'Настройки');
  const [download] = await Promise.all([app.waitForEvent('download'), app.getByRole('button', { name: 'Экспорт событий в ICS' }).click()]);
  const { readFile } = await import('node:fs/promises');
  const text = await readFile((await download.path())!, 'utf8');
  expect(text).toContain('SUMMARY:Созвон');
  expect(text).toContain('TRIGGER:-PT5M');
});
