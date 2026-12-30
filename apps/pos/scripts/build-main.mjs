// Bundles the Electron main process and the preload script with esbuild.
// The preload must be CommonJS because the renderer runs sandboxed.
import { build } from 'esbuild';

const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: watch ? 'inline' : false,
  external: ['electron', 'better-sqlite3-multiple-ciphers'],
  logLevel: 'info',
};

const entries = [
  { ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.cjs' },
  { ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/main/preload.cjs' },
  { ...common, entryPoints: ['src/preload/customer-preload.ts'], outfile: 'dist/main/customer-preload.cjs' },
];

if (watch) {
  const { context } = await import('esbuild');
  for (const options of entries) {
    const ctx = await context(options);
    await ctx.watch();
  }
} else {
  await Promise.all(entries.map((options) => build(options)));
}
