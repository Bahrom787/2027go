import { addGoal, expect, openCalendar, openView, saved, test } from './support';

test('before the year starts the plan can be prepared; at midnight of 1 January the app moves to the first day without a reload', async ({ app }) => {
  await app.clock.setSystemTime(new Date('2026-12-31T23:57:00+05:00'));
  // Let the first load finish, so the reload does not cut its font requests short.
  await app.getByRole('button', { name: 'Пропустить настройку' }).waitFor();
  await app.waitForLoadState('networkidle');
  await app.reload();
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await expect(app.locator('.home-view')).toContainText('До 1 января 2027 остался 1 день');
  await addGoal(app, 'Английский');
  // The plan starts on the first day of the year, not earlier.
  await app.goto('/#/calendar/2027-01-01/day');
  await expect(app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first()).toBeVisible();
  await saved(app);

  await app.clock.fastForward('00:05:00');
  await openView(app, 'Главная');
  await expect(app.locator('.home-view')).not.toContainText('До 1 января 2027');
  await expect(app.locator('.home-view')).toContainText(/пятница, 1 января/i);
  const today = app.locator('.tile', { has: app.getByRole('heading', { name: 'Сегодня', exact: true }) });
  await expect(today).toContainText('Английский');
  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await saved(app);

  // Everything is still there after the app is closed and opened again.
  await app.reload();
  await openView(app, 'Цели');
  await expect(app.locator('.goal')).toContainText('1 из 157 занятий');
});

test('the last day of the year works like any other and the year does not run past its end', async ({ app }) => {
  await app.clock.setSystemTime(new Date('2027-12-31T22:00:00+05:00'));
  // Let the first load finish, so the reload does not cut its font requests short.
  await app.getByRole('button', { name: 'Пропустить настройку' }).waitFor();
  await app.waitForLoadState('networkidle');
  await app.reload();
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await expect(app.locator('.home-view')).toContainText(/пятница, 31 декабря/i);
  await openView(app, 'Цели');
  await app.locator('.segmented label').filter({ hasText: /^Обзоры$/ }).click();
  await expect(app.locator('.review-title')).toHaveText('27 декабря — 2 января');
  await expect(app.getByRole('button', { name: 'Следующий период' })).toBeDisabled();
  await app.clock.fastForward('03:00:00');
  await openView(app, 'Главная');
  // After the year is over the app stays on its last day instead of showing a broken date.
  await expect(app.locator('.home-view')).toContainText('31 декабря');
});

test('two open tabs never overwrite each other: the tab left behind stops saving and asks to be reloaded', async ({ app, context }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await saved(app);

  // A second tab opens with the same data; opening it alone does not disturb the first.
  const second = await context.newPage();
  await second.clock.install({ time: new Date('2027-01-04T10:00:00+05:00') });
  await second.goto('/');
  await openView(second, 'Цели');
  await expect(second.locator('.goal')).toContainText('Английский');
  await expect(app.locator('.storage-notice')).toHaveCount(0);

  // A change in the second tab is announced to the first, which stops saving.
  await addGoal(second, 'Математика');
  await saved(second);
  await expect(app.locator('.storage-notice')).toContainText('Данные изменены в другой вкладке');
  await expect(second.locator('.storage-notice')).toHaveCount(0);
  await addGoal(app, 'Не сохранится');

  // After a reload the first tab shows what the second saved, and its own late change did not undo it.
  await app.locator('.storage-notice').getByRole('button', { name: 'Обновить страницу' }).click();
  await openView(app, 'Цели');
  await expect(app.locator('.goal')).toHaveCount(2);
  await expect(app.locator('.goals')).toContainText('Математика');
  await expect(app.locator('.goals')).not.toContainText('Не сохранится');
  await expect(app.locator('.storage-notice')).toHaveCount(0);
  await second.close();
});
