/**
 * Phase 7: franchise (invite, accept, royalties from the franchisee's own
 * sales, issued statements frozen) and the AI assistant (reads only the
 * asker's own reports, through a fake model). Real PostgreSQL.
 */
import { Global, Module, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { InsightModule } from '../src/insight/insight.module.js';
import { FranchiseModule } from '../src/franchise/franchise.module.js';
import { AssistantModule } from '../src/assistant/assistant.module.js';
import { AssistantService } from '../src/assistant/assistant.service.js';
import { AssistantTools } from '../src/assistant/assistant-tools.js';
import { AuditService } from '../src/audit/audit.service.js';
import { ASSISTANT_MODEL, type AssistantModel, type AssistantTurn } from '../src/assistant/assistant-model.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const DAY = '2026-11-20';

/** Stands in for Claude: plays back the turns a test sets, and records what it was sent. */
class FakeModel implements AssistantModel {
  readonly name = 'fake';
  script: AssistantTurn[] = [];
  seen: { tools: string[]; lastUser: unknown }[] = [];
  async turn(input: Parameters<AssistantModel['turn']>[0]) {
    this.seen.push({ tools: input.tools.map((t) => t.name), lastUser: input.messages[input.messages.length - 1]?.content });
    const next = this.script.shift();
    if (!next) throw new Error('No scripted turn left');
    return next;
  }
}
const fake = new FakeModel();
@Global()
@Module({ providers: [{ provide: ASSISTANT_MODEL, useValue: fake }], exports: [ASSISTANT_MODEL] })
class FakeModelModule {}

runE2e('Franchise and AI assistant (e2e)', () => {
  let app: INestApplication;
  let hq: UserEntity;
  let franchisee: UserEntity;
  let other: UserEntity;
  let cashier: UserEntity;
  let hqTenant: string;
  let tenantId: string;
  let branchId: string;
  let otherTenant: string;
  let till: string;
  let kottu: string;
  const api = () => request(app.getHttpServer());
  const grant = (t: string, by: UserEntity, key: string, status = 'ACTIVE') => app.get(EntitlementsService).changeTenantFeature(by.id, t, key, { status: status as 'ACTIVE', source: 'GRANT', note: 'e2e' });

  beforeAll(async () => {
    app = await createTestApp([FakeModelModule, TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, InsightModule, FranchiseModule, AssistantModule]);
    hq = await makeUser(app, 'fr-hq@example.com');
    franchisee = await makeUser(app, 'fr-owner@example.com');
    other = await makeUser(app, 'fr-other@example.com');
    cashier = await makeUser(app, 'fr-cashier@example.com');
    hqTenant = (await setUpTenant(app, hq, 'Kottu King HQ', 'HQ1')).tenantId;
    const t = await setUpTenant(app, franchisee, 'Kottu King Kandy', 'KK1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    otherTenant = (await setUpTenant(app, other, 'Someone Else', 'SE1')).tenantId;
    till = await pairTerminal(app, franchisee, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(franchisee, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const cat = (await api().post('/menu/categories').set(as(franchisee, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(franchisee, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 100000 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  function sale(n: number, quantity: number, method: 'CASH' | 'CARD_TERMINAL'): PosOrder {
    const id = `01938a74-0000-7000-8000-${String(n).padStart(12, '0')}`;
    const at = `${DAY}T06:30:00.000Z`;
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status: 'PAID',
      channel: 'TAKEAWAY',
      tableLabel: null,
      guests: null,
      customerName: null,
      customerPhone: null,
      deliveryAddress: null,
      note: null,
      orderDiscount: null,
      netMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      discountMinor: 0,
      taxBreakdown: [],
      packVersion: SRI_LANKA_PACK.version,
      businessDate: DAY,
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: at,
      version: 1,
      voidReason: null,
      payments: [],
      paidAt: at,
      shiftId: null,
      kitchenTickets: [],
      lines: [
        {
          id: `${id.slice(0, -3)}L00`,
          position: 1,
          productId: kottu,
          variantId: null,
          name: 'Kottu',
          variantName: null,
          modifiers: [],
          quantity,
          unitPriceMinor: 150000,
          priceMode: 'INCLUSIVE',
          taxCategory: 'STANDARD',
          unitCode: 'PLATE',
          kitchenStation: null,
          note: null,
          lineDiscountMinor: 0,
          taxMinor: 0,
          totalMinor: 0,
          sentAt: null,
          voidedAt: null,
          voidReason: null,
        },
      ],
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    const line = r.lines[0]!;
    return {
      ...base,
      lines: base.lines.map((l) => ({ ...l, taxMinor: line.taxMinor, totalMinor: line.totalMinor })),
      netMinor: r.netMinor,
      taxMinor: r.taxMinor,
      totalMinor: r.totalMinor,
      payments: [{ id: `${id.slice(0, -3)}P00`, method, status: 'APPROVED', amountMinor: r.totalMinor, tenderedMinor: null, changeMinor: 0, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift', refundOf: null }],
    };
  }
  it('franchise: invite, accept, royalties on the franchisee\'s sales, issued statements never change', async () => {
    await api().post('/franchise/agreements').set(as(hq, hqTenant)).send({ franchiseeName: 'Kandy', royaltyBp: 600, startsOn: '2026-11-01' }).expect(403);
    await grant(hqTenant, hq, 'franchise.basic');
    const { inviteCode, id } = (await api().post('/franchise/agreements').set(as(hq, hqTenant)).send({ franchiseeName: 'Kandy', royaltyBp: 600, marketingBp: 200, monthlyFeeMinor: 1000000, startsOn: '2026-11-01' }).expect(201)).body;
    expect(inviteCode).toMatch(/^FR-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Sales before the link exist but the franchisor sees nothing of them yet.
    const a = sale(1, 3, 'CASH');
    const b = sale(2, 2, 'CARD_TERMINAL');
    for (const o of [a, b]) {
      const events: SyncPushEvent[] = [{ idempotencyKey: `fr-${process.pid}-${o.id}`, type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
      expect((await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200)).body.results[0]).toMatchObject({ status: 'APPLIED' });
    }

    await api().post('/franchise/join').set(as(cashier, tenantId)).send({ code: inviteCode }).expect(403);
    await api().post('/franchise/join').set(as(hq, hqTenant)).send({ code: inviteCode }).expect(400);
    await api().post('/franchise/join').set(as(franchisee, tenantId)).send({ code: 'FR-NOPE-NOPE' }).expect(404);
    expect((await api().post('/franchise/join').set(as(franchisee, tenantId)).send({ code: inviteCode.toLowerCase() }).expect(200)).body).toMatchObject({ franchisor: 'Kottu King HQ', royaltyBp: 600 });
    await api().post('/franchise/join').set(as(other, otherTenant)).send({ code: inviteCode }).expect(404);

    const list = (await api().get('/franchise/agreements').set(as(hq, hqTenant)).expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ id, status: 'ACTIVE', linkedRestaurant: 'Kottu King Kandy' })]);

    const gen = (await api().post('/franchise/statements').set(as(hq, hqTenant)).send({ period: '2026-11' }).expect(200)).body;
    const net = a.netMinor + b.netMinor;
    const royalty = Math.round((net * 600) / 10000);
    const marketing = Math.round((net * 200) / 10000);
    expect(gen.statements).toEqual([expect.objectContaining({ franchiseeName: 'Kandy', orders: 2, netSalesMinor: net, royaltyMinor: royalty, marketingMinor: marketing, monthlyFeeMinor: 1000000, totalMinor: royalty + marketing + 1000000, status: 'DRAFT' })]);

    // The franchisee sees only issued statements.
    expect((await api().get('/franchise/mine').set(as(franchisee, tenantId)).expect(200)).body).toMatchObject({ agreement: { franchisor: 'Kottu King HQ' }, statements: [] });
    await api().post(`/franchise/statements/${gen.statements[0].id}/issue`).set(as(hq, hqTenant)).expect(200);
    await api().post(`/franchise/statements/${gen.statements[0].id}/issue`).set(as(hq, hqTenant)).expect(409);

    // New terms do not touch an issued month.
    await api().put(`/franchise/agreements/${id}`).set(as(hq, hqTenant)).send({ franchiseeName: 'Kandy', royaltyBp: 800, startsOn: '2026-11-01' }).expect(200);
    const again = (await api().post('/franchise/statements').set(as(hq, hqTenant)).send({ period: '2026-11' }).expect(200)).body;
    expect(again.statements[0]).toMatchObject({ royaltyBp: 600, status: 'ISSUED', totalMinor: royalty + marketing + 1000000 });
    expect((await api().get('/franchise/mine').set(as(franchisee, tenantId)).expect(200)).body.statements).toHaveLength(1);

    // This month is not over: its draft cannot be issued.
    const now = new Date().toISOString().slice(0, 7);
    const current = (await api().post('/franchise/statements').set(as(hq, hqTenant)).send({ period: now }).expect(200)).body;
    await api().post(`/franchise/statements/${current.statements[0].id}/issue`).set(as(hq, hqTenant)).expect(409);

    const csv = (await api().get('/franchise/statements.csv?period=2026-11').set(as(hq, hqTenant)).expect(200)).text;
    expect(csv.split('\r\n')[1]).toBe(`2026-11,Kandy,ISSUED,2,${(net / 100).toFixed(2)},6.00,${(royalty / 100).toFixed(2)},2.00,${(marketing / 100).toFixed(2)},10000.00,${((royalty + marketing + 1000000) / 100).toFixed(2)}`);

    // The other restaurant sees none of it.
    await grant(otherTenant, other, 'franchise.basic');
    expect((await api().get('/franchise/agreements').set(as(other, otherTenant)).expect(200)).body).toEqual([]);
    await api().post(`/franchise/statements/${gen.statements[0].id}/issue`).set(as(other, otherTenant)).expect(404);
  });

  it('central menu: head office sends versions, the franchisee takes them in when they choose, their own items stay', async () => {
    // Head office builds its menu.
    const hqCat = (await api().post('/menu/categories').set(as(hq, hqTenant)).send({ name: 'Kottu', sortOrder: 1 }).expect(201)).body.id;
    const extras = (await api().post('/menu/modifier-groups').set(as(hq, hqTenant)).send({ name: 'Extras', minSelect: 0, maxSelect: 2, modifiers: [{ name: 'Egg', priceMinor: 10000 }, { name: 'Cheese', priceMinor: 20000 }] }).expect(201)).body;
    const chicken = (await api().post('/menu/products').set(as(hq, hqTenant)).send({ categoryId: hqCat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Chicken kottu', priceMinor: 120000, modifierGroupIds: [extras.id], variants: [{ name: 'Regular', priceMinor: 120000 }, { name: 'Large', priceMinor: 160000 }] }).expect(201)).body;
    const cheese = (await api().post('/menu/products').set(as(hq, hqTenant)).send({ categoryId: hqCat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Cheese kottu', priceMinor: 140000 }).expect(201)).body;

    // Only the franchisor's owner or admin with the module sends; a franchisee or cashier cannot.
    await api().post('/franchise/menu/releases').set(as(franchisee, tenantId)).send({}).expect(403);
    const v1 = (await api().post('/franchise/menu/releases').set(as(hq, hqTenant)).send({ note: 'Launch menu' }).expect(201)).body;
    expect(v1).toMatchObject({ version: 1, products: 2, categories: 1, note: 'Launch menu' });

    // The franchisee sees it and what it would add; nothing changes until they take it in.
    await api().get('/franchise/menu/incoming').set(as(cashier, tenantId)).expect(403);
    await api().get('/franchise/menu/incoming').set(as(other, otherTenant)).expect(404);
    const seen = (await api().get('/franchise/menu/incoming').set(as(franchisee, tenantId)).expect(200)).body;
    expect(seen).toMatchObject({ franchisor: 'Kottu King HQ', appliedVersion: null, latest: { version: 1, newItems: ['Cheese kottu', 'Chicken kottu'], updatedItems: 0 } });
    const before = (await api().get('/menu/products').set(as(franchisee, tenantId)).expect(200)).body as { name: string }[];
    expect(before.map((p) => p.name)).toEqual(['Kottu']);

    await api().post('/franchise/menu/apply').set(as(franchisee, tenantId)).send({ version: 2 }).expect(409);
    expect((await api().post('/franchise/menu/apply').set(as(franchisee, tenantId)).send({ version: 1 }).expect(200)).body).toMatchObject({ version: 1, created: 2, updated: 0, archived: 0, skipped: [] });
    type P = { id: string; name: string; priceMinor: number; variants: { id: string; name: string; priceMinor: number }[]; modifierGroupIds: string[] };
    let mine = (await api().get('/menu/products').set(as(franchisee, tenantId)).expect(200)).body as P[];
    expect(mine.map((p) => p.name).sort()).toEqual(['Cheese kottu', 'Chicken kottu', 'Kottu']); // their own Kottu stays
    const myChicken = mine.find((p) => p.name === 'Chicken kottu')!;
    expect(myChicken.variants.map((v) => [v.name, v.priceMinor])).toEqual([['Regular', 120000], ['Large', 160000]]);
    expect(myChicken.modifierGroupIds).toHaveLength(1);
    expect(myChicken.id).not.toBe(chicken.id); // a copy in the franchisee's own account

    // The franchisee sets their own price; head office changes its menu and sends version 2.
    await api().patch(`/menu/products/${myChicken.id}`).set(as(franchisee, tenantId)).send({ priceMinor: 130000, variants: myChicken.variants.map((v) => ({ id: v.id, name: v.name, priceMinor: v.name === 'Large' ? 170000 : 130000 })) }).expect(200);
    await api().patch(`/menu/products/${chicken.id}`).set(as(hq, hqTenant)).send({ name: 'Chicken kottu (spicy)', priceMinor: 125000 }).expect(200);
    await api().delete(`/menu/products/${cheese.id}`).set(as(hq, hqTenant)).expect((r) => expect([200, 204]).toContain(r.status));
    await api().post('/menu/products').set(as(hq, hqTenant)).send({ categoryId: hqCat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Dolphin kottu', priceMinor: 150000 }).expect(201);
    await api().post('/franchise/menu/releases').set(as(hq, hqTenant)).send({}).expect(201);
    expect((await api().get('/franchise/menu/incoming').set(as(franchisee, tenantId)).expect(200)).body).toMatchObject({ appliedVersion: 1, latest: { version: 2, newItems: ['Dolphin kottu'], updatedItems: 1, droppedItems: 1 } });
    expect((await api().get('/franchise/menu/releases').set(as(hq, hqTenant)).expect(200)).body.franchisees).toEqual([expect.objectContaining({ name: 'Kandy', menuVersion: 1, upToDate: false })]);

    // Keeping their own prices: the name changes, the price they set stays; the dropped item is archived.
    expect((await api().post('/franchise/menu/apply').set(as(franchisee, tenantId)).send({ version: 2, keepMyPrices: true }).expect(200)).body).toMatchObject({ version: 2, created: 1, updated: 1, archived: 1 });
    mine = (await api().get('/menu/products').set(as(franchisee, tenantId)).expect(200)).body as P[];
    expect(mine.map((p) => p.name).sort()).toEqual(['Chicken kottu (spicy)', 'Dolphin kottu', 'Kottu']);
    const again = mine.find((p) => p.name === 'Chicken kottu (spicy)')!;
    expect(again.id).toBe(myChicken.id); // updated in place, not added twice
    expect([again.priceMinor, again.variants.map((v) => v.priceMinor)]).toEqual([130000, [130000, 170000]]);
    expect((await api().get('/franchise/menu/releases').set(as(hq, hqTenant)).expect(200)).body.franchisees).toEqual([expect.objectContaining({ menuVersion: 2, upToDate: true })]);

    // Taking the same version in again adds nothing.
    expect((await api().post('/franchise/menu/apply').set(as(franchisee, tenantId)).send({ version: 2 }).expect(200)).body).toMatchObject({ created: 0, updated: 2, archived: 0 });
    // Without keeping prices, head office prices win.
    mine = (await api().get('/menu/products').set(as(franchisee, tenantId)).expect(200)).body as P[];
    expect(mine.find((p) => p.id === myChicken.id)!.priceMinor).toBe(125000);
  });

  it('assistant: reads only the asker\'s reports and labels estimates', async () => {
    await api().post('/assistant/ask').set(as(franchisee, tenantId)).send({ question: 'How were sales?' }).expect(403);
    await grant(tenantId, franchisee, 'ai_assistant.basic');
    await grant(tenantId, franchisee, 'analytics.advanced');
    await grant(tenantId, franchisee, 'analytics.forecasting');
    await api().post('/assistant/ask').set(as(cashier, tenantId)).send({ question: 'How were sales?' }).expect(403);

    fake.script = [
      { stopReason: 'tool_use', content: [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 't1', name: 'sales_summary', input: { from: DAY, to: DAY } }, { type: 'tool_use', id: 't2', name: 'sales_forecast', input: { days: 3 } }, { type: 'tool_use', id: 't3', name: 'delete_everything', input: {} }] },
      { stopReason: 'end_turn', content: [{ type: 'text', text: 'Sales on 20 Nov were LKR 5,000.00 (actual).' }] },
    ];
    const r = (await api().post('/assistant/ask').set(as(franchisee, tenantId)).send({ question: 'How were sales on 20 November?', today: '2026-12-14' }).expect(200)).body;
    expect(r).toMatchObject({ answer: 'Sales on 20 Nov were LKR 5,000.00 (actual).', containsEstimate: true });
    expect(r.sources).toEqual([
      { name: 'sales_summary', label: 'ACTUAL', ok: true },
      { name: 'sales_forecast', label: 'ESTIMATE', ok: true },
      { name: 'delete_everything', label: null, ok: false },
    ]);
    // Only read tools for modules this restaurant has; menu engineering is not one of them.
    expect(fake.seen[0]!.tools).toEqual(['list_branches', 'sales_summary', 'item_sales', 'busy_hours', 'sales_forecast', 'promotion_performance', 'table_turnover', 'stock_run_out', 'lapsed_customers']);
    const results = fake.seen[1]!.lastUser as { tool_use_id: string; content: string; is_error?: boolean }[];
    expect(results.map((x) => x.tool_use_id)).toEqual(['t1', 't2', 't3']);
    const summary = JSON.parse(results[0]!.content);
    expect(summary.label).toBe('ACTUAL');
    expect(summary.data.total.orders).toBe(2);
    expect(JSON.parse(results[1]!.content).label).toBe('ESTIMATE');
    expect(results[2]).toMatchObject({ is_error: true });

    // A branch id from another restaurant gets an error result, not its data.
    fake.script = [
      { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'sales_summary', input: { branchId: 'not-mine' } }] },
      { stopReason: 'end_turn', content: [{ type: 'text', text: 'I could not read that branch.' }] },
    ];
    fake.seen = [];
    const r2 = (await api().post('/assistant/ask').set(as(franchisee, tenantId)).send({ question: 'Sales at branch not-mine?' }).expect(200)).body;
    expect(r2.sources).toEqual([{ name: 'sales_summary', label: 'ACTUAL', ok: false }]);

    // With no model connected the assistant says so.
    const unconnected = new AssistantService(app.get(AssistantTools), app.get(AuditService), undefined);
    expect(unconnected.status()).toEqual({ connected: false });
    expect((await api().get('/assistant/status').set(as(franchisee, tenantId)).expect(200)).body).toEqual({ connected: true });
  });
});
