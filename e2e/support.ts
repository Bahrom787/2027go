import { expect, test as base, type Locator, type Page } from '@playwright/test';

/** Monday, 4 January 2027, 10:00 in Tashkent. */
export const NOW = new Date('2027-01-04T10:00:00+05:00');

/**
 * Every scenario starts on a fixed date and fails if the page logs an error
 * or asks for anything outside the app itself: no hidden network requests.
 */
const githubAllowed = new WeakSet<Page>();
/** Addresses of model servers a scenario started or answers for; the assistant may ask them, and only them. */
const modelsAllowed = new WeakMap<Page, string[]>();

/** Lets the page of a scenario talk to a stand-in model server at this origin. */
export function allowModel(page: Page, origin: string) {
  modelsAllowed.set(page, [...(modelsAllowed.get(page) ?? []), origin]);
}

export interface GithubCall {
  method: string;
  path: string;
  authorization: string | undefined;
  body: string | null;
}

/**
 * Answers for GitHub in a scenario: `answers` maps a path of the API to a JSON body (or to a status and a body).
 * Returns the list of requests the app made, to check that it only reads.
 */
export async function mockGithub(page: Page, answers: Record<string, unknown>): Promise<GithubCall[]> {
  const calls: GithubCall[] = [];
  githubAllowed.add(page);
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push({ method: request.method(), path, authorization: request.headers().authorization, body: request.postData() });
    const answer = answers[path];
    const headers = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-ratelimit-limit, x-ratelimit-remaining, x-ratelimit-reset', 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': String(Math.max(0, 60 - calls.length)), 'x-ratelimit-reset': '1798790400' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-headers': '*' } });
    if (answer === undefined) return route.fulfill({ status: 404, headers, contentType: 'application/json', body: '{"message":"Not Found"}' });
    const custom = typeof answer === 'object' && answer !== null && 'status' in answer && 'body' in answer ? (answer as { status: number; body: unknown; remaining?: number }) : null;
    return route.fulfill({ status: custom?.status ?? 200, headers: custom?.remaining !== undefined ? { ...headers, 'x-ratelimit-remaining': String(custom.remaining) } : headers, contentType: 'application/json', body: JSON.stringify(custom ? custom.body : answer) });
  });
  return calls;
}

export const test = base.extend<{ app: Page }>({
  app: async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      // The browser itself logs an error for every answer of GitHub that is not a success; scenarios that play such answers expect them.
      if (message.type() === 'error' && githubAllowed.has(page) && message.location().url.startsWith('https://api.github.com/')) return;
      // The same goes for a model server that refuses or is not there: the scenario is about how the app takes it.
      if (message.type() === 'error' && (modelsAllowed.get(page) ?? []).some((origin) => message.location().url.startsWith(origin))) return;
      if (message.type() === 'error') problems.push(`console: ${message.text().slice(0, 200)}`);
    });
    page.on('pageerror', (error) => problems.push(`page error: ${String(error).slice(0, 200)}`));
    page.on('request', (request) => {
      const url = request.url();
      // GitHub is the one outside address the app may ask, and only in scenarios that switch the integration on and answer for it.
      if (githubAllowed.has(page) && url.startsWith('https://api.github.com/')) return;
      if ((modelsAllowed.get(page) ?? []).some((origin) => url.startsWith(`${origin}/`))) return;
      if (!url.startsWith(baseURL!) && !url.startsWith('blob:') && !url.startsWith('data:')) problems.push(`outside request: ${url.slice(0, 120)}`);
    });
    page.on('requestfailed', (request) => {
      // A reload or a move to another address cancels what the old page was still loading; that is not a failure of the app.
      if (request.failure()?.errorText === 'net::ERR_ABORTED') return;
      // A model server that is switched off is a case the app must take calmly; scenarios about it expect the failure.
      if ((modelsAllowed.get(page) ?? []).some((origin) => request.url().startsWith(`${origin}/`))) return;
      problems.push(`failed request: ${request.url().slice(0, 160)}`);
    });
    await page.clock.install({ time: NOW });
    // PW_SLOW=6 slows the page's processor six times. A scenario that acts before the app is ready passes on a fast
    // machine and fails on a slow one; this makes such a scenario fail here instead of in CI.
    const slow = Number(process.env.PW_SLOW ?? 0);
    if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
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
  await openView(page, 'Календарь');
  // The mode is chosen in the bar of the calendar only: other screens have switches with the same words.
  await page.locator('.cal-bar').first().getByRole('radio', { name: mode, exact: true }).check({ force: true });
}

export async function addGoal(page: Page, title: string) {
  await openView(page, 'Цели');
  await page.getByRole('button', { name: 'Новая цель' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill(title);
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog).toBeHidden();
}

/** Drags a handle onto a target with pointer events, the way a mouse or a finger would. */
export async function dragByHandle(page: Page, handle: Locator, target: Locator) {
  // The handle goes to the top of the screen, so that a neighbouring block below it is on the screen too.
  await handle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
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
  // The screen left behind stays drawn until the new one is ready. Waiting for the new one keeps the next
  // step from acting on the old screen, which may have a control with the same name.
  const view = await button.getAttribute('data-view');
  await button.click();
  await page.locator(`main[data-screen="${view}"]`).waitFor();
}
