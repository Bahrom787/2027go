import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * End-to-end scenarios run against the production build served by the home server (server/local.ts) — the way
 * the app runs on the owner's computer — so its headers, the Content-Security-Policy and the real
 * IndexedDB/localStorage are part of what is tested.
 * Locally, PW_CHANNEL=chrome uses an installed Chrome instead of a downloaded browser.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    // The service worker is switched on only in the scenarios that test it: elsewhere every test starts from the network, with nothing kept from an earlier one.
    serviceWorkers: 'block',
    locale: 'ru-RU',
    timezoneId: 'Asia/Tashkent',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    // Safari's engine on the screen of an iPhone (.github/workflows/iphone.yml): PW_IPHONE=1 npm run e2e -- --project=iphone
    ...(process.env.PW_IPHONE ? [{ name: 'iphone', use: { ...devices['iPhone 15'], browserName: 'webkit' as const, channel: undefined } }] : []),
  ],
  webServer: {
    command: `npm run build && node --disable-warning=ExperimentalWarning dist-server/main.js --port ${PORT} --data node_modules/.cache/2027go-e2e-server`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
