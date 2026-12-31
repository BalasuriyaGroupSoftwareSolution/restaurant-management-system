import { defineConfig } from 'vitest/config';

// Tests for the main process (database, sign-in, check-in, backups, security
// settings). They run in Node; the encrypted SQLite driver is Node-API, so the
// same binary works in Node and in Electron.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // Each till test makes a real encrypted database. GitHub's Windows machines
    // are sometimes slow at that and went over the standard 5 seconds.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
