import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { startLocalServer } from '../server/local';
import { NOW } from './support';

/**
 * The home server as the owner runs it: the app and the synchronisation server on 127.0.0.1, the data folder on
 * the disk. These scenarios start and stop the server themselves.
 */

const PASS = 'четыре слова для теста';
const panel = (page: Page, title: string) => page.locator('section.panel', { has: page.getByRole('heading', { name: title, exact: true }) });

async function device(browser: Browser, url: string, worker: 'allow' | 'block' = 'block') {
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'ru-RU', timezoneId: 'Asia/Tashkent', serviceWorkers: worker });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.clock.install({ time: NOW });
  await page.goto(url);
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  return { context, page, errors };
}
async function go(page: Page, name: string) {
  const nav = page.locator('.nav');
  await nav.getByRole('button', { name: 'Главная', exact: true }).waitFor();
  const button = nav.getByRole('button', { name, exact: true });
  if (!(await button.isVisible())) await nav.getByRole('button', { name: 'Ещё', exact: true }).click();
  const view = await button.getAttribute('data-view');
  await button.click();
  await page.locator(`main[data-screen="${view}"]`).waitFor();
}
async function addTask(page: Page, title: string) {
  await go(page, 'Задачи');
  await page.getByRole('textbox', { name: 'Быстрая задача' }).fill(title);
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(page.locator('.task-card', { hasText: title })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-saved', 'true');
}
const sync = (page: Page) => panel(page, 'Синхронизация между устройствами');

test.describe('home server', () => {

  test('the installed app opens and keeps its records while the home server is switched off', async ({ browser }, info) => {
    test.skip(info.project.name === 'phone', 'the server is the same for every screen');
    const dir = mkdtempSync(join(tmpdir(), '2027go-home-'));
    let server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port: 0 });
    const port = server.port;
    const pc = await device(browser, server.url, 'allow');
    try {
      await go(pc.page, 'Настройки');
      await expect(panel(pc.page, 'Приложение')).toContainText('готово: приложение открывается без сети', { timeout: 30_000 });
      await addTask(pc.page, 'Записано при включённом сервере');
      await server.close();
      // The server is off: the page comes from the copy the browser keeps, the records from the browser's own storage.
      await pc.page.reload();
      await go(pc.page, 'Задачи');
      await expect(pc.page.locator('.task-card', { hasText: 'Записано при включённом сервере' })).toBeVisible();
      await addTask(pc.page, 'Записано без сервера');
      // Back on, at the same address: nothing is lost.
      server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port });
      await pc.page.reload();
      await go(pc.page, 'Задачи');
      for (const title of ['Записано при включённом сервере', 'Записано без сервера']) await expect(pc.page.locator('.task-card', { hasText: title })).toBeVisible();
      expect(pc.errors).toEqual([]);
    } finally {
      await pc.context.close();
      await server.close();
    }
  });

  test('synchronisation through the home server: the setup code from its data folder, records survive a restart of the server, the database holds ciphertext only', async ({ browser }, info) => {
    test.skip(info.project.name === 'phone', 'the server is the same for every screen');
    test.setTimeout(180_000);
    const dir = mkdtempSync(join(tmpdir(), '2027go-home-'));
    let server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port: 0 });
    const port = server.port;
    const setupCode = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).setupCode as string;
    const pc = await device(browser, server.url);
    const laptop = await device(browser, server.url);
    try {
      await addTask(pc.page, 'Тайная задача с ПК');
      await go(pc.page, 'Настройки');
      await sync(pc.page).getByRole('button', { name: 'Создать хранилище' }).click();
      await sync(pc.page).getByLabel('Название устройства').fill('ПК');
      await sync(pc.page).getByLabel('Парольная фраза', { exact: true }).fill(PASS);
      await sync(pc.page).getByLabel('Парольная фраза ещё раз').fill(PASS);
      await sync(pc.page).getByLabel('Код установки').fill(setupCode);
      await sync(pc.page).getByRole('button', { name: 'Создать и включить синхронизацию' }).click();
      await expect(sync(pc.page).getByRole('status').last()).toHaveText('Синхронизация включена.');
      await sync(pc.page).getByRole('button', { name: 'Показать код синхронизации' }).click();
      const code = (await sync(pc.page).locator('.sync-code').textContent())!;

      // The computer restarts: the server comes back with the same database.
      await server.close();
      server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port });

      await go(laptop.page, 'Настройки');
      await sync(laptop.page).getByRole('button', { name: 'Подключить это устройство' }).click();
      await sync(laptop.page).getByLabel('Название устройства').fill('Ноутбук');
      await sync(laptop.page).getByLabel('Код синхронизации').fill(code);
      await sync(laptop.page).getByLabel('Парольная фраза').fill(PASS);
      await sync(laptop.page).getByRole('button', { name: 'Подключить и синхронизировать' }).click();
      await expect(sync(laptop.page).getByRole('status').last()).toHaveText('Синхронизация включена.');
      await go(laptop.page, 'Задачи');
      await expect(laptop.page.locator('.task-card', { hasText: 'Тайная задача с ПК' })).toBeVisible();

      // What the server keeps on the disk, and its daily copy: no text of the records, no passphrase.
      await server.close();
      const files = [join(dir, 'sync.sqlite'), ...readdirSync(join(dir, 'backups')).map((name) => join(dir, 'backups', name))];
      for (const file of files) {
        const raw = readFileSync(file);
        for (const secret of ['Тайная задача', PASS]) expect(raw.includes(Buffer.from(secret))).toBe(false);
      }
      server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port });
      expect([...pc.errors, ...laptop.errors]).toEqual([]);
    } finally {
      await pc.context.close();
      await laptop.context.close();
      await server.close();
    }
  });
});
