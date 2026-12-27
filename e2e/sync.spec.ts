import AxeBuilder from '@axe-core/playwright';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { NOW } from './support';
import { serveWithSync } from './syncServer';

const PASS = 'четыре слова для теста';
const panel = (page: Page) => page.locator('section.panel', { has: page.getByRole('heading', { name: 'Синхронизация между устройствами' }) });

/** A device of the person: its own browser storage, opened on the app's address. */
async function openDevice(browser: Browser, url: string, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, locale: 'ru-RU', timezoneId: 'Asia/Tashkent', serviceWorkers: 'block' });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('request', (request) => {
    if (!request.url().startsWith(url) && !request.url().startsWith('data:') && !request.url().startsWith('blob:')) problems.push(`outside request: ${request.url()}`);
  });
  await page.clock.install({ time: NOW });
  await page.goto(url);
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  return { context, page, problems };
}
async function go(page: Page, name: string) {
  const nav = page.locator('.nav');
  const button = nav.getByRole('button', { name, exact: true });
  // Right after a reload the menu is not drawn yet.
  await nav.getByRole('button', { name: 'Главная', exact: true }).waitFor();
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
async function rename(page: Page, from: string, to: string) {
  await go(page, 'Задачи');
  await page.locator('.task-card', { hasText: from }).locator('.task-card-main').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill(to);
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-saved', 'true');
}
async function syncNow(page: Page, expected: string | RegExp = 'Синхронизация выполнена.') {
  await go(page, 'Настройки');
  await panel(page).getByRole('button', { name: 'Синхронизировать сейчас' }).click();
  await expect(panel(page).getByRole('status').last()).toHaveText(expected);
}

test('synchronisation is off until it is set up, and a host without the server says so plainly', async ({ browser }) => {
  const server = await serveWithSync({ configured: false });
  const { context, page, problems } = await openDevice(browser, server.url);
  try {
    await addTask(page, 'Алгебра');
    await go(page, 'Настройки');
    const box = panel(page);
    await expect(box.getByText('Выключена, пока вы сами её не настроите')).toBeVisible();
    // Nothing has been asked of the server so far.
    expect(server.calls).toEqual([]);
    await box.getByRole('button', { name: 'Создать хранилище' }).click();
    await box.getByLabel('Парольная фраза', { exact: true }).fill('коротко');
    await box.getByRole('button', { name: 'Создать и включить синхронизацию' }).click();
    await expect(box.getByRole('status')).toContainText('Парольная фраза слишком короткая');
    await box.getByLabel('Парольная фраза', { exact: true }).fill(PASS);
    await box.getByLabel('Парольная фраза ещё раз').fill(PASS);
    await box.getByLabel('Код установки').fill('setup-code-for-tests');
    await box.getByRole('button', { name: 'Создать и включить синхронизацию' }).click();
    await expect(box.getByRole('status')).toHaveText('По этому адресу сервер синхронизации не настроен. Как его настроить — в документе DEPLOYMENT.md.');
    expect(server.calls).toEqual(['GET /api/sync/health']);
    // The app goes on working locally.
    await addTask(page, 'Физика');
    expect(problems).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});

test('two devices: records travel both ways, wait without a network, conflicts are decided by the person, earlier versions come back', async ({ browser }, testInfo) => {
  test.slow();
  const server = await serveWithSync();
  const computer = await openDevice(browser, server.url);
  const phone = await openDevice(browser, server.url, testInfo.project.name === 'phone' ? { width: 390, height: 844 } : { width: 1024, height: 800 });
  try {
    // The computer creates the vault.
    await addTask(computer.page, 'Алгебра');
    await go(computer.page, 'Настройки');
    const first = panel(computer.page);
    await first.getByRole('button', { name: 'Создать хранилище' }).click();
    await first.getByLabel('Название устройства').fill('Компьютер');
    await first.getByLabel('Парольная фраза', { exact: true }).fill(PASS);
    await first.getByLabel('Парольная фраза ещё раз').fill(PASS);
    await first.getByLabel('Код установки').fill('setup-code-for-tests');
    await first.getByRole('button', { name: 'Создать и включить синхронизацию' }).click();
    await expect(first.getByRole('status').last()).toHaveText('Синхронизация включена.');
    await expect(first.locator('.facts')).toContainText('включена');
    await first.getByRole('button', { name: 'Показать код синхронизации' }).click();
    const code = (await first.locator('.sync-code').textContent())!;
    expect(code).toMatch(/^([0-9a-f]{4}-){7}[0-9a-f]{4}$/);

    // The phone joins with the code and the passphrase; a wrong passphrase connects nothing.
    await go(phone.page, 'Настройки');
    const second = panel(phone.page);
    await second.getByRole('button', { name: 'Подключить это устройство' }).click();
    await second.getByLabel('Название устройства').fill('Телефон');
    await second.getByLabel('Код синхронизации').fill(code);
    await second.getByLabel('Парольная фраза').fill('совсем другая фраза');
    await second.getByRole('button', { name: 'Подключить и синхронизировать' }).click();
    await expect(second.getByRole('status').last()).toHaveText('Сервер не принял код синхронизации или парольную фразу.');
    await second.getByLabel('Парольная фраза').fill(PASS);
    await second.getByRole('button', { name: 'Подключить и синхронизировать' }).click();
    await expect(second.getByRole('status').last()).toHaveText('Синхронизация включена.');
    await go(phone.page, 'Задачи');
    await expect(phone.page.locator('.task-card', { hasText: 'Алгебра' })).toBeVisible();

    // What the server holds cannot be read.
    if (server.db) {
      const stored = server.db.raw.prepare('SELECT body FROM revisions').all() as { body: Uint8Array }[];
      expect(stored.length).toBeGreaterThan(0);
      for (const row of stored) expect(Buffer.from(row.body).toString('utf8')).not.toContain('Алгебра');
      expect(JSON.stringify(server.db.raw.prepare('SELECT * FROM vaults').all())).not.toContain(PASS);
    }

    // Without a network the phone goes on working; the change waits and goes out later.
    await phone.context.setOffline(true);
    await addTask(phone.page, 'Сделано в дороге');
    await syncNow(phone.page, /Нет связи с сервером/);
    await expect(panel(phone.page).locator('.facts')).toContainText('1 изменённая запись');
    await phone.context.setOffline(false);
    await syncNow(phone.page);
    await expect(panel(phone.page).locator('.facts')).toContainText('ничего');
    await syncNow(computer.page);
    await go(computer.page, 'Задачи');
    await expect(computer.page.locator('.task-card', { hasText: 'Сделано в дороге' })).toBeVisible();

    // The same task renamed on both devices: the phone is asked, and nothing changes until it answers.
    await rename(computer.page, 'Алгебра', 'Алгебра, глава 2');
    await rename(phone.page, 'Алгебра', 'Алгебра на телефоне');
    await syncNow(computer.page);
    await go(phone.page, 'Настройки');
    await panel(phone.page).getByRole('button', { name: 'Синхронизировать сейчас' }).click();
    const conflicts = panel(phone.page).getByRole('region', { name: 'Одно и то же изменено на двух устройствах' });
    await expect(conflicts).toBeVisible();
    await expect(conflicts.getByText('Задача: «Алгебра на телефоне»')).toBeVisible();
    await expect(conflicts.getByLabel(/Оставить как на этом устройстве — title: Алгебра на телефоне/)).toBeChecked();
    // The screen with the question passes the accessibility rules and fits a narrow phone.
    const axe = await new AxeBuilder({ page: phone.page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    const size = phone.page.viewportSize()!;
    for (const width of [320, 768, 1440]) {
      await phone.page.setViewportSize({ width, height: 800 });
      expect(await phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `at ${width}px`).toBe(0);
    }
    await phone.page.setViewportSize(size);
    await go(phone.page, 'Задачи');
    await expect(phone.page.locator('.storage-notice', { hasText: 'Синхронизация ждёт вашего решения' })).toBeVisible();
    await expect(phone.page.locator('.task-card', { hasText: 'Алгебра на телефоне' })).toBeVisible();
    await phone.page.locator('.storage-notice').getByRole('button', { name: 'Открыть' }).click();
    await conflicts.getByLabel(/Взять с другого устройства — title: Алгебра, глава 2/).check();
    await conflicts.getByRole('button', { name: 'Применить выбор (1)' }).click();
    await expect(panel(phone.page).getByRole('status').last()).toHaveText('Синхронизация выполнена.');
    await go(phone.page, 'Задачи');
    await expect(phone.page.locator('.task-card', { hasText: 'Алгебра, глава 2' })).toBeVisible();
    await expect(phone.page.locator('.task-card', { hasText: 'Алгебра на телефоне' })).toHaveCount(0);
    await expect(phone.page.locator('.task-card', { hasText: 'Сделано в дороге' })).toBeVisible();

    // An earlier version is looked at and brought back; the present records are kept as a copy.
    await go(computer.page, 'Настройки');
    await first.getByRole('button', { name: 'Предыдущие версии' }).click();
    await first.getByRole('button', { name: 'Посмотреть версию 1' }).click();
    await expect(first.getByText('В этой версии: целей — 0, задач и занятий — 1, заметок — 0.')).toBeVisible();
    await first.getByRole('button', { name: 'Вернуть эту версию' }).click();
    await expect(first.getByRole('status').last()).toHaveText('Версия возвращена.');
    await go(computer.page, 'Задачи');
    await expect(computer.page.locator('.task-card')).toHaveCount(1);
    await expect(computer.page.locator('.task-card', { hasText: 'Алгебра' })).toBeVisible();
    await go(computer.page, 'Настройки');
    await first.getByRole('button', { name: 'Копии до слияния' }).click();
    const connected = await new AxeBuilder({ page: computer.page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(connected.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    await expect(first.getByRole('button', { name: /Посмотреть копию от/ })).not.toHaveCount(0);

    // The data survives a reload, and synchronisation stays on.
    await computer.page.reload();
    await go(computer.page, 'Настройки');
    await expect(panel(computer.page).locator('.facts')).toContainText('Компьютер');

    // The phone is disconnected: its records stay, and it asks the server for nothing any more.
    await go(phone.page, 'Настройки');
    await second.getByRole('button', { name: 'Отключить это устройство' }).click();
    await second.getByRole('button', { name: 'Отключить', exact: true }).click();
    await expect(second.getByRole('status').last()).toHaveText('Синхронизация на этом устройстве выключена. Записи остались на устройстве.');
    let asked = 0;
    phone.page.on('request', (request) => {
      if (request.url().includes('/api/')) asked++;
    });
    await addTask(phone.page, 'Только на телефоне');
    await phone.page.clock.fastForward('00:10:00');
    expect(asked).toBe(0);
    expect(computer.problems).toEqual([]);
    expect(phone.problems).toEqual([]);
  } finally {
    await computer.context.close();
    await phone.context.close();
    await server.close();
  }
});

test('computer, laptop and phone: one private vault, records from each reach all, protected entries open with one password, a reinstalled phone gets everything back', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the devices set their own screens');
  test.setTimeout(240_000);
  const server = await serveWithSync();
  const pc = await openDevice(browser, server.url, { width: 1920, height: 1080 });
  const laptop = await openDevice(browser, server.url, { width: 1366, height: 768 });
  let phone = await openDevice(browser, server.url, { width: 390, height: 844 });
  const join = async (page: Page, name: string, code: string) => {
    await go(page, 'Настройки');
    const p = panel(page);
    await p.getByRole('button', { name: 'Подключить это устройство' }).click();
    await p.getByLabel('Название устройства').fill(name);
    await p.getByLabel('Код синхронизации').fill(code);
    await p.getByLabel('Парольная фраза').fill(PASS);
    await p.getByRole('button', { name: 'Подключить и синхронизировать' }).click();
    await expect(p.getByRole('status').last()).toHaveText('Синхронизация включена.');
  };
  try {
    await addTask(pc.page, 'С компьютера');
    await go(pc.page, 'Настройки');
    const first = panel(pc.page);
    await first.getByRole('button', { name: 'Создать хранилище' }).click();
    await first.getByLabel('Название устройства').fill('ПК');
    await first.getByLabel('Парольная фраза', { exact: true }).fill(PASS);
    await first.getByLabel('Парольная фраза ещё раз').fill(PASS);
    await first.getByLabel('Код установки').fill('setup-code-for-tests');
    await first.getByRole('button', { name: 'Создать и включить синхронизацию' }).click();
    await expect(first.getByRole('status').last()).toHaveText('Синхронизация включена.');
    await first.getByRole('button', { name: 'Показать код синхронизации' }).click();
    const code = (await first.locator('.sync-code').textContent())!;
    await join(laptop.page, 'Ноутбук', code);
    await join(phone.page, 'Телефон', code);

    await addTask(laptop.page, 'С ноутбука');
    await addTask(phone.page, 'С телефона');
    for (const device of [laptop, phone, pc, laptop, phone]) await syncNow(device.page);
    for (const device of [pc, laptop, phone]) {
      await go(device.page, 'Задачи');
      for (const title of ['С компьютера', 'С ноутбука', 'С телефона']) await expect(device.page.locator('.task-card', { hasText: title })).toBeVisible();
    }

    // Protection on the computer: the laptop opens the same diary with the same password.
    await go(pc.page, 'Инструменты');
    await pc.page.locator('.segmented label').filter({ hasText: /^Дневник$/ }).click();
    const entry = pc.page.locator('.study-block', { has: pc.page.getByRole('heading', { name: 'Новая запись', exact: true }) });
    await entry.getByLabel('Текст').fill('Запись только для меня');
    await entry.getByRole('button', { name: 'Сохранить' }).click();
    await go(pc.page, 'Настройки');
    const vault = pc.page.locator('section[aria-labelledby="vault-title"]');
    await vault.getByLabel('Новый пароль').fill('пароль записей 2027');
    await vault.getByLabel('Пароль ещё раз').fill('пароль записей 2027');
    await vault.getByRole('checkbox', { name: /забытый пароль восстановить нельзя/ }).check();
    await vault.getByRole('button', { name: 'Включить защиту' }).click();
    await expect(vault.getByRole('status').filter({ hasText: 'Защита включена' })).toBeVisible();
    await syncNow(pc.page);
    if (server.db) for (const row of server.db.raw.prepare('SELECT body FROM revisions').all() as { body: Uint8Array }[]) expect(Buffer.from(row.body).toString('utf8')).not.toContain('Запись только');
    // Older versions on the server can go.
    await panel(pc.page).getByRole('button', { name: 'Предыдущие версии' }).click();
    await panel(pc.page).getByRole('button', { name: 'Удалить старые версии' }).click();
    await panel(pc.page).getByRole('button', { name: 'Удалить старые версии' }).last().click();
    await expect(panel(pc.page).getByRole('status').last()).toHaveText('Старые версии на сервере удалены.');
    await syncNow(laptop.page);
    await go(laptop.page, 'Инструменты');
    await laptop.page.locator('.segmented label').filter({ hasText: /^Дневник$/ }).click();
    await laptop.page.locator('main').getByLabel('Пароль защиты').fill('пароль записей 2027');
    await laptop.page.locator('main').getByRole('button', { name: 'Открыть' }).click();
    await expect(laptop.page.locator('main')).toContainText('Запись только для меня');

    // The phone is reinstalled: its storage is gone. Joining again brings every record back.
    await phone.context.close();
    phone = await openDevice(browser, server.url, { width: 390, height: 844 });
    await join(phone.page, 'Телефон после переустановки', code);
    await go(phone.page, 'Задачи');
    for (const title of ['С компьютера', 'С ноутбука', 'С телефона']) await expect(phone.page.locator('.task-card', { hasText: title })).toBeVisible();
    for (const device of [pc, laptop, phone]) expect(device.problems).toEqual([]);
  } finally {
    await Promise.all([pc.context.close(), laptop.context.close(), phone.context.close().catch(() => undefined)]);
    await server.close();
  }
});
