import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Root of the Playwright suite (`web/test/playwright`). */
export const SUITE_ROOT = path.resolve(here, '..');

const withTrailingSlash = (url: string) => (url.endsWith('/') ? url : `${url}/`);

// Default local URLs for Website
const DEV_WEBSITE_URL = 'http://localhost:4000/_Pages/Website/';
const DEV_PORTAL_URL = 'http://localhost:4000/_Pages/Portal/';

export const WEBSITE_URL = withTrailingSlash(
  process.env.E2E_WEBSITE_URL || DEV_WEBSITE_URL,
);

export const PORTAL_URL = withTrailingSlash(
  process.env.E2E_PORTAL_URL || DEV_PORTAL_URL,
);

const isLocal = (url: string) =>
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/.test(url);

/** Start the Vite dev server only when the suite targets a local build. */
export const START_WEB_SERVER =
  process.env.E2E_WEB_SERVER === 'true' ||
  (process.env.E2E_WEB_SERVER !== 'false' &&
    (isLocal(WEBSITE_URL) || isLocal(PORTAL_URL)));

/** Saved login sessions written by auth setup. Git-ignored. */
export const AUTH_DIR = path.join(SUITE_ROOT, '.auth');
export const authFile = (role: string) => path.join(AUTH_DIR, `${role}.json`);
