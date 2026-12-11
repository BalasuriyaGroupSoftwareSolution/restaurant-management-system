import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { CustomerStatus, OrderChannel, OrderStatus, orderTaxInput, type PosOrder } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import type { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { BranchEntity } from '../tenancy/entities/branch.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import type { ProductEntity } from '../catalog/entities/product.entity.js';
import { SalesOrderEntity, TaxCheck } from '../sync/entities/sales-order.entity.js';

/**
 * Demo customers with a purchase history over the last 120 days, so the
 * customer dashboard, profiles, segments and offer recommendations have
 * something real-looking to show in development. The same seed always gives
 * the same customers and orders (fixed pseudo-random numbers).
 */

interface DemoCustomer {
  name: string;
  phone: string;
  email: string | null;
  consent: boolean;
  /** Days between visits (roughly); null = only one old visit. */
  every: number | null;
  /** Index into the product list of what they usually buy. */
  favourite: number;
  /** Extra items per visit. */
  basket: number;
  /** Days since the last visit. */
  lastSeen: number;
}

const DEMO: DemoCustomer[] = [
  { name: 'Saman Perera', phone: '0771234567', email: 'saman.perera@example.com', consent: true, every: 4, favourite: 0, basket: 2, lastSeen: 1 },
  { name: 'Nadeesha Fernando', phone: '0712345678', email: 'nadeesha@example.com', consent: true, every: 7, favourite: 1, basket: 1, lastSeen: 3 },
  { name: 'Ruwan Jayasinghe', phone: '0763456789', email: null, consent: false, every: 10, favourite: 2, basket: 3, lastSeen: 6 },
  { name: 'Dilini Wickramasinghe', phone: '0754567890', email: 'dilini.w@example.com', consent: true, every: 14, favourite: 3, basket: 1, lastSeen: 40 },
  { name: 'Kasun Bandara', phone: '0725678901', email: null, consent: true, every: 21, favourite: 0, basket: 4, lastSeen: 12 },
  { name: 'Amaya Silva', phone: '0706789012', email: 'amaya.silva@example.com', consent: false, every: null, favourite: 1, basket: 1, lastSeen: 95 },
  { name: 'Tharindu Rajapaksha', phone: '0787890123', email: null, consent: true, every: 3, favourite: 2, basket: 2, lastSeen: 2 },
  { name: 'Ishara Gunawardena', phone: '0748901234', email: 'ishara.g@example.com', consent: false, every: 30, favourite: 4, basket: 1, lastSeen: 70 },
];

/** Small fixed pseudo-random sequence (mulberry32), so demo data is the same every time. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedDemoCustomers(
  manager: EntityManager,
  p: { restaurant: TenantEntity; branch: BranchEntity; terminal: TerminalEntity; staffId: string; products: ProductEntity[]; now: Date },
): Promise<{ customers: number; orders: number }> {
  const random = rng(20261211);
  const customerRepo = manager.getRepository(CustomerEntity);
  const orderRepo = manager.getRepository(SalesOrderEntity);
  const simple = p.products.filter((x) => x.priceMinor > 0);
  if (simple.length === 0) return { customers: 0, orders: 0 };
  let receipt = 0;
  let orders = 0;

  for (const [i, d] of DEMO.entries()) {
    const c = new CustomerEntity();
    c.tenantId = p.restaurant.id;
    c.seq = i + 1;
    c.name = d.name;
    c.phone = d.phone;
    c.phoneNormalized = d.phone;
    c.altPhone = null;
    c.email = d.email;
    c.dateOfBirth = null;
    c.deliveryAddress = null;
    c.notes = null;
    c.status = CustomerStatus.Active;
    c.marketingConsent = d.consent;
    c.consentChangedAt = d.consent ? new Date(p.now.getTime() - 100 * 86_400_000) : null;
    c.consentChangedBy = d.consent ? p.staffId : null;
    c.preferredChannel = d.consent ? 'SMS' : null;
    c.source = 'POS';
    c.erasedAt = null;
    c.createdAt = new Date(p.now.getTime() - 125 * 86_400_000);
    await customerRepo.save(c);

    // Visits from 120 days ago (or one visit) up to `lastSeen` days ago.
    const visits: number[] = [];
    if (d.every === null) visits.push(d.lastSeen);
    else for (let ago = d.lastSeen; ago <= 120; ago += Math.max(1, Math.round(d.every * (0.6 + random() * 0.8)))) visits.push(ago);

    for (const ago of visits.reverse()) {
      const at = new Date(p.now.getTime() - ago * 86_400_000);
      at.setUTCHours(6 + Math.floor(random() * 10), Math.floor(random() * 60), 0, 0);
      const picks = [simple[d.favourite % simple.length]!];
      for (let k = 0; k < d.basket; k++) picks.push(simple[Math.floor(random() * simple.length)]!);
      const id = randomUUID();
      const lines = picks.map((prod, n) => ({
        id: randomUUID(),
        position: n + 1,
        productId: prod.id,
        variantId: null,
        name: prod.name,
        variantName: null,
        modifiers: [],
        quantity: n === 0 && random() > 0.6 ? 2 : 1,
        unitPriceMinor: prod.priceMinor,
        priceMode: prod.priceMode,
        taxCategory: prod.taxCategory,
        unitCode: prod.unitCode,
        kitchenStation: prod.kitchenStation,
        note: null,
        lineDiscountMinor: 0,
        taxMinor: 0,
        totalMinor: 0,
        sentAt: at.toISOString(),
        voidedAt: null,
        voidReason: null,
      }));
      // One in twelve visits was refunded, to show refunds are not counted.
      const status = random() < 1 / 12 ? OrderStatus.Refunded : OrderStatus.Paid;
      const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: p.restaurant.timeZone }).format(at);
      const snapshot: PosOrder = {
        id,
        receiptNo: `HIST-${String(++receipt).padStart(6, '0')}`,
        status,
        channel: random() > 0.5 ? OrderChannel.Takeaway : OrderChannel.DineIn,
        tableLabel: null,
        guests: null,
        customerName: d.name,
        customerPhone: d.phone,
        customerId: c.id,
        deliveryAddress: null,
        note: null,
        orderDiscount: null,
        netMinor: 0,
        taxMinor: 0,
        totalMinor: 0,
        discountMinor: 0,
        taxBreakdown: [],
        packVersion: SRI_LANKA_PACK.version,
        businessDate,
        openedBy: p.staffId,
        openedAt: at.toISOString(),
        updatedAt: at.toISOString(),
        version: 3,
        voidReason: status === OrderStatus.Refunded ? 'Demo refund' : null,
        lines,
        payments: [],
        paidAt: at.toISOString(),
        shiftId: null,
        kitchenTickets: [],
      };
      const totals = calculateOrder(SRI_LANKA_PACK, orderTaxInput(snapshot) as OrderInput);
      const byId = new Map(totals.lines.map((l) => [l.id, l]));
      snapshot.lines = snapshot.lines.map((l) => ({ ...l, taxMinor: byId.get(l.id)!.taxMinor, totalMinor: byId.get(l.id)!.totalMinor }));
      Object.assign(snapshot, { netMinor: totals.netMinor, taxMinor: totals.taxMinor, totalMinor: totals.totalMinor, discountMinor: totals.discountMinor, taxBreakdown: totals.breakdown });

      const o = new SalesOrderEntity();
      Object.assign(o, {
        tenantId: p.restaurant.id,
        branchId: p.branch.id,
        terminalId: p.terminal.id,
        posOrderId: id,
        receiptNo: snapshot.receiptNo,
        status,
        channel: snapshot.channel,
        tableLabel: null,
        customerName: d.name,
        customerId: c.id,
        netMinor: snapshot.netMinor,
        taxMinor: snapshot.taxMinor,
        totalMinor: snapshot.totalMinor,
        discountMinor: 0,
        packVersion: snapshot.packVersion,
        businessDate,
        openedAt: at,
        paidAt: at,
        version: snapshot.version,
        snapshot,
        taxCheck: TaxCheck.Ok,
        taxCheckDetail: null,
      });
      await orderRepo.save(o);
      orders++;
    }
  }
  return { customers: DEMO.length, orders };
}
