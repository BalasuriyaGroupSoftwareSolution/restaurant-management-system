import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { windowsTillInBrowser } from './till-plugin.ts';

const here = import.meta.dirname;
// e.g. 0.1.0-web.2612301845 (UTC build time): shown on the Tills page like a Windows till's version.
const built = new Date().toISOString().replace(/\D/g, '').slice(2, 12);
const version = process.env.TILL_VERSION ?? `0.1.0-web.${built}`;

/** Writes the service worker with the list of this build's files. */
function offline(): Plugin {
  return {
    name: 'dineflow-till-offline',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = ['/till/', ...[...Object.keys(bundle).filter((f) => f !== 'index.html'), ...readdirSync(resolve(here, 'public'))].map((f) => `/till/${f}`)];
        const source = readFileSync(resolve(here, 'sw-template.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      },
    },
  };
}

// The website till (/till/). Built into the portal's folder, so one address serves both.
export default defineConfig({
  root: here,
  base: '/till/',
  envDir: resolve(here, '..'),
  define: { __TILL_VERSION__: JSON.stringify(version) },
  plugins: [windowsTillInBrowser(), react(), tailwindcss(), offline()],
  worker: { format: 'es', plugins: () => [windowsTillInBrowser()] },
  resolve: { dedupe: ['react', 'react-dom', 'zustand'] },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir: resolve(here, '../dist-portal/till'), emptyOutDir: true, target: 'es2022', rolldownOptions: { input: [resolve(here, 'index.html'), resolve(here, 'display.html')] } },
  server: { port: 4001, strictPort: true, host: true, fs: { allow: [resolve(here, '../../..')] } },
});
