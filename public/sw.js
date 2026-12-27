/*
 * Keeps the files of the app on the device so that it opens without a network.
 *
 * What this worker does not do: it never reads or writes the person's data (that lives in IndexedDB),
 * it answers only requests for this app's own files, and it never contacts another site.
 * A request to any other address (the GitHub integration) passes by untouched.
 *
 * The version and the list of files below are filled in when the app is built.
 */
const VERSION = '__VERSION__';
const ASSETS = __ASSETS__;
const PREFIX = '2027go-';
const CACHE = `${PREFIX}${VERSION}`;

self.addEventListener('install', (event) => {
  // Every file is fetched afresh; if one fails, nothing is kept and the old version stays in charge.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(
          ASSETS.map(async (url) => {
            const response = await fetch(new Request(url, { cache: 'reload' }));
            if (!response.ok) throw new Error(`${url}: ${response.status}`);
            // Some hosts answer a file's own address with a redirect (Cloudflare Pages sends /index.html to /).
            // A browser refuses to open a page from an answer that was redirected, so a plain copy of it is kept.
            const plain = response.redirected ? new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers }) : response;
            await cache.put(url, plain);
          }),
        );
      } catch (error) {
        await caches.delete(CACHE);
        throw error;
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// A new version takes over only when the person agrees to it in the app.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The synchronisation server lives at this address too; its answers are never kept or served from here.
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const kept = (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ?? (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
      return kept ?? fetch(request);
    })(),
  );
});

// A tap on a reminder opens the app: an open window of it is brought forward, otherwise a new one is opened.
// The notification carries only its text; nothing is read from the person's data here.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const own = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (own) return own.focus();
      return self.clients.openWindow(self.registration.scope);
    })(),
  );
});
