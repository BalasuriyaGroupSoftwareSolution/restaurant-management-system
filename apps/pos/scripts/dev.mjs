// Starts the POS for development: Vite for the screens, esbuild for the main
// process, then Electron pointed at the Vite server. Ctrl+C stops all three.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer({ configFile: 'vite.config.ts' });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5183/';

const buildMain = () =>
  Promise.all(
    [
      ['src/main/main.ts', 'dist/main/main.cjs'],
      ['src/preload/preload.ts', 'dist/main/preload.cjs'],
      ['src/preload/customer-preload.ts', 'dist/main/customer-preload.cjs'],
    ].map(([entry, outfile]) =>
      build({
        entryPoints: [entry],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node22',
        format: 'cjs',
        sourcemap: 'inline',
        external: ['electron', 'better-sqlite3-multiple-ciphers'],
      }),
    ),
  );
await buildMain();

const electron = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, DINEFLOW_DEV_SERVER_URL: url },
});
electron.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
