import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

/** The home server as one file for Node: `dist-server/main.js`. It uses Node's own modules only. */
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'main.js' } },
  },
});
