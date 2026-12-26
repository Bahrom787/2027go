import type { Page } from '@playwright/test';
import { makeTestData } from '../src/domain/testdata';
import { exportData } from '../src/storage/storage';
import { expect, openView, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();

/** Puts a large invented data set into IndexedDB and opens the app on it. */
async function loadLarge(page: Page, scale: number) {
  const text = JSON.stringify(JSON.parse(exportData(makeTestData(scale))).data);
  await page.getByRole('button', { name: 'Пропустить настройку' }).waitFor();
  await page.evaluate((value) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, 'data');
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), text);
  await page.reload();
}

async function timed(act: () => Promise<void>, ready: () => Promise<void>): Promise<number> {
  const start = Date.now();
  await act();
  await ready();
  return Date.now() - start;
}

test('large volumes: 4800 tasks, 1200 diary entries and 1000 library materials stay quick to open', async ({ app }, info) => {
  test.setTimeout(180_000);
  await loadLarge(app, 40);
  await expect(app.locator('main[data-screen="home"]')).toBeVisible({ timeout: 30_000 });
  const times: Record<string, number> = {};
  times.tasks = await timed(() => openView(app, 'Задачи'), async () => { await pick(app, /^Список$/); await expect(app.locator('.task-list > li')).toHaveCount(80); });
  await expect(app.getByRole('button', { name: /Показать ещё 80/ })).toBeVisible();
  times.more = await timed(() => app.getByRole('button', { name: /Показать ещё 80/ }).click(), () => expect(app.locator('.task-list > li')).toHaveCount(160));
  times.library = await timed(() => openView(app, 'Знания'), () => expect(app.locator('main .goals > li')).toHaveCount(60));
  times.diary = await timed(async () => { await openView(app, 'Инструменты'); await pick(app, /^Дневник$/); }, () => expect(app.locator('main .rows > li.tool-row')).toHaveCount(40));
  times.search = await timed(async () => { await app.keyboard.press('Control+k'); await app.getByRole('combobox').fill('Решить 20 задач 7'); }, () => expect(app.getByRole('option').first()).toBeVisible());
  await app.keyboard.press('Escape');
  times.calendarWeek = await timed(async () => { await openView(app, 'Календарь'); await app.locator('.cal-bar').first().getByRole('radio', { name: 'Неделя', exact: true }).check({ force: true }); }, () => expect(app.locator('.week-grid > .week-col')).toHaveCount(7));
  info.annotations.push({ type: 'timings-ms', description: JSON.stringify(times) });
  console.log(`LARGE ${info.project.name} ${JSON.stringify(times)}`);
  for (const [name, ms] of Object.entries(times)) expect(ms, name).toBeLessThan(5000);
});
