// Starts the real Electron app against a fake DineFlow Cloud and walks through
// pairing, PIN sign-in, a wrong-PIN count, the security settings, and a backup.
// Run: pnpm --filter @dineflow/pos test:smoke   (after `pnpm build`)
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';
import { _electron as electron } from '@playwright/test';

const require = createRequire(import.meta.url);
const executablePath = require('electron');

const PAIRED = { terminalId: 'term00000001', tenantId: 'tenant000001', branchId: 'branch000001', terminalCode: 'T1', deviceSecret: 's3cret' };
const snapshot = {
  branchId: PAIRED.branchId,
  staff: [{ id: 'staff0000001', displayName: 'Nimal', role: 'CASHIER', pinHash: bcrypt.hashSync('2580', 4), pinUpdatedAt: null }],
  roles: [{ role: 'CASHIER', permissions: ['order.take', 'shift.open_close'], maxDiscountPercent: 10, version: 0 }],
  generatedAt: new Date().toISOString(),
};

const cloud = createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.url === '/terminals/pair') return send(200, PAIRED);
  if (req.headers.authorization !== `Device ${PAIRED.terminalId}.${PAIRED.deviceSecret}`) return send(401, { message: 'no' });
  if (req.url === '/terminals/me/staff') return send(200, snapshot);
  if (req.url === '/terminals/me') return send(200, { id: PAIRED.terminalId, status: 'ACTIVE' });
  send(404, {});
});
await new Promise((r) => cloud.listen(0, '127.0.0.1', r));
const apiUrl = `http://127.0.0.1:${cloud.address().port}`;

const userData = mkdtempSync(join(tmpdir(), 'dineflow-smoke-'));
const args = ['.'];
if (process.platform === 'linux' && process.getuid?.() === 0) args.unshift('--no-sandbox');

const app = await electron.launch({ executablePath, args, env: { ...process.env, DINEFLOW_USER_DATA: userData } });
const check = (ok, what) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) process.exitCode = 1;
};

try {
  const page = await app.firstWindow();
  await page.getByText('Set up this till').waitFor();
  check(true, 'App starts and shows pairing');

  // The page has no Node.js and no ipcRenderer, only the small bridge.
  const exposure = await page.evaluate(() => ({
    require: typeof globalThis.require,
    process: typeof globalThis.process,
    bridge: Object.keys(window.dineflow).sort().join(','),
  }));
  check(exposure.require === 'undefined' && exposure.process === 'undefined', 'No Node.js in the screens');
  check(exposure.bridge === 'backupNow,checkIn,getState,listBackups,listStaff,pair,restoreBackup,signIn,signOut', 'Only the POS bridge is exposed');
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox, webSecurity: p.webSecurity };
  });
  check(prefs.contextIsolation && !prefs.nodeIntegration && prefs.sandbox && prefs.webSecurity, `Window security settings ${JSON.stringify(prefs)}`);
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '');
  check(csp.includes("script-src 'self'"), 'Content Security Policy in the page');
  const inlineBlocked = await page.evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.__injected = true';
    document.body.appendChild(script);
    await new Promise((r) => setTimeout(r, 100));
    return !('__injected' in window);
  });
  check(inlineBlocked, 'Injected inline script is blocked by the CSP');
  await page.getByLabel('Cloud address').fill(apiUrl);
  await page.getByLabel('Pairing code').fill('ABCD2345');
  await page.getByRole('button', { name: 'Pair this till' }).click();
  await page.getByText('Who is signing in?').waitFor();
  check(true, 'Pairing works and staff are downloaded');

  await page.getByRole('button', { name: /Nimal/ }).click();
  for (const k of '0000') await page.getByRole('button', { name: k, exact: true }).click();
  await page.getByText('Wrong PIN. 4 tries left.').waitFor();
  check(true, 'Wrong PIN counted');
  for (const k of '2580') await page.getByRole('button', { name: k, exact: true }).click();
  await page.getByText('Hello, Nimal').waitFor();
  await page.getByText('Ready to sell').waitFor();
  check(true, 'PIN sign-in works; till may sell');

  await page.getByRole('button', { name: 'Back up now' }).click();
  await page.getByText('Backup made').waitFor();
  check(true, 'Backup made from the screen');

  await page.evaluate(() => {
    window.location.href = 'https://example.com/';
  });
  await page.waitForTimeout(500);
  check(page.url().startsWith('file:'), 'Navigation away from the app is blocked');
  check(await page.getByText('Hello, Nimal').isVisible(), 'The till screen is still there after the blocked navigation');


} catch (error) {
  check(false, String(error));
  const page = app.windows()[0];
  if (page) console.log((await page.content()).slice(0, 3000));
} finally {
  await app.close();
  cloud.close();
  rmSync(userData, { recursive: true, force: true });
}
