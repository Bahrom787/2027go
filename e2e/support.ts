import { expect, test as base, type Locator, type Page } from '@playwright/test';

/** Monday, 4 January 2027, 10:00 in Tashkent. */
export const NOW = new Date('2027-01-04T10:00:00+05:00');

/**
 * Every scenario starts on a fixed date and fails if the page logs an error
 * or asks for anything outside the app itself: no hidden network requests.
 */
export const test = base.extend<{ app: Page }>({
  app: async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console: ${message.text().slice(0, 200)}`);
    });
    page.on('pageerror', (error) => problems.push(`page error: ${String(error).slice(0, 200)}`));
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith(baseURL!) && !url.startsWith('blob:') && !url.startsWith('data:')) problems.push(`outside request: ${url.slice(0, 120)}`);
    });
    page.on('requestfailed', (request) => problems.push(`failed request: ${request.url().slice(0, 160)}`));
    await page.clock.install({ time: NOW });
    await page.goto('/');
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

/** Waits until the last change is on disk, so a reload cannot outrun the save. */
export async function saved(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('data-saved', 'true');
}

export async function openCalendar(page: Page, mode: 'День' | 'Неделя' | 'Лента' | 'Список' | 'Месяц' | 'Год') {
  await page.getByRole('button', { name: 'Календарь' }).click();
  await page.getByRole('radio', { name: mode, exact: true }).check({ force: true });
}

export async function addGoal(page: Page, title: string) {
  await page.getByRole('button', { name: 'Цели' }).click();
  await page.getByRole('button', { name: 'Новая цель' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill(title);
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog).toBeHidden();
}

/** Drags a handle onto a target with pointer events, the way a mouse or a finger would. */
export async function dragByHandle(page: Page, handle: Locator, target: Locator) {
  await handle.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 40), { steps: 8 });
  await page.mouse.up();
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
}

/** An invented configuration file in the given format version. It holds no real person's data. */
export function sampleConfig(version: 1 | 2) {
  const goal = {
    id: 'g-sample', title: 'Испанский', note: '', hue: 215, minutesPerSession: 30, weekdays: [1, 3],
    startDate: '2027-01-01', endDate: '2027-12-31', priority: 2, slot: 'evening', createdAt: '2026-12-01T00:00:00.000Z',
  };
  const settings = { locale: 'ru', theme: 'light', accent: 'emerald', dailyLimitMinutes: 120 };
  if (version === 1) return { app: '2027go', exportedAt: '2026-12-20T00:00:00.000Z', data: { version: 1, goals: [goal], tasks: [], unplaced: [], settings } };
  return {
    app: '2027go',
    formatVersion: 2,
    exportedAt: '2026-12-20T00:00:00.000Z',
    data: {
      version: 2,
      onboarded: true,
      profile: {
        wakeTime: '06:30',
        sleepTargetHours: 8,
        updatedAt: '2026-12-20T00:00:00.000Z',
        commitments: [{ id: 'c1', title: 'Работа', weekdays: [0, 1, 2, 3, 4], start: '09:00', end: '18:00' }],
      },
      goals: [{ ...goal, category: 'education' }],
      tasks: [],
      unplaced: [],
      settings,
    },
  };
}

/** Opens a section from the menu. On a phone the sections past the fourth sit under "More". */
export async function openView(page: Page, name: string) {
  const nav = page.locator('.nav');
  const button = nav.getByRole('button', { name, exact: true });
  // Right after a reload the menu is not drawn yet; without waiting, a section that is simply
  // not there yet would be taken for one hidden under "More".
  await nav.getByRole('button', { name: 'Главная', exact: true }).waitFor();
  if (!(await button.isVisible())) await nav.getByRole('button', { name: 'Ещё', exact: true }).click();
  await button.click();
}
