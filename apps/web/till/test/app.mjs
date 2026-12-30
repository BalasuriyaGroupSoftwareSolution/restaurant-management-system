/**
 * The website till inside the Android till app: the same page, with a
 * stand-in for the app's side (apps/till-android, Bridge.java) that opens
 * real network connections. Checks printing, kitchen stations, screens on
 * the shop Wi-Fi with no internet, and waiter orders. Set up like browser.mjs:
 *
 *   pnpm --filter @dineflow/web test:till:app
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { device, login, prepare } from './cloud.mjs';
import { serve } from './serve.mjs';

let checks = 0;
const ok = (what, value) => {
  assert.ok(value, what);
  console.log(`ok ${++checks} ${what}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 20_000) => {
  let problem = '';
  for (const end = Date.now() + ms; Date.now() < end; await wait(200)) if (await test().catch((e) => void (problem = e.message))) return ok(what, true);
  assert.fail(`${what} ${problem}`);
};

/** A thermal printer that keeps what it is sent. */
async function printer() {
  const jobs = [];
  const sockets = new Set();
  const server = createServer((s) => {
    const chunks = [];
    sockets.add(s);
    s.on('data', (c) => chunks.push(c));
    s.on('end', () => {
      jobs.push(Buffer.concat(chunks));
      s.end();
    });
    s.on('error', () => undefined);
  });
  const listen = (port) => new Promise((r) => server.listen(port, '127.0.0.1', r));
  await listen(0);
  const port = server.address().port;
  return { jobs, port, text: () => jobs.map((j) => j.toString('latin1')), off: () => new Promise((r) => server.close(r)), on: () => listen(port) };
}

const receipts = await printer();
const kitchen = await printer();
const bar = await printer();
const usb = [];

/** The app's side of the bridge. */
let hub = null;
const answers = new Map();
let nextRequest = 1;
const APP = {
  info: () => ({ app: 'android', version: '0.1.0', model: 'Test tablet', secondScreen: false }),
  locked: () => false,
  printers: () => [{ id: 'usb:0416:5011:1', name: 'POS58' }],
  'find-network-printers': () => [`127.0.0.1:${receipts.port}`],
  'print-network': ({ host, port, data }) =>
    new Promise((resolve, reject) => {
      const s = connect(port, host, () => s.end(Buffer.from(data, 'base64')));
      s.on('error', () => reject(new Error('no answer')));
      s.on('close', () => resolve(null));
      s.resume();
    }),
  'print-device': ({ id, data }) => void usb.push({ id, bytes: Buffer.from(data, 'base64') }),
  'lan-addresses': () => ['127.0.0.1'],
  'hub-start': async ({ port }) => {
    hub = createHttp(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const id = `r${nextRequest++}`;
      const answer = new Promise((r) => answers.set(id, r));
      const request = { id, method: req.method, url: req.url, ip: req.socket.remoteAddress, authorization: req.headers.authorization ?? '', body: Buffer.concat(chunks).toString() };
      await page.evaluate((r) => window.dineflowDevice.onmessage?.({ data: JSON.stringify({ event: { type: 'hub-request', request: r } }) }), request);
      const a = await answer;
      res.writeHead(a.status, a.headers).end(a.body);
    });
    await new Promise((resolve, reject) => hub.once('error', reject).listen(port, '127.0.0.1', resolve));
    return ['127.0.0.1'];
  },
  'hub-stop': () => void hub?.close(),
  'hub-answer': (a) => void answers.get(a.request)?.(a),
};

const owner = await login(process.env.OWNER_EMAIL ?? 'dineflow.user@gmail.com', process.env.OWNER_PASSWORD ?? 'user@Template.123');
owner.useTenant((await owner.call('GET', '/tenants/mine'))[0].tenant.id);
const branchId = (await owner.call('GET', '/branches'))[0].id;
const code = `A${100 + Math.floor(Math.random() * 900)}`;
const shop = await prepare(owner, branchId, code);

const server = await serve();
const profile = mkdtempSync(join(tmpdir(), 'till-app-'));
const browser = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 800 }, executablePath: process.env.CHROMIUM || undefined });
const page = browser.pages()[0];
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
browser.setDefaultTimeout(8_000);
await page.exposeFunction('appSide', async (message) => {
  const { id, call, args } = JSON.parse(message);
  try {
    if (!APP[call]) throw new Error(`No ${call}`);
    return JSON.stringify({ id, value: (await APP[call](args)) ?? null });
  } catch (e) {
    return JSON.stringify({ id, error: e.message });
  }
});
await page.addInitScript(() => {
  window.confirm = () => true;
  window.print = () => window.badPrints++;
  window.badPrints = 0;
  window.dineflowDevice = { onmessage: null, postMessage: (m) => void window.appSide(m).then((data) => window.dineflowDevice.onmessage?.({ data })) };
});

const tap = (name, exact = false) => page.getByRole('button', { name, exact }).first().click();
const shows = (text, where = page) => where.getByText(text).first().waitFor();
const typePrinter = async (place, port) => {
  await page.getByLabel(`${place} printer`, { exact: true }).selectOption('network');
  await page.getByLabel(`${place} printer address`).fill(`127.0.0.1:${port}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await shows(`${place}: saved`);
};

try {
  await page.goto('http://localhost:4000/till/');
  await page.getByLabel('Pairing code').fill(shop.pairingCode);
  await tap('Pair this till');
  await shows('Who is signing in?');
  await tap('Kumari');
  for (const digit of '1357') await tap(digit, true);
  await shows('Hello, Kumari');
  await tap('Till settings');

  // Printers.
  await tap('Find printers');
  await shows('Found 2 printers');
  await page.getByLabel('Receipts printer', { exact: true }).selectOption(`net:127.0.0.1:${receipts.port}`);
  await shows('Receipts: saved');
  await page.getByTestId('printer-receipt').getByRole('button', { name: 'Print test' }).click();
  await until('a test page reaches the receipt printer it found', async () => receipts.text().at(-1).includes('Printer test'));
  await typePrinter('Kitchen', kitchen.port);
  const station = page.locator('[data-testid^=printer-]').nth(2);
  const stationCode = (await station.count()) ? (await station.getAttribute('data-testid')).slice('printer-'.length) : null;
  if (stationCode) {
    const label = (await station.locator('select').first().getAttribute('aria-label')).replace(/ printer$/, '');
    await typePrinter(label, bar.port);
    await station.getByRole('button', { name: 'Print test' }).click();
    await until(`the ${label} station has its own printer`, async () => bar.text().at(-1).includes(`Printer test: ${stationCode}`));
  }

  // Screens on the shop Wi-Fi.
  await page.getByLabel('Screens on Wi-Fi').click();
  await shows('/kds');
  const base = 'http://127.0.0.1:7420';
  let lastCode = '';
  const pairScreen = async (path) => {
    await tap('Show code');
    const shown = page.getByTestId('hub-code');
    await until('the till shows a code', async () => /^\d{6}$/.test(await shown.innerText()) && (await shown.innerText()) !== lastCode);
    lastCode = await shown.innerText();
    const screen = await browser.newPage();
    await screen.goto(base + path);
    await screen.locator('#code').fill(lastCode);
    await screen.locator('#go').click();
    await screen.locator('#pair').waitFor({ state: 'hidden' }).catch(async () => assert.fail(`not paired: ${await screen.locator('#pairmsg').innerText()}`));
    await page.bringToFront();
    return screen;
  };
  const cook = await pairScreen('/kds');
  const customer = await pairScreen('/customer');
  await until('the customer display on Wi-Fi welcomes the customer', async () => (await customer.locator('#show').innerText()).includes('DineFlow Demo Cafe'));

  await tap('Shift', true);
  await page.getByLabel('Opening float').fill('5000');
  await tap('Open shift');
  await shows('Shift open');
  await page.locator('[role=dialog]').last().getByRole('button', { name: 'Close', exact: true }).click();

  // A sale with no internet: only the shop network is there.
  const cloud = /localhost:4010/;
  await page.route(cloud, (r) => r.abort());
  await tap('Orders');
  await tap('Takeaway', true);
  await tap('Chicken Kottu');
  await until('with no internet, the customer still sees the order', async () => /Chicken Kottu[\s\S]*1,800\.00/.test(await customer.locator('#show').innerText()));
  await tap('Send to kitchen');
  await until('with no internet, the ticket prints in the kitchen', async () => kitchen.text().some((t) => t.includes('1 x Chicken Kottu')));
  await until('with no internet, the ticket shows on the kitchen screen', async () => (await cook.locator('#tickets').innerText()).includes('Chicken Kottu'));
  await cook.getByRole('button', { name: 'Start' }).click();
  await until('the cook moves the ticket on', async () => (await cook.locator('#tickets').innerText()).toLowerCase().includes('preparing'));
  if (process.env.SHOTS) {
    await customer.screenshot({ path: `${process.env.SHOTS}/wifi-customer.png` });
    await cook.screenshot({ path: `${process.env.SHOTS}/wifi-kitchen.png` });
  }
  await tap(`${code}-000001`);
  await tap('Pay', true);
  await page.getByLabel('Cash received').fill('2000');
  await tap('Take cash');
  await shows('Change LKR 200.00');
  await until('the receipt prints straight away and the drawer opens', async () => receipts.text().at(-1).includes('Chicken Kottu') && receipts.jobs.at(-1).subarray(-5).toString('hex') === '1b700019fa');
  await until('the customer sees the change', async () => /Your change[\s\S]*200\.00/.test(await customer.locator('#show').innerText()));
  await tap('Next order');
  await page.unroute(cloud);

  // The kitchen printer is off for a while.
  const before = kitchen.jobs.length;
  await kitchen.off();
  await tap('Takeaway', true);
  await tap('Chicken Kottu');
  await tap('Send to kitchen');
  await shows('It prints by itself when the printer answers');
  await kitchen.on();
  await until('a ticket prints by itself when the printer is back, once', async () => kitchen.jobs.length === before + 1, 25_000);

  // Waiter orders: straight to the kitchen, onto the table's bill.
  await until('the till is back online', async () => (await page.getByTestId('incoming-button').innerText()).includes('No new'), 30_000);
  await tap('No new online orders');
  await page.getByLabel(/Send waiters. orders/).click();
  await page.locator('[role=dialog]').last().getByRole('button', { name: 'Close', exact: true }).click();
  const menu = (await device(shop.waiter, 'GET', '/ordering-device')).menu;
  const order = (n, tableLabel = 'T2', note = null) => device(shop.waiter, 'POST', '/ordering-device/orders', { channel: 'DINE_IN', tableLabel, staffId: shop.staff.Saman.id, pin: '4826', clientRef: `app-${n}-${Date.now()}`, lines: [{ productId: menu.products.find((p) => p.name === 'Chicken Kottu').id, quantity: n, note }] });
  const waiterTickets = () => kitchen.text().filter((t) => t.includes('TABLE T2'));
  await order(2);
  await until('a waiter’s order prints in the kitchen with nobody touching the till', async () => waiterTickets().length === 1 && waiterTickets()[0].includes('2 x Chicken Kottu'), 25_000);
  await order(3);
  await until('the table’s next order prints on its own', async () => waiterTickets().length === 2 && waiterTickets()[1].includes('3 x Chicken Kottu') && !waiterTickets()[1].includes('2 x'), 25_000);
  await until('and is on the same bill', async () => /T2/.test(await page.locator('main').innerText()) && (await page.evaluate(async () => (await window.dineflow.orders.listOpen()).filter((o) => o.tableLabel === 'T2').map((o) => o.lineCount))).join() === '2');

  // The printer has no Sinhala or Tamil letters, so such a ticket goes as a picture.
  await order(1, 'T3', 'මිරිස් අඩුවෙන් / காரம் குறைவாக');
  const picture = () => kitchen.jobs.find((j) => j.includes(Buffer.from([0x1d, 0x76, 0x30, 0, 72, 0])));
  await until('a ticket with Sinhala and Tamil prints as a picture', async () => picture()?.length > 5_000, 25_000);
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/ticket.bin`, picture());

  // The kitchen runs out of something.
  await tap('Orders', true);
  await tap('Sold out', true);
  await page.getByLabel('Find an item').fill('kottu');
  await tap('Chicken Kottu: sold out', true);
  await page.getByRole('button', { name: 'Chicken Kottu: back on sale', exact: true }).waitFor();
  const menuHas = async () => (await owner.call('GET', `/branches/${branchId}/menu`)).products.some((p) => p.name === 'Chicken Kottu');
  ok('a sold out item leaves the whole branch', !(await menuHas()));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sold-out.png` });
  await tap('Chicken Kottu: back on sale', true);
  await page.getByRole('button', { name: 'Chicken Kottu: sold out', exact: true }).waitFor();
  ok('and comes back on sale', await menuHas());
  await page.locator('[role=dialog]').last().getByRole('button', { name: 'Close', exact: true }).click();

  // A printer plugged into the tablet.
  await tap('Till settings');
  await page.getByLabel('Receipts printer', { exact: true }).selectOption('usb:0416:5011:1');
  await shows('Receipts: saved');
  await page.getByTestId('printer-receipt').getByRole('button', { name: 'Print test' }).click();
  await until('a USB printer of the tablet prints too', async () => usb.at(-1)?.id === 'usb:0416:5011:1' && usb.at(-1).bytes.includes('Printer test'));
  if (process.env.SHOTS) {
    await page.getByTestId('app-printing').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/app-settings.png` });
  }

  // After a restart of the app everything is still set.
  await page.reload();
  await shows('Who is signing in?');
  await until('after a restart the kitchen screen reconnects by itself', async () => (await cook.locator('#state').innerText()).startsWith('Updated') && (await cook.locator('#tickets').innerText()).includes('Chicken Kottu'));
  ok('the print window never opens', (await page.evaluate(() => window.badPrints)) === 0);
  assert.deepEqual(errors, []);
  console.log(`All ${checks} checks passed`);
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'till-app-failed.png') }).catch(() => undefined);
  throw e;
} finally {
  hub?.closeAllConnections?.();
  hub?.close();
  await browser.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode ?? 0), 200);
}
