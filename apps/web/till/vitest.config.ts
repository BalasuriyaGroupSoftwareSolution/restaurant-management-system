import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { windowsTillInBrowser } from './till-plugin.ts';

const pos = resolve(import.meta.dirname, '../../pos');

// Runs the Windows till's own tests on the tablet's storage, so a rule that
// works on Windows and not on a tablet is caught here.
export default defineConfig({
  root: resolve(import.meta.dirname, '../..'),
  plugins: [windowsTillInBrowser(['node:net', 'node:os', 'bcryptjs'])],
  test: {
    globals: true,
    environment: 'node',
    setupFiles: [resolve(import.meta.dirname, 'test/memory-store.ts')],
    include: ['web/till/test/**/*.spec.ts', 'pos/src/main/pos/**/*.spec.ts', 'pos/src/main/cloud/{menu-sync,outbox-push}.spec.ts'],
    // Windows installer updates; a tablet updates with the page.
    exclude: ['pos/src/main/pos/auto-update.spec.ts'],
    // Kills a Windows process; the browser test does the same to a tablet.
    testNamePattern: /^(?!.*survive the app being killed)/,
    server: { deps: { inline: [/apps\/pos/] } },
  },
  resolve: { alias: { '@pos': resolve(pos, 'src') } },
});
