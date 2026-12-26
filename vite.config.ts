import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import pkg from './package.json' with { type: 'json' };

/**
 * Privacy guard: the production build ships a Content-Security-Policy that
 * forbids every outgoing connection except the GitHub API (used only by the integration
 * the person switches on) and every media (audio/video) source.
 * It is applied only to the build because the dev server needs a websocket.
 */
const CSP = [
  "default-src 'self'",
  // 'self' lets the service worker fetch the app's own files; the only outside address is GitHub,
  // read only, and only after the person switches the integration on.
  "connect-src 'self' https://api.github.com",
  "media-src 'none'",
  "object-src 'none'",
  // blob: is for pictures inside EPUB books the person added; they are read from the device, not from the network.
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Headers for hosts that read a `_headers` file (Cloudflare Pages, Netlify). They repeat the policy of the page and add what a page cannot set for itself. */
const HEADERS = `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin

/sw.js
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

function cspPlugin(): Plugin {
  return {
    name: 'csp-on-build',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

/**
 * After the build: lists every file of the app for the service worker, so the whole app is kept on the
 * device and opens without a network, and writes the headers file for the host.
 * The version is a hash of the files, so any change to the app makes a new version.
 */
function offlinePlugin(): Plugin {
  let out = 'dist';
  return {
    name: 'offline-files',
    apply: 'build',
    configResolved(config) {
      out = config.build.outDir;
    },
    closeBundle() {
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
      const skip = new Set(['sw.js', '_headers']);
      const files = walk(out).map((file) => relative(out, file).split(sep).join('/')).filter((file) => !skip.has(file) && !file.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(readFileSync(join(out, file)));
      const version = `${pkg.version}-${hash.digest('hex').slice(0, 12)}`;
      const assets = ['./', ...files.map((file) => `./${file}`)];
      const worker = readFileSync(join(out, 'sw.js'), 'utf8').replace("'__VERSION__'", JSON.stringify(version)).replace('__ASSETS__', JSON.stringify(assets));
      writeFileSync(join(out, 'sw.js'), worker);
      writeFileSync(join(out, '_headers'), HEADERS);
    },
  };
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Fonts stay separate files: the policy above allows fonts from this origin only, not inlined ones.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), cspPlugin(), offlinePlugin()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    restoreMocks: true,
  },
});
