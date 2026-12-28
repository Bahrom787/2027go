import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, posix } from 'node:path';
import type { Page } from '@playwright/test';
import { decryptFile, isEncrypted } from '../src/storage/crypto';
import { entryText, readZip } from '../src/storage/zip';
import { makePdf, TEXT_BOOK } from './files';
import { addGoal, expect, NOW, openView, sampleConfig, saved, test } from './support';

const skip = (page: Page) => page.getByRole('button', { name: 'Пропустить настройку' }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
const panel = (page: Page, title: string) => page.locator('section.panel', { has: page.getByRole('heading', { name: title, exact: true }) });
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('2027go');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction('kv').objectStore('kv').get('data');
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result as string);
          };
        };
      }),
  );
/** Replaces the stored record with the given text, the way an older or a newer version of the app would have left it. */
const store = (page: Page, text: string) =>
  page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('2027go');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(value, 'data');
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    text,
  );

test.describe('work without a network', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the whole app is kept on the device: it opens and every section works with no connection', async ({ app }) => {
    await skip(app);
    await openView(app, 'Настройки');
    const info = panel(app, 'Приложение');
    await expect(info).toContainText('готово: приложение открывается без сети', { timeout: 30_000 });
    await addGoal(app, 'Английский');
    await openView(app, 'Знания');
    await app.getByLabel('Файл PDF, EPUB, TXT или сохранённая страница').setInputFiles({ name: 'Physics.pdf', mimeType: 'application/pdf', buffer: makePdf(['Energy is conserved']) });
    await block(app, 'Новый материал').getByRole('button', { name: 'Добавить в библиотеку' }).click();
    // The file is written to the device first and the record after it; the record is what `saved` waits for.
    await expect(app.getByRole('button', { name: 'Читать: Physics' })).toBeVisible();
    await saved(app);

    // From here on there is no network at all. A file that was not kept on the device would fail to load and fail this test.
    await app.context().setOffline(true);
    await app.reload();
    await openView(app, 'Главная');
    await expect(app.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible();
    expect(await app.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    for (const section of ['Календарь', 'Задачи', 'Цели', 'Учёба', 'Личное', 'Проекты', 'Знания', 'Настройки']) await openView(app, section);
    await openView(app, 'Цели');
    await expect(app.locator('.goal')).toContainText('Английский');
    // The PDF reader and its worker are kept too.
    await openView(app, 'Знания');
    await app.getByRole('button', { name: 'Читать: Physics' }).click();
    await expect(app.getByRole('img', { name: 'Страница 1: Physics' })).toBeVisible();
    await app.locator('.segmented label').filter({ hasText: /^Текст$/ }).click();
    await expect(app.locator('.reader-text')).toHaveText('Energy is conserved');
    // Karate articles and the list of surahs are separate files; they open as well.
    await openView(app, 'Личное');
    await app.locator('.segmented label').filter({ hasText: /^Каратэ$/ }).click();
    await expect(app.locator('.life-view, .study-view').first()).toBeVisible();
    // A change made without a network is saved like any other.
    await addGoal(app, 'Математика');
    await saved(app);
    await app.reload();
    await openView(app, 'Цели');
    await expect(app.locator('.goal')).toHaveCount(2);
    await app.context().setOffline(false);

    // Only the files of the app are kept in the cache: the person's records are not there.
    const cached = await app.evaluate(async () => {
      const keys = await caches.keys();
      const urls: string[] = [];
      for (const key of keys) for (const request of await (await caches.open(key)).keys()) urls.push(new URL(request.url).pathname);
      return { keys, urls };
    });
    expect(cached.keys).toHaveLength(1);
    expect(cached.keys[0]).toMatch(/^2027go-\d+\.\d+\.\d+(-[0-9a-z.]+)?-[0-9a-f]{12}$/);
    expect(cached.urls).toContain('/index.html');
    expect(cached.urls.every((url) => url === '/' || /^\/(assets|icons)\/|^\/(index\.html|favicon\.svg|manifest\.webmanifest)$/.test(url))).toBe(true);
  });

  test('the app can be installed: the manifest, icons and page describe an app with its own window', async ({ app, request }) => {
    const manifest = (await (await request.get('/manifest.webmanifest')).json()) as { name: string; display: string; start_url: string; scope: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(manifest).toMatchObject({ short_name: '2027', display: 'standalone', start_url: './', scope: './', lang: 'ru' });
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of [...manifest.icons.map((i) => i.src.replace('./', '/')), '/icons/apple-touch-icon.png']) {
      const answer = await request.get(icon);
      expect(answer.status()).toBe(200);
      expect(answer.headers()['content-type']).toBe('image/png');
    }
    await expect(app.locator('link[rel="manifest"]')).toHaveAttribute('href', './manifest.webmanifest');
    await expect(app.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', './icons/apple-touch-icon.png');
    await expect(app.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    // The policy of the page: no outside address but GitHub, no media, workers only from the app itself.
    const policy = (await app.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')) ?? '';
    expect(policy).toContain("connect-src 'self' https://api.github.com");
    expect(policy).toContain("media-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("worker-src 'self'");
    expect(policy).not.toContain('unsafe-eval');
    // The host sends the headers of the build's _headers file (the home server reads it as Cloudflare does) and does not serve the file itself.
    const page = await request.get('/');
    expect(page.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(page.headers()['x-content-type-options']).toBe('nosniff');
    expect(page.headers()['x-frame-options']).toBe('DENY');
    expect((await request.get('/_headers')).status()).toBe(404);
    // The worker itself asks only for files of the app and takes no other script in.
    const worker = await (await request.get('/sw.js')).text();
    expect(worker).not.toMatch(/importScripts|indexedDB|https?:\/\//);
    expect(worker).toContain('self.location.origin');

    await skip(app);
    await openView(app, 'Настройки');
    const info = panel(app, 'Приложение');
    await expect(info).toContainText('открыто во вкладке браузера');
    await expect(info).toContainText('Установка не переносит записи');
    await expect(info.getByRole('heading', { name: 'Установить как приложение' })).toBeVisible();
  });
});

/** A plain file server over the built app whose service worker can be swapped for a "next version" while the test runs. */
function serveBuild(options: { likeCloudflarePages?: boolean } = {}): Promise<{ server: Server; url: string; release: (version: string) => void }> {
  const root = join(process.cwd(), 'dist');
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
  let worker = readFileSync(join(root, 'sw.js'), 'utf8');
  const server = createServer((request, response) => {
    // Addresses use forward slashes on every system; `normalize` of Windows would turn them round.
    const path = posix.normalize(decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/')).replace(/^(\.\.[/\\])+/, '');
    const file = path === '/' ? '/index.html' : path;
    // Cloudflare Pages does not serve /index.html itself: it sends the browser to the folder's address.
    if (options.likeCloudflarePages && path === '/index.html') {
      response.writeHead(308, { location: '/' }).end();
      return;
    }
    try {
      const body = file === '/sw.js' ? Buffer.from(worker) : readFileSync(join(root, file));
      response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, url: `http://localhost:${port}/`, release: (version) => { worker = worker.replace(/const VERSION = "[^"]+";/, `const VERSION = "${version}";`); } });
    });
  });
}

test.describe('an update of the app', () => {
  test.use({ serviceWorkers: 'allow' });

  test('a new version waits for the person, and switching to it keeps every record', async ({ page }) => {
    const { server, url, release } = await serveBuild();
    try {
      await page.clock.install({ time: NOW });
      await page.goto(url);
      await skip(page);
      await addGoal(page, 'Английский');
      await openView(page, 'Настройки');
      const info = panel(page, 'Приложение');
      await expect(info).toContainText('готово: приложение открывается без сети', { timeout: 30_000 });
      await info.getByRole('button', { name: 'Проверить обновление' }).click();
      await expect(info.getByRole('status')).toHaveText('Новой версии нет.');
      await saved(page);
      const before = await stored(page);

      // A new version appears on the server. Nothing happens until the person looks for it or opens the app again.
      release('9.9.9-aaaaaaaaaaaa');
      await page.evaluate(() => ((window as unknown as { mark: number }).mark = 1));
      await info.getByRole('button', { name: 'Проверить обновление' }).click();
      const notice = page.locator('.storage-notice').filter({ hasText: 'Скачана новая версия приложения' });
      await expect(notice).toBeVisible({ timeout: 30_000 });
      await expect(info).toContainText('готово; скачана новая версия');
      // The page was not reloaded behind the person's back and still runs the old version.
      expect(await page.evaluate(() => (window as unknown as { mark?: number }).mark)).toBe(1);
      expect(await page.evaluate(async () => (await caches.keys()).length)).toBe(2);
      await openView(page, 'Цели');
      await expect(page.locator('.goal')).toContainText('Английский');

      // A goal added right before switching: the switch waits until it is written, so the reload cannot lose it.
      await addGoal(page, 'Сразу перед обновлением');
      // The person agrees: the page reloads on the new version, the old files are removed, the records are untouched.
      await notice.getByRole('button', { name: 'Обновить' }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { mark?: number }).mark ?? null).catch(() => 1)).toBeNull();
      await expect(page.locator('.nav')).toBeVisible();
      await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['2027go-9.9.9-aaaaaaaaaaaa']);
      // The record holds exactly the same data as before the update, plus the goal added last (field order is not compared).
      const after = JSON.parse(await stored(page)) as Record<string, unknown> & { goals: { title: string }[] };
      expect(after.goals.map((g) => g.title)).toEqual(['Английский', 'Сразу перед обновлением']);
      const rest = (data: Record<string, unknown>) => ({ ...data, goals: [], tasks: [], unplaced: [] });
      expect(rest(after)).toEqual(rest(JSON.parse(before)));
      await openView(page, 'Цели');
      await expect(page.locator('.goal').first()).toContainText('Английский');
      await expect(page.locator('.goal').nth(1)).toContainText('Сразу перед обновлением');
      await expect(page.locator('.storage-notice')).toHaveCount(0);
    } finally {
      server.close();
    }
  });
});

test.describe('a host that redirects /index.html, as Cloudflare Pages does', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the app is kept on the device and opens without a network from its address and from /index.html', async ({ page }) => {
    const { server, url } = await serveBuild({ likeCloudflarePages: true });
    try {
      await page.clock.install({ time: NOW });
      await page.goto(url);
      await skip(page);
      await addGoal(page, 'Английский');
      await openView(page, 'Настройки');
      await expect(panel(page, 'Приложение')).toContainText('готово: приложение открывается без сети', { timeout: 30_000 });
      await saved(page);
      await page.context().setOffline(true);
      for (const address of [url, `${url}index.html`, `${url}?source=pwa`]) {
        await page.goto(address);
        await openView(page, 'Цели');
        await expect(page.locator('.goal')).toContainText('Английский');
      }
    } finally {
      server.close();
    }
  });
});

test('data of an earlier version is upgraded in place, and its previous form is kept and can be restored', async ({ app }) => {
  await skip(app);
  await saved(app);
  // The record is put back the way version 2 of the app would have left it.
  const old = JSON.stringify(sampleConfig(2).data);
  await store(app, old);
  await app.reload();
  await openView(app, 'Цели');
  await expect(app.locator('.goal')).toContainText('Испанский');
  await saved(app);
  expect(JSON.parse(await stored(app))).toMatchObject({ version: 19, goals: [{ title: 'Испанский' }] });

  await openView(app, 'Настройки');
  const data = panel(app, 'Данные и приватность');
  await expect(data).toContainText('Их прежний вид (версия 2) сохранён на устройстве 4 января 2027');
  const download = app.waitForEvent('download');
  await data.getByRole('button', { name: 'Сохранить прежние данные в файл' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('2027-before-update-v2.json');
  const kept = readFileSync(await file.path(), 'utf8');
  expect(JSON.parse(kept)).toMatchObject({ app: '2027go', formatVersion: 2, data: JSON.parse(old) });

  // The kept copy restores like any backup: after erasing everything the goal comes back from it.
  await data.getByRole('button', { name: 'Стереть все данные' }).click();
  await data.getByRole('button', { name: 'Да, стереть всё' }).click();
  // Erasing leads to the first-run screen, which takes a backup file as well.
  await expect(app.getByRole('heading', { name: 'Настроим 2027 под вас' })).toBeVisible();
  await app.locator('input[type=file]').setInputFiles({ name: 'before.json', mimeType: 'application/json', buffer: Buffer.from(kept) });
  await openView(app, 'Цели');
  await expect(app.locator('.goal')).toContainText('Испанский');
});

test('data written by a newer version of the app is neither opened nor overwritten', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Английский');
  await saved(app);
  const future = JSON.stringify({ ...JSON.parse(await stored(app)), version: 99, somethingNew: { kept: true } });
  await store(app, future);
  await app.reload();
  const notice = app.getByRole('alert');
  await expect(notice).toContainText('сохранены более новой версией приложения');
  await expect(notice).toContainText('Update the app');
  await expect(app.locator('.nav')).toHaveCount(0);
  // Nothing was written over the record, now or a moment later.
  await app.waitForTimeout(1500);
  expect(await stored(app)).toBe(future);
});

test('a full backup carries the files; it restores them on an emptied device, with or without a password', async ({ app }) => {
  await skip(app);
  await openView(app, 'Задачи');
  await app.getByRole('textbox', { name: 'Быстрая задача' }).fill('Реферат');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  const task = app.locator('.task-card', { hasText: 'Реферат' });
  await task.locator('.task-card-main').click();
  const dialog = app.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('Введение, главы, вывод') });
  await expect(dialog.getByRole('button', { name: 'plan.txt', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await openView(app, 'Знания');
  await app.getByLabel('Файл PDF, EPUB, TXT или сохранённая страница').setInputFiles({ name: 'Дневник внимания.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT_BOOK) });
  await block(app, 'Новый материал').getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await expect(app.getByRole('button', { name: 'Читать: Дневник внимания' })).toBeVisible();
  await saved(app);

  await openView(app, 'Настройки');
  const data = panel(app, 'Данные и приватность');
  await expect(data).toContainText('«Полная копия с файлами» несёт ещё и файлы');
  let download = app.waitForEvent('download');
  await data.getByRole('button', { name: 'Полная копия с файлами' }).click();
  const plain = await download;
  expect(plain.suggestedFilename()).toBe('2027-full-backup-2027-01-04.zip');
  const zipBytes = readFileSync(await plain.path());
  const zip = new Blob([zipBytes]);
  const entries = await readZip(zip);
  expect(entries.map((e) => e.name)).toEqual(['backup.json', 'files.json', 'files/0001', 'files/0002', 'files/0003']);
  expect(JSON.parse(await entryText(zip, entries[0]!))).toMatchObject({ app: '2027go', formatVersion: 19 });
  const contents = await Promise.all(entries.slice(2).map((e) => entryText(zip, e)));
  expect(contents).toContain('Введение, главы, вывод');
  expect(contents).toContain(TEXT_BOOK);
  await expect(data.getByRole('status')).toHaveText('Копия сохранена в файл.');

  // A sealed copy: the passwords must match and be long enough; the file shows nothing of the records.
  await data.getByRole('checkbox', { name: 'Защитить копию паролем' }).check();
  await data.getByLabel('Пароль копии').fill('short');
  await data.getByRole('button', { name: 'Полная копия с файлами' }).click();
  await expect(data.getByRole('status')).toContainText('Пароль слишком короткий');
  await data.getByLabel('Пароль копии').fill('correct horse battery');
  await data.getByLabel('Пароль ещё раз').fill('correct horse batter');
  await data.getByRole('button', { name: 'Полная копия с файлами' }).click();
  await expect(data.getByRole('status')).toHaveText('Пароли не совпадают.');
  await data.getByLabel('Пароль ещё раз').fill('correct horse battery');
  download = app.waitForEvent('download');
  await data.getByRole('button', { name: 'Полная копия с файлами' }).click();
  const sealed = await download;
  expect(sealed.suggestedFilename()).toBe('2027-full-backup-2027-01-04.2027go');
  const sealedBytes = readFileSync(await sealed.path());
  expect(await isEncrypted(new Blob([sealedBytes]))).toBe(true);
  expect(sealedBytes.includes(Buffer.from('Реферат'))).toBe(false);
  expect(sealedBytes.includes(Buffer.from('backup.json'))).toBe(false);
  expect((await readZip(await decryptFile(new Blob([sealedBytes]), 'correct horse battery'))).length).toBe(5);
  await expect(data.getByRole('status')).toContainText('защищена паролем');
  // The password is not left in the form.
  await expect(data.getByLabel('Пароль копии')).toHaveValue('');

  // Everything is erased, as on a new device.
  await data.getByRole('button', { name: 'Стереть все данные' }).click();
  await data.getByRole('button', { name: 'Да, стереть всё' }).click();
  // The first-run screen sends a sealed copy to the settings, where its password is asked.
  await app.locator('input[type=file]').setInputFiles({ name: sealed.suggestedFilename(), mimeType: 'application/octet-stream', buffer: sealedBytes });
  await expect(app.getByRole('alert')).toContainText('Этот файл защищён паролем');
  await skip(app);
  await openView(app, 'Знания');
  await expect(app.getByRole('heading', { name: 'Библиотека пуста' })).toBeVisible();

  // The sealed copy asks for its password and refuses a wrong one without changing anything.
  await openView(app, 'Настройки');
  await data.locator('input[type=file][accept*="2027go"]').setInputFiles({ name: sealed.suggestedFilename(), mimeType: 'application/octet-stream', buffer: sealedBytes });
  await expect(data).toContainText('защищён паролем');
  await data.getByLabel('Пароль этой копии').fill('not the password');
  await data.getByRole('button', { name: 'Открыть копию' }).click();
  await expect(data.getByRole('status')).toContainText('Пароль не подошёл');
  await data.locator('input[type=file][accept*="2027go"]').setInputFiles({ name: sealed.suggestedFilename(), mimeType: 'application/octet-stream', buffer: sealedBytes });
  await data.getByLabel('Пароль этой копии').fill('correct horse battery');
  await data.getByRole('button', { name: 'Открыть копию' }).click();
  await expect(data.getByRole('alert')).toContainText('В копии есть файлы: 3');
  await data.getByRole('button', { name: 'Заменить текущие данные' }).click();
  await expect(data.getByRole('status')).toHaveText('Данные восстановлены из файла.');

  // The records and the files are back: the book reads, the attachment downloads with the same content.
  await openView(app, 'Знания');
  await app.getByRole('button', { name: 'Читать: Дневник внимания' }).click();
  await expect(app.locator('.reader-text')).toContainText('Внимание — редкая вещь');
  await openView(app, 'Задачи');
  await task.locator('.task-card-main').click();
  download = app.waitForEvent('download');
  await dialog.getByRole('button', { name: 'plan.txt', exact: true }).click();
  expect(readFileSync(await (await download).path(), 'utf8')).toBe('Введение, главы, вывод');
  await dialog.getByRole('button', { name: 'Отмена' }).click();

  // A backup of records alone says plainly that it carries no files.
  await openView(app, 'Настройки');
  download = app.waitForEvent('download');
  await data.getByRole('checkbox', { name: 'Защитить копию паролем' }).uncheck();
  await data.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  const records = readFileSync(await (await download).path());
  await data.locator('input[type=file][accept*="2027go"]').setInputFiles({ name: 'records.json', mimeType: 'application/json', buffer: records });
  await expect(data.getByRole('alert')).toContainText('Это копия записей без файлов');
  await data.getByRole('button', { name: 'Отмена' }).click();
  await data.locator('input[type=file][accept*="2027go"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('просто текст') });
  await expect(data.getByRole('status')).toContainText('Это не файл копии «2027»');
});
