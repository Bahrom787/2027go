import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { decryptFile, isEncrypted } from '../src/storage/crypto';
import { addGoal, expect, openView, saved, test } from './support';

const skip = (page: Page) => page.getByRole('button', { name: 'Пропустить настройку' }).click();
const box = (page: Page) => page.locator('section.sub-form', { has: page.getByRole('heading', { name: 'Автоматические зашифрованные копии' }) });
const PASSWORD = 'длинный пароль 2027';

test('automatic copies are off until set up; then a sealed copy is made each day, opens with the password and restores the records', async ({ app: page }) => {
  await skip(page);
  await addGoal(page, 'Английский');
  await openView(page, 'Настройки');
  const auto = box(page);
  await expect(auto.getByRole('button', { name: 'Настроить автоматические копии' })).toBeVisible();
  await expect(auto.getByText('включены')).toHaveCount(0);

  // The password is asked twice and must be long enough.
  await auto.getByRole('button', { name: 'Настроить автоматические копии' }).click();
  await auto.getByLabel('Пароль автоматических копий', { exact: true }).fill('short');
  await auto.getByRole('button', { name: 'Включить автоматические копии' }).click();
  await expect(auto.getByRole('status')).toContainText('Пароль слишком короткий');
  await auto.getByLabel('Пароль автоматических копий', { exact: true }).fill(PASSWORD);
  await auto.getByLabel('Пароль автоматических копий ещё раз').fill(`${PASSWORD}!`);
  await auto.getByRole('button', { name: 'Включить автоматические копии' }).click();
  await expect(auto.getByRole('status')).toContainText('Пароли не совпадают');
  await auto.getByLabel('Пароль автоматических копий ещё раз').fill(PASSWORD);
  await auto.getByRole('button', { name: 'Включить автоматические копии' }).click();
  await expect(auto.getByRole('status')).toHaveText('Копия сохранена.');
  await expect(auto.locator('.facts')).toContainText('включены');
  await expect(auto.locator('.facts')).toContainText('4 января 2027');
  // The password fields are gone, and nothing of the password is kept in readable form.
  await expect(auto.getByLabel('Пароль автоматических копий', { exact: true })).toHaveCount(0);
  const kept = await page.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const get = open.result.transaction('kv').objectStore('kv').get('local:auto-backup');
      get.onsuccess = () => {
        const record = get.result as { key: CryptoKey; lastDay: string };
        resolve(JSON.stringify({ extractable: record.key.extractable, type: record.key.type, lastDay: record.lastDay, text: JSON.stringify(record) }));
      };
    };
  }));
  expect(JSON.parse(kept)).toMatchObject({ extractable: false, type: 'secret', lastDay: '2027-01-04' });
  expect(kept).not.toContain('пароль');

  // A second copy on the same day is not needed.
  await auto.getByRole('button', { name: 'Сделать копию сейчас' }).click();
  await expect(auto.getByRole('status')).toHaveText('Сегодняшняя копия уже есть.');

  // The copy can be taken out as a file; it is sealed and opens only with the password.
  const [download] = await Promise.all([page.waitForEvent('download'), auto.getByRole('button', { name: 'Сохранить в файл: копия за 4 января 2027' }).click()]);
  expect(download.suggestedFilename()).toBe('2027-auto-2027-01-04.2027go');
  const bytes = readFileSync(await download.path());
  const file = new Blob([bytes]);
  expect(await isEncrypted(file)).toBe(true);
  expect(bytes.toString('utf8')).not.toContain('Английский');
  await expect(decryptFile(file, 'не тот пароль')).rejects.toThrow('wrong-password');
  expect(await (await decryptFile(file, PASSWORD)).text()).toContain('Английский');

  // The next day, with the app open, a new copy appears by itself.
  await page.clock.fastForward('24:30:00');
  await expect(auto.locator('.facts')).toContainText('4 января 2027');
  await page.reload();
  await openView(page, 'Настройки');
  await expect(box(page).locator('.facts')).toContainText('5 января 2027');
  await expect(box(page).locator('.rows li')).toHaveCount(2);

  // The file restores the records after the goal is gone.
  await openView(page, 'Цели');
  await page.getByRole('button', { name: 'Изменить: Английский' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить цель' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, удалить' }).click();
  await expect(page.locator('.goal')).toHaveCount(0);
  await saved(page);
  await openView(page, 'Настройки');
  await page.getByLabel('Восстановить из файла').setInputFiles({ name: '2027-auto-2027-01-04.2027go', mimeType: 'application/octet-stream', buffer: bytes });
  await page.getByLabel('Пароль этой копии').fill(PASSWORD);
  await page.getByRole('button', { name: 'Открыть копию' }).click();
  await page.getByRole('button', { name: 'Заменить текущие данные' }).click();
  await openView(page, 'Цели');
  await expect(page.locator('.goal')).toContainText('Английский');

  // Switching off stops new copies; the old ones stay until removed.
  await openView(page, 'Настройки');
  await box(page).getByRole('button', { name: 'Выключить автоматические копии' }).click();
  await expect(box(page).getByRole('button', { name: 'Настроить автоматические копии' })).toBeVisible();
  await expect(box(page).locator('.rows li')).toHaveCount(2);
  await box(page).getByRole('button', { name: 'Удалить автоматические копии с устройства' }).click();
  await expect(box(page).locator('.rows li')).toHaveCount(0);
});

test('with a folder chosen, the copy is also written there, and only this app\'s oldest copies are ever removed from it', async ({ app: page }) => {
  await skip(page);
  await addGoal(page, 'Английский');
  // The browser's own private folder stands in for a folder the person would pick; it is a real folder handle.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('Копии', { create: true });
    const other = await dir.getFileHandle('Диплом.txt', { create: true });
    const writer = await other.createWritable();
    await writer.write('не трогать');
    await writer.close();
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => dir;
  });
  await openView(page, 'Настройки');
  const auto = box(page);
  await auto.getByRole('button', { name: 'Настроить автоматические копии' }).click();
  await auto.getByLabel('Пароль автоматических копий', { exact: true }).fill(PASSWORD);
  await auto.getByLabel('Пароль автоматических копий ещё раз').fill(PASSWORD);
  await auto.getByRole('button', { name: 'Включить автоматические копии' }).click();
  await expect(auto.locator('.facts')).toContainText('не выбрана — копии хранятся только внутри браузера');
  await auto.getByRole('button', { name: 'Выбрать папку' }).click();
  await expect(auto.locator('.facts')).toContainText('Копии — копии сохраняются');
  // The folder that was just chosen gets today's copy at once; the file that was already there is left alone.
  const names = () => page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Копии');
    const out: string[] = [];
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(name);
    return out.sort();
  });
  await expect.poll(names).toEqual(['2027-auto-2027-01-04.2027go', 'Диплом.txt']);
  const head = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Копии');
    const file = await (await dir.getFileHandle('2027-auto-2027-01-04.2027go')).getFile();
    return new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()).slice(0, 6));
  });
  expect(head).toBe('2027GO');
  await auto.getByRole('button', { name: 'Не сохранять в папку' }).click();
  await expect(auto.locator('.facts')).toContainText('не выбрана');
});
