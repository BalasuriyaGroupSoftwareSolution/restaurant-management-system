/**
 * Branch hub cloud fallback: a till sends its open kitchen tickets, a
 * kitchen screen paired in the portal reads and bumps them, and the till
 * takes the bump on at its next send. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { KitchenModule } from '../src/kitchen/kitchen.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const ticket = (id: string, status = 'NEW', station = 'GRILL') => ({
  id,
  orderId: 'order-1',
  station,
  number: 7,
  kind: 'NEW',
  status,
  createdAt: new Date().toISOString(),
  startedAt: null,
  readyAt: null,
  receiptNo: 'T1-000007',
  channel: 'DINE_IN',
  tableLabel: '4',
  customerName: null,
  lines: [{ id: 'l1', quantity: 2, name: 'Kottu <b>', variantName: null, modifiers: ['Extra cheese'], note: 'No chilli', voided: false }],
  extra: 'ignored',
});

runE2e('Kitchen screens through the cloud (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let tenantId: string;
  let branchId: string;
  let otherBranch: string;
  let till: string;
  let otherTill: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, AuditModule, KitchenModule]);
    owner = await makeUser(app, 'kr-owner@example.com');
    const t = await setUpTenant(app, owner, 'Relay Cafe', 'KR1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    otherBranch = await addBranch(app, owner, t, 'KR2');
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    otherTill = await pairTerminal(app, owner, tenantId, otherBranch, 'T9');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('a screen sees its branch tickets, bumps them, and the till takes the bump on', async () => {
    const created = (await api().post(`/branches/${branchId}/kitchen-screens`).set(as(owner, tenantId)).send({ name: 'Pass' }).expect(201)).body;
    expect(created.token.length).toBeGreaterThan(40);
    const screen = { authorization: `Bearer ${created.token}` };
    await api().get('/kitchen-screen/tickets').expect(401);
    await api().get('/kitchen-screen/tickets').set({ authorization: 'Bearer nope' }).expect(401);

    expect((await api().put('/terminals/me/kitchen-tickets').set('Authorization', till).send({ tickets: [ticket('tk1'), { bad: true }] }).expect(200)).body).toEqual({ enabled: true, statuses: [] });
    await api().put('/terminals/me/kitchen-tickets').set('Authorization', otherTill).send({ tickets: [ticket('tk-other')] }).expect(200);
    await api().put('/terminals/me/kitchen-tickets').set(as(owner, tenantId)).send({ tickets: [] }).expect(401);

    const seen = (await api().get('/kitchen-screen/tickets').set(screen).expect(200)).body;
    expect(seen).toHaveLength(1); // only this branch's till
    expect(seen[0]).toMatchObject({ id: 'tk1', tableLabel: '4', status: 'NEW', lines: [{ name: 'Kottu <b>', modifiers: ['Extra cheese'] }] });
    expect(seen[0].extra).toBeUndefined();
    expect((await api().get('/kitchen-screen/stations').set(screen).expect(200)).body).toEqual([{ code: 'GRILL', name: 'GRILL', targetMinutes: 20 }]);

    await api().post('/kitchen-screen/tickets/tk1/status').set(screen).send({ status: 'READY' }).expect(409);
    expect((await api().post('/kitchen-screen/tickets/tk1/status').set(screen).send({ status: 'PREPARING' }).expect(200)).body.status).toBe('PREPARING');
    await api().post('/kitchen-screen/tickets/tk-other/status').set(screen).send({ status: 'PREPARING' }).expect(404);
    // Until the till catches up, the screen shows the bump and the till is told about it.
    expect((await api().get('/kitchen-screen/tickets').set(screen).expect(200)).body[0].status).toBe('PREPARING');
    expect((await api().put('/terminals/me/kitchen-tickets').set('Authorization', till).send({ tickets: [ticket('tk1')] }).expect(200)).body.statuses).toEqual([{ ticketId: 'tk1', status: 'PREPARING' }]);
    expect((await api().put('/terminals/me/kitchen-tickets').set('Authorization', till).send({ tickets: [ticket('tk1', 'PREPARING')] }).expect(200)).body.statuses).toEqual([]);

    // Disconnected in the portal: the screen is locked out.
    const list = (await api().get(`/branches/${branchId}/kitchen-screens`).set(as(owner, tenantId)).expect(200)).body;
    expect(list).toMatchObject({ screens: [{ name: 'Pass' }], sendingTills: 1 });
    expect(JSON.stringify(list)).not.toContain('tokenHash');
    await api().delete(`/kitchen-screens/${created.id}`).set(as(owner, tenantId)).expect(204);
    await api().get('/kitchen-screen/tickets').set(screen).expect(401);
  });
});
