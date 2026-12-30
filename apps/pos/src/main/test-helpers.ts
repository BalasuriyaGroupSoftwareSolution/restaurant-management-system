import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import type { MenuChange, PosOrder, PosUpdateManifest, CustomerRecord, CustomerSummary, ServiceChargeSettings, SyncPullResponse, SyncPushEvent, SyncPushResult, TaxDocumentView, TerminalPairingResult, TerminalStaffSnapshot, TillVoucherAnswer, TillVoucherFeed, TillVoucherSale } from '@dineflow/shared-types';
import { CustomerStatus, customerCode, normalizeCustomerPhone } from '@dineflow/shared-types';
import { KeyStore, type Protector } from './secrets.js';
import { PosService, type PosServiceOptions } from './pos/pos-service.js';
import { CloudClient } from './cloud/cloud-client.js';
import type { CardProvider, CardResult } from './pos/card-provider.js';
import { createServer, type AddressInfo } from 'node:net';
import type { PromotionDefinition, PromotionFeed } from '@dineflow/promotion-core';

/** Stands in for Windows DPAPI: a per-"PC" XOR key. Another FakeProtector cannot read this one's data. */
export class FakeProtector implements Protector {
  constructor(private readonly machineKey = Math.floor(Math.random() * 200) + 20) {}
  isAvailable() {
    return true;
  }
  encrypt(plain: string): Buffer {
    return Buffer.concat([Buffer.from([this.machineKey]), Buffer.from(plain, 'utf8').map((b) => b ^ this.machineKey)]);
  }
  decrypt(cipher: Buffer): string {
    if (cipher[0] !== this.machineKey) throw new Error('Cannot decrypt: protected on another PC or user');
    return Buffer.from(cipher.subarray(1).map((b) => b ^ this.machineKey)).toString('utf8');
  }
}

export const RECEIPT_HEADER = {
  businessName: 'Lanka Bites',
  branchName: 'Colombo 3',
  address: '12 Galle Road, Colombo 3',
  phone: '011 234 5678',
};

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dineflow-pos-'));
}

export function keyStore(dir: string, protector: Protector = new FakeProtector()): KeyStore {
  return new KeyStore(join(dir, 'keys'), protector);
}

export const PAIRED: TerminalPairingResult = {
  terminalId: 'term00000001',
  tenantId: 'tenant000001',
  branchId: 'branch000001',
  terminalCode: 'T1',
  deviceSecret: 'secret-abc',
};

export function staffSnapshot(pin = '2580'): TerminalStaffSnapshot {
  return {
    branchId: PAIRED.branchId,
    staff: [
      {
        id: 'staff0000001',
        displayName: 'Nimal',
        role: 'CASHIER',
        pinHash: bcrypt.hashSync(pin, 4),
        pinUpdatedAt: null,
      },
      {
        id: 'staff0000002',
        displayName: 'Kumari',
        role: 'MANAGER',
        pinHash: bcrypt.hashSync('1357', 4),
        pinUpdatedAt: null,
      },
      {
        id: 'staff0000003',
        displayName: 'New Waiter',
        role: 'WAITER',
        pinHash: null,
        pinUpdatedAt: null,
      },
    ],
    roles: [
      {
        role: 'CASHIER',
        permissions: ['order.take', 'payment.take', 'shift.open_close'],
        maxDiscountPercent: 10,
        version: 0,
      },
      {
        role: 'MANAGER',
        permissions: ['order.take', 'settings.manage', 'refund.issue'],
        maxDiscountPercent: 100,
        version: 0,
      },
      {
        role: 'WAITER',
        permissions: ['order.take'],
        maxDiscountPercent: 0,
        version: 0,
      },
    ],
    generatedAt: new Date().toISOString(),
  };
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** A fake DineFlow Cloud. Set `mode` to simulate the internet going away or the till being disabled. */
export class FakeCloud {
  /** loseAnswer: the cloud saves a push but the till never hears back (e.g. Wi-Fi drops mid-request). */
  mode: 'ok' | 'offline' | 'revoked' | 'loseAnswer' = 'ok';
  /** Kitchen tickets the till last relayed, and bumps cloud screens made for it to take on. */
  kitchenRelay: { tickets: unknown[]; bumps: { ticketId: string; status: string }[] } = { tickets: [], bumps: [] };
  /** Orders from the online store, kiosks and waiters waiting for a till; accepted/rejected record what the till said. */
  incoming: { orders: unknown[]; accepted: { id: string; posOrderId: string; receiptNo: string }[]; rejected: { id: string; reason: string }[]; takenElsewhere: Set<string> } = { orders: [], accepted: [], rejected: [], takenElsewhere: new Set() };
  /** Every pushed event the cloud kept, by idempotency key, and how many times each was applied. */
  received = new Map<string, SyncPushEvent>();
  applied = new Map<string, number>();
  /** The cloud's copy of each order (highest version wins). */
  orders = new Map<string, PosOrder>();
  pushBatches: number[] = [];
  calls: string[] = [];
  snapshot = staffSnapshot();
  /** The cloud's change log. The cursor is simply how many entries the till has seen. */
  menuLog: MenuChange[] = sampleMenu();
  pageSize = 500;
  taxPackVersion = 'lk-2026.12.1';
  /** The branch's service charge sent with the menu; undefined = an older cloud that sends none. */
  serviceCharge: ServiceChargeSettings | undefined = undefined;
  /** Stage 10: documents the fake cloud issued, by order id. Set `invoiceProblem` to make it refuse (BLOCKED). */
  invoiceDocs = new Map<string, TaxDocumentView[]>();
  invoiceProblem: string | null = null;
  customers = new Map<string, CustomerRecord>();
  /** Approved promotions the fake cloud sends to tills, and their usage. */
  promotions: PromotionDefinition[] = [];
  promotionUsage: PromotionFeed['usage'] = {};
  /** Issued unique coupon codes and the loyalty programme sent with the promotions (Stage 10). */
  coupons: NonNullable<PromotionFeed['coupons']> = {};
  loyalty: PromotionFeed['loyalty'] = null;
  /** Plan features sent with the check-in; undefined = an older cloud that sends none. */
  features: string[] | undefined = undefined;
  /** Kitchen stations sent with the check-in (KDS); undefined = an older cloud. */
  kitchenStations: { code: string; name: string; targetMinutes: number }[] | undefined = undefined;
  /** Floor plans sent with the check-in (tables module); undefined = an older cloud. */
  floorPlans: unknown[] | undefined = undefined;
  /** Bookings sent with the check-in (reservations module); undefined = an older cloud. */
  reservations: unknown[] | undefined = undefined;
  /** What GET /sync/vouchers sends (voucher module). */
  voucherFeed: TillVoucherFeed = { enabled: false, campaigns: [], vouchers: [], truncated: false, serverTime: new Date().toISOString() };
  /** What POST /sync/vouchers/lookup and /reserve answer; set by a test. */
  voucherAnswer: ((body: Record<string, unknown>, path: 'lookup' | 'reserve') => TillVoucherAnswer) | null = null;
  voucherCalls: { path: string; body: Record<string, unknown> }[] = [];
  /** Gift vouchers sold on tills, by the till's sale id (POST /sync/vouchers/sell). */
  voucherSales = new Map<string, TillVoucherSale & { body: Record<string, unknown> }>();
  /** 'lose-answer': the cloud records the sale but the answer never reaches the till. 'used': a void is refused (voucher used). */
  voucherSaleMode: 'ok' | 'lose-answer' | 'used' = 'ok';
  /** Purchase summaries the fake cloud answers with, by customer id. */
  summaries = new Map<string, CustomerSummary>();
  /** POS auto-update: the release the cloud offers (null = none) and the installer bytes it serves. */
  posUpdate: { manifest: PosUpdateManifest; payload: Buffer } | null = null;
  private clock = Date.parse('2026-12-01T00:00:00.000Z');
  /** Strictly increasing timestamps, so "changed since" is exact in tests. */
  stamp(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }
  /** Changes a customer in the cloud as the back office would (e.g. deactivate or erase). */
  editCustomer(phoneNormalized: string, change: Partial<CustomerRecord>): CustomerRecord {
    const key = `${PAIRED.tenantId}/${phoneNormalized}`;
    const next = { ...this.customers.get(key)!, ...change, updatedAt: this.stamp() };
    this.customers.set(key, next);
    return next;
  }
  private invoiceSeq = 0;

  /** Changes the cloud's menu: the next pull sends this row again. */
  change(change: MenuChange): void {
    this.menuLog.push(change);
  }

  fetch: typeof fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    this.calls.push(url);
    const handler: Handler = (u) => {
      if (this.mode === 'offline') throw new TypeError('fetch failed');
      if (u.endsWith('/terminals/pair')) {
        const body = JSON.parse(String(init?.body)) as { pairingCode: string };
        return body.pairingCode === 'ABCD2345' ? json(200, PAIRED) : json(401, { message: 'Pairing code is wrong or has expired' });
      }
      // The update feed and the installer download need no device login (like the real cloud).
      if (u.includes('/pos-updates/latest')) return json(200, this.posUpdate?.manifest ?? null);
      if (this.posUpdate && u === this.posUpdate.manifest.downloadUrl) return new Response(new Uint8Array(this.posUpdate.payload));
      const auth = new Headers(init?.headers).get('authorization');
      if (this.mode === 'revoked' || auth !== `Device ${PAIRED.terminalId}.${PAIRED.deviceSecret}`) {
        return json(401, { message: 'Invalid device credentials' });
      }
      if (u.endsWith('/terminals/me/staff')) return json(200, this.snapshot);
      if (u.endsWith('/terminals/me/sold-out')) {
        const { productId, soldOut } = JSON.parse(String(init?.body)) as { productId: string; soldOut: boolean };
        this.change({ entity: 'branch_product', row: { id: `bp-${productId}`, branchId: PAIRED.branchId, productId, variantKey: '-', priceMinor: null, available: !soldOut } } as Parameters<FakeCloud['change']>[0]);
        return new Response(null, { status: 204 });
      }
      if (u.endsWith('/terminals/me/incoming-orders')) return json(200, this.incoming.orders);
      const inc = /\/terminals\/me\/incoming-orders\/([^/]+)\/(accept|reject)$/.exec(u);
      if (inc) {
        const id = decodeURIComponent(inc[1]!);
        if (this.incoming.takenElsewhere.has(id)) return json(409, { message: 'Another till took this order' });
        const body = JSON.parse(String(init?.body)) as { posOrderId: string; receiptNo: string; reason: string };
        this.incoming.orders = this.incoming.orders.filter((o) => (o as { id: string }).id !== id);
        if (inc[2] === 'accept') this.incoming.accepted.push({ id, posOrderId: body.posOrderId, receiptNo: body.receiptNo });
        else this.incoming.rejected.push({ id, reason: body.reason });
        return inc[2] === 'accept' ? json(200, { ok: true }) : new Response(null, { status: 204 });
      }
      if (u.endsWith('/terminals/me/kitchen-tickets')) {
        this.kitchenRelay.tickets = (JSON.parse(String(init?.body)) as { tickets: unknown[] }).tickets;
        const statuses = this.kitchenRelay.bumps;
        this.kitchenRelay.bumps = [];
        return json(200, { enabled: true, statuses });
      }
      if (u.endsWith('/sync/vouchers')) return json(200, this.voucherFeed);
      if (u.endsWith('/sync/vouchers/sell')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const camp = this.voucherFeed.saleCampaigns?.find((c) => c.id === body.campaignId);
        if (!camp) return json(403, { message: 'This voucher campaign is not sold on the till' });
        const saleId = String(body.saleId);
        let sale = this.voucherSales.get(saleId);
        if (!sale) {
          const code = `GV${String(this.voucherSales.size + 1).padStart(10, '0')}`;
          sale = { saleId, status: 'VALID', voucherId: `vouch-sold-${this.voucherSales.size + 1}`, code, displayCode: `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`, qrPayload: code, campaignName: camp.name, amountMinor: Number(body.amountMinor), balanceMinor: Number(body.amountMinor), expiresOn: camp.expiresOn, partialUse: camp.partialUse, body };
          this.voucherSales.set(saleId, sale);
        }
        if (this.voucherSaleMode === 'lose-answer') {
          this.voucherSaleMode = 'ok';
          throw new TypeError('fetch failed');
        }
        return json(200, { ...sale, body: undefined });
      }
      const saleVoid = /\/sync\/vouchers\/sales\/([^/]+)\/void$/.exec(u);
      if (saleVoid) {
        const sale = this.voucherSales.get(decodeURIComponent(saleVoid[1]!));
        if (!sale) return json(200, { ok: true, voided: false, notFound: true });
        if (this.voucherSaleMode === 'used') return json(409, { message: 'This voucher has already been used, so the sale cannot be taken back' });
        sale.status = 'VOIDED';
        return json(200, { ok: true, voided: true });
      }
      const voucherPath = /\/sync\/vouchers\/(lookup|reserve|release)$/.exec(u);
      if (voucherPath) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        this.voucherCalls.push({ path: voucherPath[1]!, body });
        if (voucherPath[1] === 'release') return json(200, { ok: true, released: true });
        if (!this.voucherAnswer) return json(404, { message: 'Not found' });
        return json(200, this.voucherAnswer(body, voucherPath[1] as 'lookup' | 'reserve'));
      }
      if (u.endsWith('/sync/promotions')) return json(200, { promotions: this.promotions, usage: this.promotionUsage, coupons: this.coupons, loyalty: this.loyalty, serverTime: new Date().toISOString() } satisfies PromotionFeed);
      const summary = /\/sync\/customers\/([^/?]+)\/summary$/.exec(u);
      if (summary) {
        const id = decodeURIComponent(summary[1]!);
        const found = [...this.customers.values()].find((c) => c.id === id && c.status !== 'ERASED');
        return found ? json(200, this.summaries.get(id) ?? { customerId: id, source: 'CLOUD', orders: 0, totalSpendMinor: 0, averageOrderMinor: 0, firstPurchaseAt: null, lastPurchaseAt: null, favouriteProducts: [], segments: [] }) : json(404, { message: 'Customer not found' });
      }
      if (new URL(u).pathname.endsWith('/sync/customers')) {
        if (init?.method === 'POST') {
          const input = JSON.parse(String(init.body)) as {
            name: string;
            phone: string;
            deliveryAddress?: string | null;
            email?: string | null;
            marketingConsent?: boolean;
          };
          const phoneNormalized = normalizeCustomerPhone(input.phone, 'LK');
          const key = `${PAIRED.tenantId}/${phoneNormalized}`;
          const previous = this.customers.get(key);
          const seq = previous ? Number(previous.code?.slice(1)) : this.customers.size + 1;
          const customer: CustomerRecord = {
            id: previous?.id ?? `cloud-customer-${seq}`,
            code: customerCode(seq),
            name: input.name.trim(),
            phone: input.phone.trim(),
            phoneNormalized,
            deliveryAddress: input.deliveryAddress?.trim() || null,
            email: input.email ?? previous?.email ?? null,
            status: previous?.status ?? CustomerStatus.Active,
            marketingConsent: input.marketingConsent ?? previous?.marketingConsent ?? false,
            updatedAt: this.stamp(),
          };
          this.customers.set(key, customer);
          return json(200, customer);
        }
        const since = new URL(u).searchParams.get('since');
        return json(200, [...this.customers.values()].filter((c) => !since || c.updatedAt > since).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)));
      }
      if (u.includes('/sync/pull')) {
        const from = Number(new URL(u).searchParams.get('cursor') ?? '0');
        const page = this.menuLog.slice(from, from + this.pageSize);
        const body: SyncPullResponse = {
          changes: page,
          cursor: String(from + page.length),
          hasMore: from + page.length < this.menuLog.length,
          settings: {
            serviceCharge: this.serviceCharge,
            currencyCode: 'LKR',
            countryCode: 'LK',
            timeZone: 'Asia/Colombo',
            taxPackVersion: this.taxPackVersion,
            receiptHeader: RECEIPT_HEADER,
          },
          serverTime: new Date().toISOString(),
        };
        return json(200, body);
      }
      if (u.endsWith('/sync/push')) return this.push(JSON.parse(String(init?.body)) as { events: SyncPushEvent[] });
      if (u.endsWith('/sync/state')) {
        const seqs = [...this.orders.values()].map((o) => Number(o.receiptNo.split('-')[1]));
        return json(200, { lastReceiptSeq: Math.max(0, ...seqs) });
      }
      if (u.includes('/sync/documents')) {
        const order = this.orders.get(new URL(u).searchParams.get('posOrderId') ?? '');
        if (!order?.invoiceRequest) return json(200, { request: null, documents: [] });
        const documents = this.invoiceDocs.get(order.id) ?? [];
        const status = documents.length ? 'ISSUED' : this.invoiceProblem && order.status === 'PAID' ? 'BLOCKED' : 'WAITING';
        return json(200, {
          request: {
            status,
            problem: status === 'BLOCKED' ? this.invoiceProblem : null,
          },
          documents,
        });
      }
      if (u.endsWith('/terminals/me')) return json(200, { id: PAIRED.terminalId, status: 'ACTIVE', ...(this.features ? { features: this.features } : {}), ...(this.kitchenStations ? { kitchenStations: this.kitchenStations } : {}), ...(this.floorPlans ? { floorPlans: this.floorPlans } : {}), ...(this.reservations ? { reservations: this.reservations } : {}) });
      return json(404, { message: 'Not found' });
    };
    return handler(url, init);
  }) as typeof fetch;

  /** Like the real cloud: a paid order with an invoice request gets its document once. */
  private issueInvoice(order: PosOrder): void {
    if (order.status !== 'PAID' || !order.invoiceRequest || this.invoiceProblem || this.invoiceDocs.has(order.id)) return;
    this.invoiceDocs.set(order.id, [fakeTaxDocument(order, ++this.invoiceSeq)]);
  }

  private push({ events }: { events: SyncPushEvent[] }): Response {
    this.pushBatches.push(events.length);
    const results: SyncPushResult[] = events.map((e) => {
      if (this.received.has(e.idempotencyKey)) return { idempotencyKey: e.idempotencyKey, status: 'DUPLICATE' };
      this.received.set(e.idempotencyKey, e);
      if (!e.type.startsWith('order.')) {
        this.applied.set(e.idempotencyKey, (this.applied.get(e.idempotencyKey) ?? 0) + 1);
        return { idempotencyKey: e.idempotencyKey, status: 'APPLIED' };
      }
      const order = e.payload as PosOrder;
      if (!order.receiptNo.startsWith(`${PAIRED.terminalCode}-`)) {
        return {
          idempotencyKey: e.idempotencyKey,
          status: 'REJECTED',
          error: 'Receipt was not numbered by this till',
        };
      }
      this.applied.set(e.idempotencyKey, (this.applied.get(e.idempotencyKey) ?? 0) + 1);
      const had = this.orders.get(order.id);
      if (had && had.version >= order.version) return { idempotencyKey: e.idempotencyKey, status: 'STALE' };
      this.orders.set(order.id, order);
      this.issueInvoice(order);
      return { idempotencyKey: e.idempotencyKey, status: 'APPLIED' };
    });
    if (this.mode === 'loseAnswer') {
      this.mode = 'ok';
      throw new TypeError('fetch failed: connection reset');
    }
    return json(200, { results, serverTime: new Date().toISOString() });
  }
}

export function fakeTaxDocument(order: PosOrder, seq: number): TaxDocumentView {
  const r = order.invoiceRequest!;
  const tax = r.kind === 'TAX_INVOICE';
  return {
    id: `doc-${seq}`,
    type: tax ? 'TAX_INVOICE' : 'COMMERCIAL_INVOICE',
    documentNumber: tax ? `26DEC_BR1_${String(seq).padStart(5, '0')}` : `CI-BR1-${String(seq).padStart(6, '0')}`,
    title: tax ? 'TAX INVOICE' : 'INVOICE',
    notices: tax ? [] : ['This is not a tax invoice.'],
    issueDate: '12/04/2026',
    supplyDate: '12/04/2026',
    issuedAt: new Date().toISOString(),
    supplier: {
      tin: '123456789',
      name: 'Lanka Bites (Pvt) Ltd',
      address: '1 Main Street, Colombo',
    },
    buyer: { tin: r.buyerTin, name: r.buyerName, address: r.buyerAddress },
    lines: order.lines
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
    breakdown: [
      {
        rateBasisPoints: 1800,
        netMinor: order.netMinor,
        taxMinor: order.taxMinor,
      },
    ],
    netMinor: order.netMinor,
    taxMinor: order.taxMinor,
    totalMinor: order.totalMinor,
    currencyCode: 'LKR',
    receiptNo: order.receiptNo,
    relatesToNumber: null,
    reason: null,
    filingStatus: tax ? 'ACCEPTED' : 'NOT_REQUIRED',
    packVersion: order.packVersion,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const base = {
  description: null,
  sku: null,
  barcode: null,
  taxCategory: 'STANDARD',
  priceMode: 'INCLUSIVE',
  unitCode: 'PLATE',
  kitchenStation: null,
  archivedAt: null,
  modifierGroupIds: [] as string[],
};

/** A small menu: 2 categories, 3 dishes (one with sizes), a modifier group. */
export function sampleMenu(): MenuChange[] {
  return [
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
    {
      entity: 'menu_category',
      row: {
        id: 'cat-drinks',
        name: 'Drinks',
        sortOrder: 1,
        color: null,
        archivedAt: null,
      },
    },
    {
      entity: 'modifier_group',
      row: {
        id: 'grp-extras',
        name: 'Extras',
        minSelect: 0,
        maxSelect: 2,
        archivedAt: null,
      },
    },
    {
      entity: 'modifier',
      row: {
        id: 'mod-egg',
        groupId: 'grp-extras',
        name: 'Egg',
        priceMinor: 15000,
        sortOrder: 0,
        archivedAt: null,
      },
    },
    {
      entity: 'product',
      row: {
        ...base,
        id: 'p-fried-rice',
        categoryId: 'cat-rice',
        name: 'Fried rice',
        priceMinor: 120000,
        sortOrder: 0,
        modifierGroupIds: ['grp-extras'],
      },
    },
    {
      entity: 'product',
      row: {
        ...base,
        id: 'p-biryani',
        categoryId: 'cat-rice',
        name: 'Biryani',
        priceMinor: 180000,
        sortOrder: 1,
      },
    },
    {
      entity: 'product',
      row: {
        ...base,
        id: 'p-tea',
        categoryId: 'cat-drinks',
        name: 'Tea',
        priceMinor: 25000,
        sortOrder: 0,
        unitCode: 'CUP',
      },
    },
    {
      entity: 'product_variant',
      row: {
        id: 'v-tea-large',
        productId: 'p-tea',
        name: 'Large',
        priceMinor: 35000,
        sortOrder: 1,
        archivedAt: null,
      },
    },
    {
      entity: 'product_variant',
      row: {
        id: 'v-tea-small',
        productId: 'p-tea',
        name: 'Small',
        priceMinor: 25000,
        sortOrder: 0,
        archivedAt: null,
      },
    },
  ];
}

export const PRODUCT_BASE = base;

/** A paired till with a menu, the cashier Nimal signed in, and Stage 6 permissions. */
export async function setUpSellingTill(options: { cards?: CardProvider; invoiceWaitMs?: number; extra?: Partial<PosServiceOptions> } = {}) {
  const dir = tempDir();
  const cloud = new FakeCloud();
  // Give the cashier and manager the permissions Stage 6 checks.
  cloud.snapshot.roles = [
    {
      role: 'CASHIER',
      permissions: ['order.take', 'order.void_before_send', 'discount.apply', 'payment.take', 'shift.open_close'],
      maxDiscountPercent: 10,
      version: 0,
    },
    {
      role: 'MANAGER',
      permissions: ['order.take', 'order.void_before_send', 'order.void_after_send', 'discount.apply', 'payment.take', 'refund.issue', 'drawer.open_no_sale', 'shift.open_close', 'settings.manage', 'customer.view'],
      maxDiscountPercent: 100,
      version: 0,
    },
    {
      role: 'WAITER',
      permissions: ['order.take'],
      maxDiscountPercent: 0,
      version: 0,
    },
  ];
  const protector = new FakeProtector(3);
  const clock = { now: Date.parse('2026-12-04T05:00:00Z') };
  const make = () =>
    new PosService({
      dbFile: join(dir, 'pos.db'),
      backupDir: join(dir, 'backups'),
      keys: keyStore(dir, protector),
      cloud: new CloudClient(cloud.fetch),
      now: () => clock.now,
      cards: options.cards,
      invoiceWaitMs: options.invoiceWaitMs ?? 1_500,
      ...options.extra,
    });
  const pos = make();
  await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
  await pos.pin.signIn('staff0000001', '2580');
  return { dir, cloud, clock, make, pos, protector };
}

/** A thermal printer on the network: keeps every job it receives. */
export async function fakeNetworkPrinter() {
  const jobs: Buffer[] = [];
  const server = createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('end', () => jobs.push(Buffer.concat(chunks)));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  const settle = () => new Promise((r) => setTimeout(r, 50));
  return {
    jobs,
    port,
    settle,
    close: () => new Promise((r) => server.close(r)),
  };
}

/** A card provider for tests: answers what `next` says, or never answers (timeout). */
export class FakeCardProvider implements CardProvider {
  readonly name = 'fake';
  next: CardResult | 'NO_ANSWER' = {
    status: 'APPROVED',
    reference: 'PRV-1',
    cardLast4: '4242',
  };
  later: CardResult = {
    status: 'APPROVED',
    reference: 'PRV-2',
    cardLast4: '4242',
  };
  onCharge: (() => void) | null = null;
  configured() {
    return true;
  }
  charge(): Promise<CardResult> {
    this.onCharge?.();
    const n = this.next;
    return n === 'NO_ANSWER' ? Promise.reject(new Error('timeout')) : Promise.resolve(n);
  }
  status(): Promise<CardResult> {
    return Promise.resolve(this.later);
  }
}
