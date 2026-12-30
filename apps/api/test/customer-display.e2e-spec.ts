/**
 * Customer display on another phone or tablet: the till connects a screen and
 * sends what the customer may see; the screen reads it with its link's token.
 * Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CustomerDisplayModule } from '../src/customer-display/customer-display.module.js';
import { createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const bill = {
  kind: 'ORDER',
  businessName: 'Display Cafe',
  branchName: 'Main',
  currencyCode: 'LKR',
  receiptNo: 'T1-000001',
  lines: [{ id: 'l1', quantity: 2, name: 'Kottu', detail: 'Full', free: false, amountMinor: 180000, note: 'secret note' }],
  itemCount: 2,
  discountMinor: 0,
  taxAddedMinor: 0,
  serviceChargeMinor: 0,
  serviceChargeBasisPoints: 0,
  totalMinor: 180000,
  paidMinor: 0,
  dueMinor: 180000,
  cashReceivedMinor: 0,
  changeMinor: 0,
  customerName: 'Amaya',
  customerPhone: '0700000000',
};

runE2e('Customer display on another device (e2e)', () => {
  let app: INestApplication;
  let till: string;
  let otherTill: string;
  const api = () => request(app.getHttpServer());
  const connect = async (t: string) => ({ authorization: `Bearer ${(await api().post('/terminals/me/customer-display').set('Authorization', t).expect(201)).body.token}` });
  const send = (t: string, view: unknown) => api().put('/terminals/me/customer-display').set('Authorization', t).send({ view });
  const look = (screen: Record<string, string>) => api().get('/customer-display/view').set(screen);

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CustomerDisplayModule]);
    const owner = await makeUser(app, 'cd-owner@example.com');
    const t = await setUpTenant(app, owner, 'Display Cafe', 'CD1');
    till = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    otherTill = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T2');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('shows only its own till, and never personal details', async () => {
    await api().post('/terminals/me/customer-display').expect(401);
    await look({}).expect(401);
    await look({ authorization: 'Bearer nope' }).expect(401);
    expect((await send(till, bill).expect(200)).body).toEqual({ connected: false, lastSeenAt: null });

    const screen = await connect(till);
    const otherScreen = await connect(otherTill);
    expect((await look(screen).expect(200)).body.kind).toBe('IDLE');
    expect((await send(till, bill).expect(200)).body).toMatchObject({ connected: true, lastSeenAt: expect.any(String) });

    const seen = (await look(screen).expect(200)).body;
    expect(seen).toMatchObject({ kind: 'ORDER', totalMinor: 180000, lines: [{ name: 'Kottu', quantity: 2 }] });
    expect(JSON.stringify(seen)).not.toMatch(/secret|Amaya|0700000000/);
    expect((await look(otherScreen).expect(200)).body.kind).toBe('IDLE');
    await send(till, { kind: 'SOMETHING' }).expect(400);
  });

  it('takes the bill off when the till goes quiet', async () => {
    const screen = await connect(till);
    await send(till, bill).expect(200);
    await app.get(DataSource).query(`UPDATE customer_display SET "receivedAt" = now() - interval '4 minutes'`);
    expect((await look(screen).expect(200)).body).toEqual({ kind: 'IDLE', businessName: 'Display Cafe', branchName: 'Main' });
  });

  it('a new link, disconnecting, or a switched-off till ends the old screen', async () => {
    const first = await connect(till);
    const second = await connect(till);
    await look(first).expect(401);
    await look(second).expect(200);
    await app.get(DataSource).query(`UPDATE terminal SET status = 'LOST' WHERE code = 'T1'`);
    await look(second).expect(401);
    await app.get(DataSource).query(`UPDATE terminal SET status = 'ACTIVE' WHERE code = 'T1'`);
    await look(second).expect(200);
    await api().delete('/terminals/me/customer-display').set('Authorization', till).expect(204);
    await look(second).expect(401);
  });
});
