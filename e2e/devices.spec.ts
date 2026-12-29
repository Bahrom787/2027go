import AxeBuilder from '@axe-core/playwright';
import { devices, type Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, NOW, test } from './support';

/**
 * Screens, touch and browser identity of common devices, emulated in Chrome. The engines themselves differ
 * (Safari on iPhone, iPad and Mac runs WebKit), so this checks layout and touch, not the browser.
 */
const DEVICES = {
  'iPhone SE': devices['iPhone SE'],
  'iPhone 15 Pro Max': devices['iPhone 15 Pro Max'],
  'iPad Mini, portrait': devices['iPad Mini'],
  'iPad Pro 11, landscape': devices['iPad Pro 11 landscape'],
  'Pixel 7': devices['Pixel 7'],
  'Galaxy S9+': devices['Galaxy S9+'],
  'Windows laptop': { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices['Desktop Edge'].userAgent },
  'MacBook': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false, userAgent: devices['Desktop Safari'].userAgent },
};
const SECTIONS = ['Календарь', 'Задачи', 'Цели', 'Учёба', 'Личное', 'Проекты', 'Знания', 'Инструменты', 'Настройки'];

async function openSection(page: Page, name: string) {
  const nav = page.locator('.nav');
  const button = nav.getByRole('button', { name, exact: true });
  if (!(await button.isVisible())) await nav.getByRole('button', { name: 'Ещё', exact: true }).click();
  const view = await button.getAttribute('data-view');
  await button.click();
  await page.locator(`main[data-screen="${view}"]`).waitFor();
}

for (const [name, descriptor] of Object.entries(DEVICES)) {
  test(`${name}: every section fits the screen, the menu works, touch targets are large, no accessibility problems`, async ({ browser }, info) => {
    test.skip(info.project.name === 'phone', 'each device sets its own screen');
    test.setTimeout(120_000);
    const { defaultBrowserType: _engine, ...rest } = descriptor as typeof descriptor & { defaultBrowserType?: string };
    const context = await browser.newContext({ ...rest, locale: 'ru-RU', timezoneId: 'Asia/Tashkent', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.clock.install({ time: NOW });
    await page.goto(info.project.use.baseURL ?? '/');
    await page.getByRole('button', { name: 'Пропустить настройку' }).click();
    await expectNoSidewaysScroll(page);
    for (const section of SECTIONS) {
      await openSection(page, section);
      await expectNoSidewaysScroll(page);
    }
    await openSection(page, 'Главная');
    if (rest.hasTouch) {
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('.nav button, main button.button, main input[type=checkbox]')]
          .map((el) => ({ r: el.getBoundingClientRect(), what: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}` }))
          .filter(({ r }) => r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 24))
          .map(({ r, what }) => `${what} ${Math.round(r.width)}×${Math.round(r.height)}`),
      );
      expect(small).toEqual([]);
    }
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });
}
