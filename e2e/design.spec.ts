import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openCalendar, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const editor = (page: Page) => page.locator('section[aria-labelledby="look-title"]');
const vaultPanel = (page: Page) => page.locator('section[aria-labelledby="vault-title"]');
const PASSWORD = 'тестовый пароль 2027';

async function start(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
}
async function problemsOn(page: Page): Promise<string[]> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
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

test('the appearance editor changes the whole app at once, undoes, reverts, saves to a file and reads it back', async ({ app }) => {
  await start(app);
  await openView(app, 'Настройки');
  const look = editor(app);
  const html = app.locator('html');
  await look.getByRole('radio', { name: 'OLED' }).check({ force: true });
  await expect(html).toHaveAttribute('data-theme', 'oled');
  await look.getByLabel('Цветовая схема').selectOption('warm');
  await expect(html).toHaveAttribute('data-scheme', 'warm');
  await look.getByLabel('Скругление углов').fill('140');
  await expect.poll(() => app.evaluate(() => document.documentElement.style.getPropertyValue('--rs'))).toBe('1.4');
  // Undo goes back one change at a time, redo brings it back; the editor's keys work too.
  await look.getByRole('button', { name: 'Отменить' }).click();
  await expect.poll(() => app.evaluate(() => document.documentElement.style.getPropertyValue('--rs'))).toBe('1');
  await look.getByRole('button', { name: 'Вернуть' }).click();
  await expect.poll(() => app.evaluate(() => document.documentElement.style.getPropertyValue('--rs'))).toBe('1.4');
  await look.getByLabel('Цветовая схема').focus();
  await app.keyboard.press('Control+z');
  await expect.poll(() => app.evaluate(() => document.documentElement.style.getPropertyValue('--rs'))).toBe('1');
  // The own accent colour shows its hue slider; light mode switches effects off.
  await look.getByRole('radio', { name: 'Свой цвет' }).check({ force: true });
  await look.getByLabel('Оттенок своего цвета').fill('30');
  await expect(html).toHaveAttribute('data-accent', 'custom');
  await look.getByRole('checkbox', { name: /Облегчённый режим/ }).check();
  await expect(html).toHaveAttribute('data-light', 'on');
  await expect(html).toHaveAttribute('data-motion', 'off');
  await saved(app);
  // A look file holds only the look.
  const [download] = await Promise.all([app.waitForEvent('download'), look.getByRole('button', { name: 'Сохранить оформление в файл' }).click()]);
  expect(download.suggestedFilename()).toBe('2027-look.json');
  const file = JSON.parse(await readFile((await download.path())!, 'utf8')) as Record<string, unknown>;
  expect(file).toMatchObject({ app: '2027go', kind: 'look', theme: 'oled', accent: 'custom', look: { scheme: 'warm', accentHue: 30, light: true } });
  expect(Object.keys(file).sort()).toEqual(['accent', 'app', 'density', 'formatVersion', 'kind', 'look', 'reduceMotion', 'textSize', 'theme', 'widgets']);
  // Everything set here survives a reload; "as it was when opened" and "standard look" bring the rest back.
  await app.reload();
  await expect(html).toHaveAttribute('data-theme', 'oled');
  await openView(app, 'Настройки');
  await editor(app).getByRole('button', { name: 'Стандартное оформление' }).click();
  await expect(html).toHaveAttribute('data-theme', 'system');
  await expect(html).not.toHaveAttribute('data-light', 'on');
  // Reading the saved file back gives the same look; a file of another kind is refused with a reason.
  const input = editor(app).getByLabel('Загрузить оформление из файла');
  await input.setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"2027go","kind":"study"}') });
  await expect(editor(app).getByRole('alert')).toContainText('Это не файл оформления 2027');
  await input.setInputFiles({ name: '2027-look.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(editor(app).locator('.notice[role="status"]')).toContainText('Оформление загружено');
  await expect(html).toHaveAttribute('data-theme', 'oled');
  await expect(html).toHaveAttribute('data-scheme', 'warm');
});

test('menu order and phone bar follow the person; narrow menu; nothing is removed', async ({ app }, info) => {
  await start(app);
  await openView(app, 'Настройки');
  const look = editor(app);
  await look.getByRole('button', { name: 'Выше: Знания' }).click();
  await look.getByRole('button', { name: 'Выше: Знания' }).click();
  const order = await app.locator('.nav li:not(.more) button[data-view]').evaluateAll((buttons) => buttons.map((b) => b.textContent?.trim()));
  expect(order.indexOf('Знания')).toBeLessThan(order.indexOf('Личное'));
  expect(order).toHaveLength(10);
  await look.getByRole('checkbox', { name: 'В панели телефона' }).nth(3).uncheck();
  await look.getByRole('checkbox', { name: 'В панели телефона' }).nth(4).check();
  if (info.project.name === 'phone') {
    await expect(app.locator('.nav').getByRole('button', { name: 'Учёба', exact: true })).toBeVisible();
    await expect(app.locator('.nav').getByRole('button', { name: 'Цели', exact: true })).toBeHidden();
    await openView(app, 'Цели');
    await expect(app.locator('main[data-screen="goals"]')).toBeVisible();
  } else {
    await look.getByRole('checkbox', { name: 'Узкое боковое меню на компьютере' }).check();
    await expect(app.locator('html')).toHaveAttribute('data-sidebar', 'compact');
    await expect(app.locator('.nav').getByRole('button', { name: 'Цели', exact: true })).toBeVisible();
    const width = await app.locator('.nav').evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeLessThan(120);
  }
});

test('home: a quick thought lands in Tools, layouts are saved, applied and deleted', async ({ app }) => {
  await start(app);
  await app.getByRole('button', { name: 'Настроить' }).click();
  await app.getByRole('checkbox', { name: 'Быстрая мысль' }).check();
  const tile = app.locator('.tile', { has: app.getByRole('heading', { name: 'Быстрая мысль' }) });
  await tile.getByLabel('Мысль, идея или дело на потом').fill('Спросить про сборы');
  await tile.getByRole('button', { name: 'Записать' }).click();
  await expect(tile.getByRole('status')).toHaveText('Записано в «Мысли» раздела «Инструменты».');
  await expect(tile.getByRole('button', { name: 'В «Мыслях» 1 запись' })).toBeVisible();
  await app.locator('summary', { hasText: 'Сохранённые раскладки' }).click();
  await app.getByLabel('Название раскладки').fill('С мыслями');
  await app.getByRole('button', { name: 'Сохранить текущую' }).click();
  await app.getByRole('checkbox', { name: 'Быстрая мысль' }).uncheck();
  await expect(tile).toHaveCount(0);
  await app.getByRole('button', { name: 'Применить: С мыслями' }).click();
  await expect(tile).toBeVisible();
  await app.getByRole('button', { name: 'Удалить: С мыслями' }).click();
  await expect(app.getByRole('button', { name: 'Применить: С мыслями' })).toHaveCount(0);
  await tile.getByRole('button', { name: 'В «Мыслях» 1 запись' }).click();
  await expect(app.locator('main[data-screen="tools"]')).toContainText('Спросить про сборы');
});

test('keyboard: skip link, shortcut list, sections by g + letter, undo and redo of a change with a toast', async ({ app }, info) => {
  test.skip(info.project.name === 'phone', 'a keyboard scenario');
  await start(app);
  await app.keyboard.press('Tab');
  const skip = app.getByRole('button', { name: 'Перейти к содержимому' });
  await expect(skip).toBeFocused();
  await app.keyboard.press('Enter');
  await expect(app.locator('main#main')).toBeFocused();
  await app.keyboard.press('Shift+Slash');
  const dialog = app.getByRole('dialog', { name: 'Горячие клавиши' });
  await expect(dialog).toContainText('Отменить последнее изменение');
  await app.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await app.keyboard.press('g');
  await app.keyboard.press('t');
  await expect(app.locator('main[data-screen="tasks"]')).toBeVisible();
  // A task added and then undone, and brought back.
  await openView(app, 'Главная');
  await app.getByPlaceholder('Что нужно сделать').fill('Купить тетради');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(app.locator('main')).toContainText('Купить тетради');
  await app.locator('main#main').focus();
  await app.keyboard.press('Control+z');
  await expect(app.getByRole('status').filter({ hasText: 'Изменение отменено.' })).toBeVisible();
  await expect(app.locator('main')).not.toContainText('Купить тетради');
  await app.locator('.toast-undo').getByRole('button', { name: 'Вернуть' }).click();
  await expect(app.locator('main')).toContainText('Купить тетради');
  // Inside a text field Ctrl+Z is the field's own.
  await app.getByPlaceholder('Что нужно сделать').fill('черновик');
  await app.getByPlaceholder('Что нужно сделать').press('Control+z');
  await expect(app.locator('main')).toContainText('Купить тетради');
});

test('a finger swipe turns calendar pages; scrolling up and down does not', async ({ app }, info) => {
  test.skip(info.project.name !== 'phone', 'a touch scenario');
  await start(app);
  await openCalendar(app, 'День');
  const area = app.locator('.swipe-area');
  const box = (await area.boundingBox())!;
  const swipe = async (dx: number, dy: number) => {
    const y = box.y + 120;
    const x = box.x + box.width / 2;
    await area.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: x, clientY: y, isPrimary: true });
    await area.dispatchEvent('pointerup', { pointerType: 'touch', clientX: x + dx, clientY: y + dy, isPrimary: true });
  };
  await expect(app).toHaveURL(/2027-01-04\/day/);
  await swipe(-150, 10);
  await expect(app).toHaveURL(/2027-01-05\/day/);
  await swipe(150, -5);
  await expect(app).toHaveURL(/2027-01-04\/day/);
  await swipe(-40, 200);
  await expect(app).toHaveURL(/2027-01-04\/day/);
});

test('password protection: real encryption of private entries, a wrong password opens nothing, removal decrypts', async ({ app }) => {
  await start(app);
  await openView(app, 'Инструменты');
  await pick(app, /^Дневник$/);
  const entry = app.locator('.study-block', { has: app.getByRole('heading', { name: 'Новая запись', exact: true }) });
  await entry.getByLabel('Заголовок (необязательно)').fill('Тайный заголовок');
  await entry.getByLabel('Текст').fill('Очень личный текст дневника');
  await entry.getByRole('button', { name: 'Сохранить' }).click();
  await saved(app);
  expect(await stored(app)).toContain('Очень личный текст дневника');

  await openView(app, 'Настройки');
  const panel = vaultPanel(app);
  await expect(panel).toContainText('Забытый пароль восстановить нельзя');
  await panel.getByLabel('Новый пароль').fill(PASSWORD);
  await panel.getByLabel('Пароль ещё раз').fill('другой пароль 12');
  await expect(panel.getByRole('alert')).toHaveText('Пароли не совпадают.');
  await panel.getByLabel('Пароль ещё раз').fill(PASSWORD);
  await expect(panel.getByRole('button', { name: 'Включить защиту' })).toBeDisabled();
  await panel.getByRole('checkbox', { name: /забытый пароль восстановить нельзя/ }).check();
  // A copy kept before a sync merge exists from before the protection: it gets encrypted too.
  await app.evaluate(({ text }) => new Promise<void>((resolve) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const tx = open.result.transaction('files', 'readwrite');
      tx.objectStore('files').put(new Blob([text], { type: 'application/json' }), 'syncsnap:2027-01-03T10:00:00.000Z');
      tx.oncomplete = () => resolve();
    };
  }), { text: await stored(app) });
  await panel.getByRole('button', { name: 'Включить защиту' }).click();
  await expect(panel.getByRole('status').filter({ hasText: 'Защита включена' })).toContainText('в 1 копии на устройстве');
  const snapshotText = await app.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open('2027go');
    open.onsuccess = () => {
      const get = open.result.transaction('files').objectStore('files').get('syncsnap:2027-01-03T10:00:00.000Z');
      get.onsuccess = () => void (get.result as Blob).text().then(resolve);
    };
  }));
  expect(snapshotText).not.toContain('Очень личный текст');
  expect(snapshotText).toContain('enc1:');
  await saved(app);
  const raw = await stored(app);
  expect(raw).not.toContain('Очень личный текст');
  expect(raw).not.toContain('Тайный заголовок');
  expect(raw).toContain('enc1:');
  expect(raw).not.toContain(PASSWORD);

  // Locked: the diary asks for the password; search does not see the text; a wrong password opens nothing.
  await panel.getByRole('button', { name: 'Закрыть записи сейчас' }).click();
  await openView(app, 'Инструменты');
  await pick(app, /^Дневник$/);
  const main = app.locator('main');
  await expect(main.getByRole('heading', { name: 'Записи защищены паролем' })).toBeVisible();
  await expect(main).not.toContainText('Очень личный');
  await main.getByLabel('Пароль защиты').fill('неверный пароль 1');
  await main.getByRole('button', { name: 'Открыть' }).click();
  await expect(main.getByRole('alert')).toContainText('Пароль не подходит');
  await main.getByLabel('Пароль защиты').fill(PASSWORD);
  await main.getByRole('button', { name: 'Открыть' }).click();
  await expect(main).toContainText('Очень личный текст дневника');
  await expect(main).toContainText('Тайный заголовок');
  // After a reload the key is gone: the entries are closed again.
  await app.reload();
  await openView(app, 'Инструменты');
  await pick(app, /^Дневник$/);
  await expect(app.locator('main').getByRole('heading', { name: 'Записи защищены паролем' })).toBeVisible();

  // Removing the protection decrypts every entry.
  await openView(app, 'Настройки');
  await vaultPanel(app).getByLabel('Пароль защиты').fill(PASSWORD);
  await vaultPanel(app).getByRole('button', { name: 'Открыть' }).click();
  await vaultPanel(app).getByRole('button', { name: 'Снять защиту' }).click();
  await vaultPanel(app).getByRole('button', { name: 'Расшифровать и снять защиту' }).click();
  await expect(vaultPanel(app).getByRole('status').filter({ hasText: 'Защита снята' })).toBeVisible();
  await saved(app);
  expect(await stored(app)).toContain('Очень личный текст дневника');
  expect(JSON.parse(await stored(app)).vault).toBeNull();
});

test('every look stays readable: no accessibility problems in OLED, warm, forest and light mode', async ({ app }) => {
  test.setTimeout(120_000);
  await start(app);
  for (const [theme, scheme] of [['OLED', 'forest'], ['Тёмная', 'warm'], ['Светлая', 'cool'], ['Светлая', 'custom']] as const) {
    await openView(app, 'Настройки');
    await editor(app).getByRole('radio', { name: theme, exact: true }).check({ force: true });
    await editor(app).getByLabel('Цветовая схема').selectOption(scheme);
    expect(await problemsOn(app)).toEqual([]);
    await openView(app, 'Главная');
    expect(await problemsOn(app)).toEqual([]);
  }
  await openView(app, 'Настройки');
  await editor(app).getByRole('checkbox', { name: /Облегчённый режим/ }).check();
  expect(await problemsOn(app)).toEqual([]);
});

test('the editor and the home screen fit every width from 320 px to 4K', async ({ app }, info) => {
  test.skip(info.project.name === 'phone', 'widths are set here');
  test.setTimeout(120_000);
  await start(app);
  for (const width of [320, 375, 390, 768, 1024, 1440, 1920, 2560, 3840]) {
    await app.setViewportSize({ width, height: width < 768 ? 800 : 1000 });
    await openView(app, 'Настройки');
    await expect(editor(app)).toBeVisible();
    await expectNoSidewaysScroll(app);
    await openView(app, 'Главная');
    await expectNoSidewaysScroll(app);
  }
});

test('breadcrumbs name the section and the open tab; a task has a context menu by right click, keyboard or long press', async ({ app }, info) => {
  await start(app);
  await openView(app, 'Инструменты');
  await pick(app, /^Дневник$/);
  const crumbs = app.getByRole('navigation', { name: 'Где вы находитесь' });
  await expect(crumbs).toContainText('Главная');
  await expect(crumbs).toContainText('Инструменты');
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Дневник');
  await crumbs.getByRole('link', { name: 'Главная' }).click();
  await expect(app.locator('main[data-screen="home"]')).toBeVisible();
  await expect(crumbs).toHaveCount(0);

  await app.getByPlaceholder('Что нужно сделать').fill('Сдать реферат');
  await app.getByRole('button', { name: 'Добавить', exact: true }).click();
  await openView(app, 'Задачи');
  await expect(app.getByRole('navigation', { name: 'Где вы находитесь' }).locator('[aria-current="page"]')).toHaveText('Задачи');
  const card = app.locator('.task-card-main', { hasText: 'Сдать реферат' });
  const menu = app.getByRole('menu', { name: 'Действия с задачей «Сдать реферат»' });
  if (info.project.name === 'phone') {
    const box = (await card.boundingBox())!;
    await card.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: box.x + 20, clientY: box.y + 10, isPrimary: true });
    await expect(menu).toBeVisible({ timeout: 3000 });
  } else {
    await card.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await app.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(card).toBeFocused();
    await card.press('Shift+F10');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await app.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Отметить выполненной' })).toBeFocused();
  }
  await expect(menu.getByRole('menuitem')).toHaveText(['Открыть и изменить', 'Отметить выполненной', 'Перенести на следующий день', 'В корзину']);
  await menu.getByRole('menuitem', { name: 'Отметить выполненной' }).click();
  await expect(app.getByRole('combobox', { name: /Сдать реферат/ })).toHaveValue('done');
  await card.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'В архив' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Вернуть в план' })).toBeVisible();
});
