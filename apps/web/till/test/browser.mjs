/**
 * Sells on the website till in a real browser, against a local API with the
 * demo restaurant in it. It adds a till, staff and tables to that restaurant.
 *
 *   pnpm --filter @dineflow/web build-portal
 *   (start the API on http://localhost:4010 with the demo data)
 *   pnpm --filter @dineflow/web test:till:browser
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { device, login, prepare } from './cloud.mjs';
import { serve } from './serve.mjs';

const TILL = 'http://localhost:4000/till/';
let checks = 0;
const ok = (what, value) => {
  assert.ok(value, what);
  console.log(`ok ${++checks} ${what}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until something is true: the till saves and sends in the background. */
const until = async (what, test, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (await test().catch(() => false)) return ok(what, true);
  assert.fail(what);
};

const owner = await login(process.env.OWNER_EMAIL ?? 'dineflow.user@gmail.com', process.env.OWNER_PASSWORD ?? 'user@Template.123');
owner.useTenant((await owner.call('GET', '/tenants/mine'))[0].tenant.id);
const branchId = (await owner.call('GET', '/branches'))[0].id;
const code = `W${100 + Math.floor(Math.random() * 900)}`;
const shop = await prepare(owner, branchId, code);
const receipt = (n) => `${code}-${String(n).padStart(6, '0')}`;

const server = await serve();
const profile = mkdtempSync(join(tmpdir(), 'till-'));
const options = { headless: true, viewport: { width: 1280, height: 800 }, executablePath: process.env.CHROMIUM || undefined };
let browser = await chromium.launchPersistentContext(profile, options);
let page = browser.pages()[0];
const errors = [];

const useful = async () => {
  page.setDefaultTimeout(8_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.confirm = () => true;
    window.printed = [];
    window.print = () => {
      window.printed.push(document.getElementById('till-paper').shadowRoot.querySelector('.paper').innerText);
      setTimeout(() => window.dispatchEvent(new Event('afterprint')), 20);
    };
  });
};
const tap = (name, exact = false) => page.getByRole('button', { name, exact }).first().click();
const dialog = () => page.locator('[role=dialog]').last();
const signIn = async (name, pin) => {
  await tap(name);
  for (const digit of pin) await tap(digit, true);
};
const shows = (text, where = page) => where.getByText(text).first().waitFor();
const closeDialog = () => dialog().getByRole('button', { name: 'Close', exact: true }).click();
const payCash = async (amount) => {
  await tap('Pay', true);
  await page.getByLabel('Cash received').fill(amount);
  await tap('Take cash');
};
const approve = async () => {
  await dialog().locator('select').selectOption({ label: 'Kumari (manager)' });
  await page.getByLabel('Approver PIN').last().fill('1357');
  await tap('Approve', true);
};

try {
  await useful();
  await page.goto(TILL);
  await page.getByLabel('Pairing code').fill(shop.pairingCode);
  await tap('Pair this till');
  await shows('Who is signing in?');
  ok('pairs with a code from the portal', true);
  await signIn('Kumari', '1357');
  await shows('Hello, Kumari');
  ok('a manager signs in with a PIN', true);

  await tap('Till settings');
  await page.getByLabel('Receipts').selectOption('80');
  await shows('Saved');
  await tap('Connect a screen');
  const link = await page.getByTestId('display-link').innerText();
  const phone = await browser.newPage();
  await phone.goto(link);
  const customer = phone.getByTestId('customer-screen');
  await until('a phone opens the customer display with the link', async () => (await customer.innerText()).includes('DineFlow Demo Cafe'));
  await page.bringToFront();

  await tap('Shift', true);
  await page.getByLabel('Opening float').fill('5000');
  await tap('Open shift');
  await shows('Shift open');
  await closeDialog();
  await tap('Orders');
  await tap('Takeaway', true);
  await tap('Chicken Kottu');
  await until('the customer sees the order', async () => /Chicken Kottu[\s\S]*1,800\.00/.test(await customer.innerText()));
  await payCash('2000');
  await shows('Change LKR 200.00');
  await until('the customer sees the change', async () => /Your change[\s\S]*200\.00/.test(await customer.innerText()));
  ok('the receipt prints with the change', (await page.evaluate(() => window.printed.at(-1))).includes('Change200.00'));
  await tap('Next order');

  await tap('Tables', true);
  await page.getByLabel('Table T1, free').click();
  await dialog().getByRole('button', { name: '2', exact: true }).click();
  await tap('Rice and Curry');
  await shows(receipt(2));
  await tap('Send to kitchen');
  await until('the kitchen screen gets the table’s ticket', async () => (await device(shop.kitchen, 'GET', '/kitchen-screen/tickets')).some((t) => t.receiptNo === receipt(2) && t.tableLabel === 'T1'));

  const menu = (await device(shop.waiter, 'GET', '/ordering-device')).menu;
  await device(shop.waiter, 'POST', '/ordering-device/orders', { channel: 'DINE_IN', tableLabel: 'T2', staffId: shop.staff.Saman.id, pin: '4826', clientRef: `test-${Date.now()}`, lines: [{ productId: menu.products[0].id, quantity: 2 }] });
  await page.getByRole('button', { name: /new order/ }).click({ timeout: 40_000 });
  await tap('Take and send to kitchen');
  await until('a waiter’s order from table T2 is taken and shows as open', async () => page.getByRole('button', { name: receipt(3) }).isVisible());
  await closeDialog();

  await tap(receipt(3));
  await page.getByLabel('Reason').fill('Guest left');
  await tap('Void order');
  await approve().catch(() => undefined); // a manager may not be asked
  await shows('voided');
  ok('an order is voided', true);
  await tap('Paid', true);
  await tap(receipt(1));
  await page.getByLabel('Reason').fill('Wrong dish');
  await tap('Refund');
  if (await page.getByLabel('Approver PIN').count()) await approve();
  await shows('refunded');
  ok('a sale is refunded', true);

  // No server at all: the page opens, a PIN signs in, and a sale is kept.
  await browser.route((url) => url.port === '4010', (route) => route.abort());
  await new Promise((r) => server.close(r) || server.closeAllConnections());
  await page.reload();
  await shows('Who is signing in?');
  await signIn('Nimal', '1111');
  await shows('Wrong PIN');
  await signIn('Nimal', '2580');
  await shows('Hello, Nimal');
  ok('opens and signs in with no internet, and refuses a wrong PIN', true);
  await tap('Takeaway', true);
  await tap('Chicken Burger');
  await shows(receipt(4));

  // The tablet dies in the middle of the order.
  await browser.close();
  browser = await chromium.launchPersistentContext(profile, options);
  await browser.route((url) => url.port === '4010', (route) => route.abort());
  page = browser.pages()[0];
  await useful();
  await page.goto(TILL);
  await signIn('Nimal', '2580');
  await tap(receipt(4));
  await payCash('1200');
  await shows(`Paid ${receipt(4)}`);
  ok('an open order survives a restart and is paid with no internet', true);
  await tap('Next order');
  await shows('waiting to upload');

  await browser.unroute((url) => url.port === '4010').catch(() => undefined);
  await browser.unrouteAll();
  await tap('Connect now');
  await shows('All orders uploaded');
  await until('the sale reaches the cloud', async () => {
    const orders = await owner.call('GET', `/branches/${branchId}/orders?date=${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())}`);
    return JSON.stringify(orders).includes(receipt(4));
  });

  await tap('Takeaway', true);
  // Two very quick taps with no order on screen: one bill, not two.
  await page.evaluate(() => {
    for (const name of ['Chicken Kottu', 'Chicken Burger']) [...document.querySelectorAll('button')].find((b) => b.textContent.includes(name) && b.textContent.includes('LKR')).click();
  });
  await shows(receipt(5));
  await page.getByRole('button', { name: 'Split bill' }).waitFor();
  await tap('Split bill');
  await tap('More Chicken Burger on the new bill');
  await tap('Make new bill');
  await shows(receipt(6));
  await tap('Join bills');
  await dialog().getByRole('button', { name: new RegExp(receipt(6)) }).click();
  await dialog().getByRole('button', { name: 'Join bills' }).click();
  await payCash('3000');
  await shows(`Paid ${receipt(5)}`);
  ok('a bill is split, joined again and paid in full', true);
  await tap('Next order');

  await serve();
  const second = await browser.newPage();
  await second.goto(TILL);
  await shows('The till is already open', second);
  ok('a second tab cannot open the till', true);
  await second.close();

  await page.bringToFront();
  await tap('Shift', true);
  await shows('LKR 9,200.00'); // 5,000 float + 1,800 - 1,800 + 1,200 + 3,000
  await page.getByLabel('Amount').fill('9200');
  await tap('Close shift with this cash count');
  await shows('Shift closed');
  ok('the shift closes on the counted cash', true);
  assert.deepEqual(errors, []);
  console.log(`\nAll ${checks} checks passed.`);
} catch (error) {
  await page.screenshot({ path: join(tmpdir(), 'till-failed.png') }).catch(() => undefined);
  console.error(`\nFAILED: ${error.message}\nScreenshot: ${join(tmpdir(), 'till-failed.png')}`);
  process.exitCode = 1;
}
await browser.close();
rmSync(profile, { recursive: true, force: true });
process.exit();
