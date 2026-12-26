import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import pkg from './package.json' with { type: 'json' };

/**
 * Outside services the assistant may reach. The list is fixed when the app is built, so a page of the app can
 * never be talked into sending data anywhere else. An owner who uses another OpenAI-compatible service adds
 * its origin when building: AI_HOSTS=https://llm.example.org npm run build
 */
const AI_HOSTS = [
  'https://api.openai.com',
  'https://openrouter.ai',
  ...(process.env.AI_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean).map((host) => {
    const url = new URL(host);
    if (url.protocol !== 'https:' || url.origin !== host.replace(/\/$/, '')) throw new Error(`AI_HOSTS takes https origins without a path, got: ${host}`);
    return url.origin;
  }),
].filter((host, i, all) => all.indexOf(host) === i);

/**
 * Privacy guard: the production build ships a Content-Security-Policy that forbids every outgoing
 * connection except: the GitHub API (read only, used by the integration the person switches on),
 * model servers on this very computer and the assistant's outside services listed above (used only
 * after the person switches the assistant on and, for an outside service, agrees to it).
 * Every media (audio/video) source is forbidden. It is applied only to the build because the dev server needs a websocket.
 */
const CSP = [
  "default-src 'self'",
  // 'self' lets the service worker fetch the app's own files. 127.0.0.1 and localhost are this computer:
  // LM Studio, Ollama and Magnitude listen there, each on its own port.
  `connect-src 'self' https://api.github.com http://127.0.0.1:* http://localhost:* ${AI_HOSTS.join(' ')}`,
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
  Cross-Origin-Resource-Policy: same-origin
  Strict-Transport-Security: max-age=31536000
  X-Robots-Tag: noindex, nofollow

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
      // The page for a wrong address is the host's business; the app itself never needs it, online or not.
      const skip = new Set(['sw.js', '_headers', '404.html', '_routes.json']);
      const files = walk(out).map((file) => relative(out, file).split(sep).join('/')).filter((file) => !skip.has(file) && !file.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(readFileSync(join(out, file)));
      const version = `${pkg.version}-${hash.digest('hex').slice(0, 12)}`;
      const assets = ['./', ...files.map((file) => `./${file}`)];
      const worker = readFileSync(join(out, 'sw.js'), 'utf8').replace("'__VERSION__'", JSON.stringify(version)).replace('__ASSETS__', JSON.stringify(assets));
      writeFileSync(join(out, 'sw.js'), worker);
      // Cloudflare Pages ignores a header line longer than 2,000 characters; better to fail the build than to ship without the policy.
      const long = HEADERS.split('\n').find((line) => line.length > 2000);
      if (long) throw new Error(`A line of _headers is longer than 2000 characters: ${long.slice(0, 60)}…`);
      writeFileSync(join(out, '_headers'), HEADERS);
    },
  };
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __AI_HOSTS__: JSON.stringify(AI_HOSTS) },
  // Fonts stay separate files: the policy above allows fonts from this origin only, not inlined ones.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), cspPlugin(), offlinePlugin()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    setupFiles: ['src/test-setup.ts'],
    restoreMocks: true,
  },
});
