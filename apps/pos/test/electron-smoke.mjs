// Starts the real Electron app against a fake DineFlow Cloud and walks through
// pairing, PIN sign-in, a wrong-PIN count, the security settings, and a backup.
// Run: pnpm --filter @dineflow/pos test:smoke   (after `pnpm build`)
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';
import { _electron as electron } from '@playwright/test';

const require = createRequire(import.meta.url);
const executablePath = require('electron');

const PAIRED = {
  terminalId: 'term00000001',
  tenantId: 'tenant000001',
  branchId: 'branch000001',
  terminalCode: 'T1',
  deviceSecret: 's3cret',
};
const snapshot = {
  branchId: PAIRED.branchId,
  staff: [
    {
      id: 'staff0000001',
      displayName: 'Nimal',
      role: 'CASHIER',
      pinHash: bcrypt.hashSync('2580', 4),
      pinUpdatedAt: null,
    },
    {
      id: 'staff0000002',
      displayName: 'Kumari',
      role: 'MANAGER',
      pinHash: bcrypt.hashSync('1357', 4),
      pinUpdatedAt: null,
    },
  ],
  roles: [
    {
      role: 'CASHIER',
      permissions: ['order.take', 'shift.open_close', 'payment.take'],
      maxDiscountPercent: 10,
      version: 0,
    },
    {
      role: 'MANAGER',
      permissions: ['order.take', 'shift.open_close', 'payment.take', 'settings.manage', 'discount.apply'],
      maxDiscountPercent: 100,
      version: 0,
    },
  ],
  generatedAt: new Date().toISOString(),
};

// Menu photos: two items have one (a sample photo from the API's seed), the rest show coloured tiles.
const PHOTO = readFileSync(new URL('../../api/src/seed/menu-images/fried-rice.jpg', import.meta.url));
const photoPath = (n) => `/menu-images/${PAIRED.tenantId}/0b7c6c4e-1f6e-4c39-9d2f-6a1d1c1b2a3${n}.jpg`;
const photoRequests = [];

const product = (id, name, priceMinor, sortOrder, imagePath = null) => ({
  entity: 'product',
  row: {
    id,
    categoryId: 'cat-rice',
    name,
    description: null,
    sku: null,
    barcode: null,
    taxCategory: 'STANDARD',
    priceMode: 'INCLUSIVE',
    unitCode: 'PLATE',
    priceMinor,
    sortOrder,
    kitchenStation: null,
    imagePath,
    archivedAt: null,
    modifierGroupIds: [],
  },
});
// The cloud's change log; the cursor is how many entries the till has seen.
const menuLog = [
  {
    entity: 'menu_category',
    row: {
      id: 'cat-rice',
      name: 'Rice',
      sortOrder: 0,
      color: null,
      archivedAt: null,
    },
  },
  product('p-fried-rice', 'Fried rice', 120000, 0, photoPath(1)),
  product('p-biryani', 'Biryani', 180000, 1, photoPath(2)),
  // Types and portions: each combination is its own variant with a full price.
  {
    entity: 'product',
    row: {
      ...product('p-kottu', 'Kottu', 90000, 2).row,
      option1Name: 'Type',
      option2Name: 'Portion',
    },
  },
  ...[
    ['Chicken', '1 portion', 120000],
    ['Chicken', '2 portions', 230000],
    ['Chicken', '4 portions', 440000],
    ['Egg', '1 portion', 90000],
    ['Egg', '2 portions', 170000],
    ['Egg', '4 portions', 330000],
  ].map(([option1, option2, priceMinor], sortOrder) => ({
    entity: 'product_variant',
    row: {
      id: `v-kottu-${sortOrder}`,
      productId: 'p-kottu',
      name: `${option1} · ${option2}`,
      priceMinor,
      sortOrder,
      option1,
      option2,
      archivedAt: null,
    },
  })),
];

// The cloud's copy of each order the till uploaded (highest version wins), and the event keys it has seen.
const cloudOrders = new Map();
const seenKeys = new Set();
let cloudDown = false;
/** Approved promotions the fake cloud sends (customer intelligence, Stage 7), and how often the till asked. */
let promotions = [];
let promotionPulls = 0;
/** Loyalty programme, unique coupon codes and the cloud's customers (Stage 10). */
let loyalty = null;
let coupons = {};
const cloudCustomers = new Map();
let customerPulls = 0;
/** The customer routes answer only from the loyalty steps on; earlier steps check saving a customer offline. */
let customersOnline = false;

const cloud = createServer(async (req, res) => {
  if (cloudDown) return req.socket.destroy();
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.url === '/terminals/pair') return send(200, PAIRED);
  // Menu photos are public, like the real cloud's.
  if (req.url.startsWith('/menu-images/')) {
    photoRequests.push(req.url);
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    return res.end(PHOTO);
  }
  if (req.headers.authorization !== `Device ${PAIRED.terminalId}.${PAIRED.deviceSecret}`) return send(401, { message: 'no' });
  if (req.url === '/terminals/me/staff') return send(200, snapshot);
  if (req.url === '/sync/push') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { events } = JSON.parse(raw);
    const results = events.map((e) => {
      if (seenKeys.has(e.idempotencyKey)) return { idempotencyKey: e.idempotencyKey, status: 'DUPLICATE' };
      seenKeys.add(e.idempotencyKey);
      if (!e.type.startsWith('order.')) return { idempotencyKey: e.idempotencyKey, status: 'APPLIED' }; // shifts: not checked here
      if ((cloudOrders.get(e.aggregateId)?.version ?? 0) >= e.payload.version) return { idempotencyKey: e.idempotencyKey, status: 'STALE' };
      cloudOrders.set(e.aggregateId, e.payload);
      return { idempotencyKey: e.idempotencyKey, status: 'APPLIED' };
    });
    return send(200, { results, serverTime: new Date().toISOString() });
  }
  if (req.url === '/sync/state') {
    const seqs = [...cloudOrders.values()].map((o) => Number(o.receiptNo.split('-')[1]));
    return send(200, { lastReceiptSeq: Math.max(0, ...seqs) });
  }
  if (req.url.startsWith('/sync/documents')) {
    // Stage 10: like the real cloud, a paid order with an invoice request gets a tax invoice.
    const o = cloudOrders.get(new URL(req.url, 'http://x').searchParams.get('posOrderId'));
    if (!o?.invoiceRequest) return send(200, { request: null, documents: [] });
    if (o.status !== 'PAID')
      return send(200, {
        request: { status: 'WAITING', problem: null },
        documents: [],
      });
    const r = o.invoiceRequest;
    const doc = {
      id: `doc-${o.id.slice(-8)}`,
      type: 'TAX_INVOICE',
      documentNumber: '26DEC_BR1_00001',
      title: 'TAX INVOICE',
      notices: [],
      issueDate: '12/04/2026',
      supplyDate: '12/04/2026',
      issuedAt: new Date().toISOString(),
      supplier: {
        tin: '123456789',
        name: 'Lanka Bites (Pvt) Ltd',
        address: '12 Galle Road, Colombo 3',
      },
      buyer: { tin: r.buyerTin, name: r.buyerName, address: r.buyerAddress },
      lines: o.lines
        .filter((l) => !l.voidedAt)
        .map((l) => ({
          description: l.name,
          quantity: l.quantity,
          unitCode: l.unitCode,
          netMinor: l.totalMinor - l.taxMinor,
          taxMinor: l.taxMinor,
          totalMinor: l.totalMinor,
          rateBasisPoints: 1800,
          taxCategory: l.taxCategory,
        })),
      otherLines: [],
      breakdown: [{ rateBasisPoints: 1800, netMinor: o.netMinor, taxMinor: o.taxMinor }],
      netMinor: o.netMinor,
      taxMinor: o.taxMinor,
      totalMinor: o.totalMinor,
      currencyCode: 'LKR',
      receiptNo: o.receiptNo,
      relatesToNumber: null,
      reason: null,
      filingStatus: 'ACCEPTED',
      packVersion: o.packVersion,
    };
    return send(200, {
      request: { status: 'ISSUED', problem: null },
      documents: [doc],
    });
  }
  if (req.url === '/sync/promotions') {
    promotionPulls++;
    return send(200, { promotions, usage: {}, coupons, loyalty, serverTime: new Date().toISOString() });
  }
  if (customersOnline && req.url === '/sync/customers' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw);
    const phoneNormalized = String(input.phone).replace(/\D/g, '');
    const old = cloudCustomers.get(phoneNormalized);
    const record = {
      id: old?.id ?? `cust${phoneNormalized.slice(-8)}`,
      code: old?.code ?? null,
      name: input.name,
      phone: input.phone,
      phoneNormalized,
      deliveryAddress: input.deliveryAddress ?? null,
      email: input.email ?? null,
      marketingConsent: !!input.marketingConsent,
      status: 'ACTIVE',
      updatedAt: new Date().toISOString(),
      paidOrders: 0,
      segments: [],
      loyaltyPoints: old?.loyaltyPoints ?? null,
      loyaltyTier: null,
    };
    cloudCustomers.set(phoneNormalized, record);
    return send(200, record);
  }
  if (customersOnline && (req.url === '/sync/customers' || req.url.startsWith('/sync/customers?'))) {
    customerPulls++;
    const since = new URL(req.url, 'http://x').searchParams.get('since');
    return send(200, [...cloudCustomers.values()].filter((c) => !since || c.updatedAt > since));
  }
  if (req.url === '/terminals/me') return send(200, { id: PAIRED.terminalId, status: 'ACTIVE' });
  if (req.url.startsWith('/sync/pull')) {
    const from = Number(new URL(req.url, 'http://x').searchParams.get('cursor') ?? '0');
    return send(200, {
      changes: menuLog.slice(from),
      cursor: String(menuLog.length),
      hasMore: false,
      settings: {
        currencyCode: 'LKR',
        countryCode: 'LK',
        timeZone: 'Asia/Colombo',
        taxPackVersion: 'lk-2026.12.1',
        receiptHeader: {
          businessName: 'Lanka Bites',
          branchName: 'Colombo 3',
          address: '12 Galle Road, Colombo 3',
          phone: '011 234 5678',
        },
      },
      serverTime: new Date().toISOString(),
    });
  }
  send(404, {});
});
await new Promise((r) => cloud.listen(0, '127.0.0.1', r));
const apiUrl = `http://127.0.0.1:${cloud.address().port}`;

// A network receipt printer (raw TCP, like port 9100 on a real one).
const printed = [];
const printer = createTcpServer((socket) => {
  const chunks = [];
  socket.on('data', (c) => chunks.push(c));
  socket.on('end', () => printed.push(Buffer.concat(chunks).toString('latin1')));
});
await new Promise((r) => printer.listen(0, '127.0.0.1', r));

const userData = mkdtempSync(join(tmpdir(), 'dineflow-smoke-'));
const args = ['.'];
if (process.platform === 'linux' && process.getuid?.() === 0) args.unshift('--no-sandbox');

let app = await electron.launch({
  executablePath,
  args,
  env: { ...process.env, DINEFLOW_USER_DATA: userData },
});
// Waits (up to 10 s) until get() returns something: a slow CI machine prints later than a fast one.
const waitFor = async (get, ms = 10_000) => {
  const until = Date.now() + ms;
  while (!get() && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  return get();
};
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
  check(exposure.bridge === 'attendance,backupNow,checkIn,customerDisplay,customers,getMenu,getState,giftVouchers,hub,incoming,kitchen,listBackups,listStaff,orders,pair,payments,printer,pullMenu,restoreBackup,shifts,signIn,signOut,soldOut,updates', 'Only the POS bridge is exposed');
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
      sandbox: p.sandbox,
      webSecurity: p.webSecurity,
    };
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

  await page.getByRole('button', { name: /Nimal/ }).first().click();
  for (const k of '0000') await page.getByRole('button', { name: k, exact: true }).click();
  await page.getByText('Wrong PIN. 4 tries left.').waitFor();
  check(true, 'Wrong PIN counted');
  for (const k of '2580') await page.getByRole('button', { name: k, exact: true }).click();
  await page.getByText('Hello, Nimal').waitFor();
  await page.getByText('Ready to sell').waitFor();
  check(true, 'PIN sign-in works; till may sell');

  await page.getByText('LKR 1,800.00').waitFor();
  check(true, 'Menu downloaded and shown from the local database');

  // A price change in the cloud reaches the till within a minute, with nobody touching it.
  const changedAt = Date.now();
  menuLog.push(product('p-biryani', 'Biryani', 195000, 1, photoPath(2)));
  await page.getByText('LKR 1,950.00').waitFor({ timeout: 60_000 });
  check(true, `Price change reached the till in ${Math.round((Date.now() - changedAt) / 1000)} s (limit 60 s)`);

  // Photos are downloaded once by the main process, kept on this PC and shown on the tiles.
  const photoShown = (p) =>
    p.waitForFunction(() => [...document.querySelectorAll('[data-testid="menu-item"] img')].filter((i) => i.complete && i.naturalWidth > 0).length === 2, null, { timeout: 30_000 });
  await photoShown(page);
  check(photoRequests.length === 2, `Menu photos downloaded once each and shown on the tiles (${photoRequests.length} downloads)`);

  await page.getByRole('button', { name: 'Back up now' }).click();
  await page.getByText('Backup made').waitFor();
  check(true, 'Backup made from the screen');

  // Take an order on the screen.
  // No "start order" step: the first item starts a walk-in takeaway order.
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByTestId('menu-item').filter({ hasText: 'Biryani' }).click();
  await page.getByTestId('cart-receipt').getByText('T1-000001').waitFor();
  await page.getByTestId('cart-who').getByText('Walk-in').waitFor();
  check(true, 'Tapping an item started a walk-in order');
  // The quick entry box: type part of the name and press Enter.
  await page.getByLabel('Quick entry').fill('bir');
  await page.getByLabel('Quick entry').press('Enter');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await page.getByLabel('Customer name').fill('Saman');
  await page.getByLabel('Phone (optional)').fill('0771234567');
  await page.getByRole('button', { name: 'Register / update customer' }).click();
  await page.getByText('Saved on this till; will sync when online.').waitFor();
  await page.getByRole('button', { name: 'Save details' }).click();
  await page.getByTestId('cart-who').getByText('Saman').waitFor();
  await page.getByTestId('cart-total').getByText('LKR 3,900.00').waitFor();
  check(true, 'Order taken on the screen: 2 x Biryani = LKR 3,900.00');
  await page.getByLabel('Discount percent').fill('50');
  await page.getByRole('button', { name: 'Apply discount' }).click();
  await page.getByRole('dialog', { name: /Approval needed/ }).waitFor();
  check(true, 'A 50% discount by a cashier asks for approval');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Send to kitchen' }).click();
  await page.getByText('sent to kitchen').waitFor();
  check(true, 'Order sent to the kitchen');
  const sentAt = Date.now();
  const first = () => [...cloudOrders.values()][0];
  while (first()?.status !== 'SENT_TO_KITCHEN' && Date.now() - sentAt < 30_000) await new Promise((r) => setTimeout(r, 250));
  check(first()?.status === 'SENT_TO_KITCHEN', `The order reached the cloud, as sent to the kitchen, in ${Math.round((Date.now() - sentAt) / 1000)} s`);

  // The kitchen screen shows the ticket; the cook moves it on.
  await page.getByRole('button', { name: 'Kitchen', exact: true }).click();
  const ticket = page.getByTestId('kitchen-ticket').first();
  await ticket.getByText('1 × Biryani').first().waitFor();
  check(true, 'Kitchen screen shows the ticket with the Biryani');
  await ticket.getByRole('button', { name: 'Start' }).click();
  await ticket.getByRole('button', { name: 'Ready' }).waitFor();
  check(true, 'Cook started the ticket');
  // The same screen on a second monitor, in its own window.
  // Start listening before the click: on a fast PC the window opens before a later listener would.
  const kitchenOpened = app.waitForEvent('window', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Open on another screen' }).click();
  const kitchenWindow = await kitchenOpened;
  await kitchenWindow.getByTestId('kitchen-ticket').getByText('1 × Biryani').first().waitFor();
  check(true, 'Kitchen window on a second screen shows the same ticket');
  await kitchenWindow.getByRole('button', { name: 'Ready' }).click();
  await kitchenWindow.getByRole('button', { name: 'Served' }).waitFor();
  await kitchenWindow.close();
  await page.getByRole('button', { name: 'Orders', exact: true }).click();

  // A manager sets the receipt printer (through the bridge, as the settings screen does).
  const printerSet = await page.evaluate(async (port) => {
    await window.dineflow.signIn('staff0000002', '1357');
    const r = await window.dineflow.printer.set({
      type: 'NETWORK',
      host: '127.0.0.1',
      port,
      columns: 48,
    });
    await window.dineflow.signIn('staff0000001', '2580');
    return r.ok;
  }, printer.address().port);
  check(printerSet, 'Manager set a network receipt printer');

  // Open a shift, then take cash for the order.
  await page.getByRole('button', { name: 'Shift' }).click();
  await page.getByLabel('Opening float').fill('5000');
  await page.getByRole('button', { name: 'Open shift' }).click();
  await page.getByRole('heading', { name: 'Shift open' }).waitFor();
  await page.getByRole('dialog', { name: 'Shift' }).getByRole('button', { name: 'Close', exact: true }).click();
  check(true, 'Shift opened with a LKR 5,000.00 float');
  await page.getByTestId('open-order').filter({ hasText: 'T1-000001' }).click();
  // The customer display, in its preview window (a build machine has one monitor).
  const customerOpened = app.waitForEvent('window', { timeout: 60_000 });
  await page.evaluate(() => window.dineflow.customerDisplay.preview());
  const customer = await customerOpened;
  const customerShows = (kind, text) => customer.locator(`[data-kind="${kind}"]`).getByText(text).first().waitFor();
  await customerShows('ORDER', 'Biryani');
  await customer.getByTestId('customer-amount').getByText('3,900.00').waitFor();
  const customerCan = await customer.evaluate(() => ({ till: typeof window.dineflow, api: Object.keys(window.dineflowCustomer).sort().join(','), text: document.body.innerText }));
  check(customerCan.till === 'undefined' && customerCan.api === 'getView,onView', 'Customer display shows the order and cannot call the till');
  check(!customerCan.text.includes('Saman'), 'Customer display does not show the customer’s name');
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await page.getByTestId('due').getByText('LKR 3,900.00').waitFor();
  await customerShows('PAYING', 'To pay');
  // Stage 10: the customer asks for a VAT tax invoice. The till checks the TIN and saves the request with the order.
  await page.getByRole('button', { name: 'Tax invoice', exact: true }).click();
  await page.getByLabel('Customer TIN').fill('12345');
  await page.getByLabel('Invoice name').fill('Lanka Traders (Pvt) Ltd');
  await page.getByLabel('Invoice address').fill('10 Galle Road, Colombo 3');
  await page.getByRole('button', { name: 'Save invoice details' }).click();
  await page.getByText('A Sri Lankan TIN is 9 digits').waitFor();
  await page.getByLabel('Customer TIN').fill('987654321');
  await page.getByRole('button', { name: 'Save invoice details' }).click();
  await page.getByTestId('invoice-request').getByText('TIN 987654321').waitFor();
  check(true, 'Tax invoice request: a wrong TIN is refused, the details are saved with the order');
  await page.getByLabel('Cash received').fill('5000');
  await page.getByRole('button', { name: 'Take cash' }).click();
  await page.getByTestId('change').getByText('LKR 1,100.00').waitFor();
  check(true, 'Cash payment: change LKR 1,100.00 shown');
  await customerShows('PAID', 'Thank you!');
  await customer.getByTestId('customer-amount').getByText('1,100.00').waitFor();
  check(true, 'Customer display shows the change and thanks the customer');
  await page.getByTestId('invoice-status').getByText('Tax invoice 26DEC_BR1_00001 issued by DineFlow Cloud').waitFor();
  const invoice = (await waitFor(() => printed[0])) ?? '';
  check(invoice.includes('TAX INVOICE') && invoice.includes('26DEC_BR1_00001') && invoice.includes('TIN 987654321'), 'The tax invoice the cloud issued was printed instead of a receipt');
  check(
    printed.some((p) => p.includes('\x1bp\x00')),
    'Cash drawer opened',
  );
  await page.getByRole('button', { name: 'Print receipt again' }).click();
  const receipt = (await waitFor(() => printed.find((p) => p.includes('RECEIPT T1-000001')))) ?? '';
  check(receipt.includes('TOTAL LKR (incl. VAT)') && receipt.includes('This is not a tax invoice.'), 'Receipt printed on the network printer, marked not a tax invoice');
  await page.getByRole('button', { name: 'Next order' }).click();
  await customerShows('IDLE', 'Lanka Bites');
  await customer.close();
  check(true, 'Customer display goes back to the welcome screen');

  // 50 more orders through the app's own bridge, then the app is killed without warning.
  const taken = await page.evaluate(async () => {
    const o = window.dineflow.orders;
    for (let i = 0; i < 50; i++) {
      const r = await o.create({
        channel: 'TAKEAWAY',
        customerName: `Guest ${i}`,
      });
      if (!r.ok) return r.message;
      const l = await o.addLine(r.order.id, {
        productId: 'p-fried-rice',
        quantity: 1,
      });
      if (!l.ok) return l.message;
    }
    return (await o.listOpen()).length;
  });
  check(taken === 50, `50 open orders before the crash (got ${taken})`);
  await page.evaluate(() => {
    window.location.href = 'https://example.com/';
  });
  await page.waitForTimeout(500);
  check(page.url().startsWith('file:'), 'Navigation away from the app is blocked');
  check(await page.getByText('Hello, Nimal').isVisible(), 'The till screen is still there after the blocked navigation');

  // Like pulling the plug: kill the whole app at once. On Windows the GPU and
  // screen processes are separate and must go too, or the till still looks open.
  const pid = app.process().pid;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } catch {
      app.process().kill('SIGKILL');
    }
  } else {
    app.process().kill('SIGKILL');
  }
  await new Promise((r) => setTimeout(r, 500));

  // Restart with the cloud gone: the menu and every order are still there.
  // DineFlow POS runs only once per PC; until Windows has fully closed the old
  // copy a new one steps aside, so try again for a few seconds.
  cloudDown = true;
  for (let attempt = 1; ; attempt++) {
    try {
      app = await electron.launch({
        executablePath,
        args,
        env: { ...process.env, DINEFLOW_USER_DATA: userData },
      });
      break;
    } catch (error) {
      if (attempt >= 10) throw error;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const again = await app.firstWindow();
  await again.getByText('Who is signing in?').waitFor();
  await again.getByRole('button', { name: /Nimal/ }).first().click();
  for (const k of '2580') await again.getByRole('button', { name: k, exact: true }).click();
  await again.getByText('LKR 1,950.00').waitFor();
  check(await again.getByText('Offline').isVisible(), 'Restarted offline: shows Offline');
  await photoShown(again);
  check(true, 'Restarted offline: the menu photos still show, from the copy on this PC');
  check(true, 'Restarted offline: staff sign in and the menu loads from the local database');
  const survived = await again.evaluate(async () => (await window.dineflow.orders.listOpen()).length);
  check(survived === 50, `After the app was killed, all 50 open orders are still there (got ${survived})`);
  await again.getByTestId('open-order').first().waitFor();
  check(true, 'Open orders shown after the restart');

  // The internet comes back: everything left in the outbox reaches the cloud, once.
  cloudDown = false;
  await again.getByText('All orders uploaded').waitFor({ timeout: 90_000 });
  check(cloudOrders.size === 51, `Back online: the cloud has all 51 orders (got ${cloudOrders.size})`);
  check([...cloudOrders.values()][0]?.status === 'PAID', 'The paid order reached the cloud as PAID');
  check(
    [...cloudOrders.values()].every((o) => o.lines.length >= 1 && o.totalMinor > 0),
    'Each order arrived with its items and total',
  );

  // A small till screen (1024x768): pick a type and a portion with big buttons.
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.setFullScreen(false);
    w.unmaximize();
    w.setContentSize(1024, 768);
  });
  await again.waitForTimeout(500);
  const shots = process.env.SMOKE_SHOTS;
  await again.getByRole('button', { name: 'New', exact: true }).click();
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-menu.png') });
  await again.getByTestId('menu-item').filter({ hasText: 'Kottu' }).click();
  const picker = again.getByRole('dialog', { name: 'Kottu' });
  await picker.getByRole('button', { name: /^Chicken/ }).click();
  await picker.getByRole('button', { name: /^2 portions/ }).click();
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-picker.png') });
  await picker.getByRole('button', { name: /^Add Chicken · 2 portions/ }).click();
  await again.getByTestId('cart-total').getByText('LKR 2,300.00').waitFor();
  check(true, 'Kottu, Chicken, 2 portions sold at its own price (LKR 2,300.00) at 1024x768');
  await again.getByLabel('Quick entry').fill('2*fried');
  await again.getByLabel('Quick entry').press('Enter');
  await again.getByTestId('cart-total').getByText('LKR 4,700.00').waitFor();
  check(true, 'Quick entry "2*fried" added 2 Fried rice');
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-order.png') });

  // Customer on the order (Stage 4): find by phone, add a new one, see them on the cart.
  await again.getByTestId('cart-add-customer').click();
  const find = again.getByRole('dialog', { name: 'Find customer' });
  // Saman was saved earlier in this run: found by part of the phone number.
  await find.getByLabel('Customer phone or name').fill('077 123');
  await find.getByRole('option', { name: /Saman/ }).waitFor();
  check(true, 'A saved customer is found by part of their phone number');
  await find.getByLabel('Customer phone or name').fill('0719876543');
  await find.getByLabel('New customer name').fill('Dilani Fernando');
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-customer-new.png') });
  await find.getByRole('button', { name: 'Save and add to order' }).click();
  await again.getByTestId('cart-customer').getByText('Dilani Fernando').waitFor();
  check(true, 'A new customer was saved from the till and put on the order');
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-customer.png') });
  await again.getByTestId('cart-customer').getByText('Dilani Fernando').click();
  const card = again.getByRole('dialog', { name: 'Customer' });
  await card.getByTestId('customer-card').waitFor();
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-customer-card.png') });
  await card.getByRole('button', { name: 'Done' }).click();
  await again.getByLabel('Remove customer from order').click();
  await again.getByTestId('cart-add-customer').waitFor();
  check(true, 'The customer can be taken off the order again (walk-in)');

  // Automatic promotion (Stage 7): approved in the cloud, reaches the till on its own, free item added by itself.
  promotions = [
    {
      id: 'promo-free-biryani',
      version: 1,
      name: 'Free biryani with 3 fried rice',
      type: 'FREE_PRODUCT',
      priority: 0,
      stacking: 'COMBINE',
      reward: { kind: 'BUY_GET', buy: [{ productId: 'p-fried-rice' }], buyQuantity: 3, get: [{ productId: 'p-biryani' }], getQuantity: 1, percentBp: 10000, addAutomatically: true, maxPerOrder: 1 },
    },
  ];
  const pullsBefore = promotionPulls;
  const deadline = Date.now() + 60_000;
  while (promotionPulls <= pullsBefore && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500));
  check(promotionPulls > pullsBefore, 'The till downloaded the approved promotion within a minute');
  await again.getByLabel('Quick entry').fill('1*fried');
  await again.getByLabel('Quick entry').press('Enter');
  await again.getByTestId('line-free').waitFor();
  await again.getByTestId('cart-promotions').getByText('Free biryani with 3 fried rice').waitFor();
  // Kottu 2,300 + 3 fried rice 3,600 + free biryani = 5,900.00
  await again.getByTestId('cart-total').getByText('LKR 5,900.00').waitFor();
  check(true, 'Buying 3 fried rice added a free biryani by itself; total LKR 5,900.00 at 1024x768');
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-promotion.png') });
  // A cashier without discount rights needs a manager's PIN to take a promotion off.
  await again.getByLabel('Take off Free biryani with 3 fried rice').click();
  const approve = again.getByRole('dialog', { name: /Approval needed/ });
  await approve.getByRole('button', { name: /Kumari/ }).click();
  await approve.getByLabel('Approver PIN').fill('1357');
  await approve.getByRole('button', { name: 'Approve' }).click();
  await again.getByRole('button', { name: /Put back/ }).waitFor();
  await again.getByTestId('cart-total').getByText('LKR 5,900.00').waitFor();
  check((await again.getByTestId('line-free').count()) === 0, 'A manager approved taking the promotion off: free item gone, total unchanged, "Put back" offered');

  // Loyalty points and a unique coupon code (Stages 10 and 11), used while the till is offline.
  customersOnline = true;
  const saman = await waitFor(() => [...cloudCustomers.values()].find((c) => c.name.startsWith('Saman')), 90_000);
  check(!!saman, 'The customers saved on the till reached the cloud');
  loyalty = { enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 100, maxRedeemBp: 5000 };
  coupons = { 'SMOKE-ABC234': { promotionId: 'promo-welcome', customerId: null, expiresOn: null, maxUses: 1, uses: 0 } };
  promotions = [
    ...promotions,
    { id: 'promo-welcome', version: 1, name: 'Welcome 10%', type: 'COUPON', priority: 0, stacking: 'COMBINE', uniqueCoupons: true, reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 } },
  ];
  saman.loyaltyPoints = 500;
  saman.updatedAt = new Date().toISOString();
  const [promoAt, customersAt] = [promotionPulls, customerPulls];
  const until = Date.now() + 90_000;
  while ((promotionPulls <= promoAt || customerPulls <= customersAt) && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
  check(promotionPulls > promoAt && customerPulls > customersAt, 'The till downloaded the coupon codes, the loyalty settings and the balance');
  cloudDown = true;
  await again.getByRole('button', { name: 'New', exact: true }).click();
  await again.getByLabel('Quick entry').fill('1*fried');
  await again.getByLabel('Quick entry').press('Enter');
  await again.getByTestId('cart-total').getByText('LKR 1,200.00').waitFor();
  await again.getByTestId('cart-add-customer').click();
  const finder = again.getByRole('dialog', { name: 'Find customer' });
  await finder.getByLabel('Customer phone or name').fill('077 123');
  await finder.getByRole('option', { name: /Saman/ }).click();
  await again.getByTestId('cart-customer').getByText(/Saman/).waitFor();
  await again.getByLabel('Coupon code').fill('smoke-abc234');
  await again.getByLabel('Coupon code').press('Enter');
  await again.getByTestId('cart-promotions').getByText('Welcome 10%').waitFor();
  await again.getByTestId('cart-total').getByText('LKR 1,080.00').waitFor();
  check(true, 'Offline: the unique coupon code took 10% off (LKR 1,080.00)');
  await again.getByTestId('loyalty-balance').getByText('500 points').waitFor();
  await again.getByLabel('Points to use').fill('100');
  await again.getByTestId('cart-loyalty').getByRole('button', { name: 'Use', exact: true }).click();
  await again.getByTestId('cart-points-total').waitFor();
  await again.getByTestId('cart-total').getByText('LKR 980.00').waitFor();
  check(true, 'Offline: 100 points (LKR 100.00) used as a discount; total LKR 980.00 at 1024x768');
  if (shots) await again.screenshot({ path: join(shots, 'till-1024-points.png') });
  await again.getByRole('button', { name: 'Pay', exact: true }).click();
  await again.getByTestId('due').getByText('LKR 980.00').waitFor();
  await again.getByLabel('Cash received').fill('1000');
  await again.getByRole('button', { name: 'Take cash' }).click();
  await again.getByTestId('change').getByText('LKR 20.00').waitFor();
  await again.getByRole('button', { name: 'Next order' }).click();
  // Back online: the sale reaches the cloud with the code and the points, for the cloud to count once.
  cloudDown = false;
  const sale = await waitFor(() => [...cloudOrders.values()].find((o) => o.loyalty && o.status === 'PAID'), 90_000);
  check(
    sale?.loyalty?.points === 100 && sale?.loyalty?.amountMinor === 10000 && sale?.promotions?.applied?.[0]?.couponCode === 'SMOKE-ABC234' && sale?.totalMinor === 98000,
    `Back online: the cloud got the sale with the code and 100 points (total ${sale?.totalMinor})`,
  );

  // Thermal printers have no Sinhala letters: such a ticket is drawn and printed as a picture, as wide as the paper.
  await again.evaluate(async (port) => {
    await window.dineflow.signIn('staff0000002', '1357');
    await window.dineflow.kitchen.setPrinter('MAIN', { type: 'NETWORK', host: '127.0.0.1', port, columns: 48 });
    const made = await window.dineflow.orders.create({ channel: 'TAKEAWAY' });
    const product = (await window.dineflow.getMenu()).products.find((p) => p.name === 'Biryani');
    await window.dineflow.orders.addLine(made.order.id, { productId: product.id, quantity: 1, note: 'මිරිස් අඩුවෙන්' });
    await window.dineflow.orders.sendToKitchen(made.order.id);
  }, printer.address().port);
  const picture = await waitFor(() => printed.find((p) => p.includes('\x1dv0\x00\x48\x00')));
  if (shots && picture) writeFileSync(join(shots, 'sinhala-ticket.bin'), picture, 'latin1');
  check(!!picture && /[^\x00]{40}/.test(picture.slice(20)), 'A kitchen ticket with Sinhala prints as a picture');
} catch (error) {
  check(false, String(error));
  const page = app.windows()[0];
  if (page) console.log((await page.content()).slice(0, 3000));
} finally {
  await app.close();
  cloud.close();
  printer.close();
  rmSync(userData, { recursive: true, force: true });
}
