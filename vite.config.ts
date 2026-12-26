import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

/**
 * Privacy guard: the production build ships a Content-Security-Policy that
 * forbids every outgoing connection except the GitHub API (used only by the integration
 * the person switches on) and every media (audio/video) source.
 * It is applied only to the build because the dev server needs a websocket.
 */
const CSP = [
  "default-src 'self'",
  // The only outside address: GitHub, read only, and only after the person switches the integration on.
  "connect-src https://api.github.com",
  "media-src 'none'",
  "object-src 'none'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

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

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Fonts stay separate files: the policy above allows fonts from this origin only, not inlined ones.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), cspPlugin()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    restoreMocks: true,
  },
});
