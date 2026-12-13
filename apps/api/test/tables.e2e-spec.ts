/**
 * Phase 2, tables: floor plans and tables per branch, managed in the Cloud
 * and sent to the branch's tills at check-in while the plan has tables.
 * Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { TablesModule } from '../src/tables/tables.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Floor plans and tables (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let otherBranch: string;
  let rivalTenant: string;
  let till: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, AuditModule, TablesModule]);
    owner = await makeUser(app, 'tb-owner@example.com');
    cashier = await makeUser(app, 'tb-cashier@example.com');
    rival = await makeUser(app, 'tb-rival@example.com');
    const t = await setUpTenant(app, owner, 'Table Cafe', 'TC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    otherBranch = (await api().post('/branches').set(as(owner, tenantId)).send({ name: 'Kandy', code: 'TC2', address: '5 Hill Street, Kandy', taxProfileId: t.profileId }).expect(201)).body.id;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival Cafe', 'RV1')).tenantId;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('managers draw areas and tables; labels are unique per branch and tables stay inside the plan', async () => {
    await api().post(`/branches/${branchId}/floor-plans`).set(as(cashier, tenantId)).send({ name: 'Inside' }).expect(403);
    await api().post(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).send({ name: 'Inside', width: 2 }).expect(400);
    const inside = (await api().post(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).send({ name: 'Inside', width: 10, height: 6 }).expect(201)).body;
    const terrace = (await api().post(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).send({ name: 'Terrace', sortOrder: 1 }).expect(201)).body;
    const t1 = (await api().post(`/floor-plans/${inside.id}/tables`).set(as(owner, tenantId)).send({ label: '1', seats: 2, x: 0, y: 0 }).expect(201)).body;
    await api().post(`/floor-plans/${inside.id}/tables`).set(as(owner, tenantId)).send({ label: '2', shape: 'LONG', seats: 8, x: 2, y: 1 }).expect(201);
    await api().post(`/floor-plans/${terrace.id}/tables`).set(as(owner, tenantId)).send({ label: '1' }).expect(409); // same branch
    await api().post(`/floor-plans/${inside.id}/tables`).set(as(owner, tenantId)).send({ label: '3', x: 9, y: 0, w: 2 }).expect(400); // outside
    // A smaller plan cannot cut a table off.
    await api().patch(`/floor-plans/${inside.id}`).set(as(owner, tenantId)).send({ name: 'Inside', width: 3, height: 6 }).expect(400);
    // Move table 1 to the terrace.
    expect((await api().patch(`/tables/${t1.id}`).set(as(owner, tenantId)).send({ label: '1', floorPlanId: terrace.id, x: 3, y: 3 }).expect(200)).body).toMatchObject({ floorPlanId: terrace.id, x: 3, seats: 2 });

    const plans = (await api().get(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).expect(200)).body;
    expect(plans.map((p: { name: string; tables: { label: string }[] }) => [p.name, p.tables.map((t) => t.label)])).toEqual([['Inside', ['2']], ['Terrace', ['1']]]);
    expect((await api().get(`/branches/${otherBranch}/floor-plans`).set(as(owner, tenantId)).expect(200)).body).toEqual([]);
    // Another branch can use the same label.
    const kandy = (await api().post(`/branches/${otherBranch}/floor-plans`).set(as(owner, tenantId)).send({ name: 'Hall' }).expect(201)).body;
    await api().post(`/floor-plans/${kandy.id}/tables`).set(as(owner, tenantId)).send({ label: '1' }).expect(201);
    await api().patch(`/tables/${t1.id}`).set(as(owner, tenantId)).send({ label: '1', floorPlanId: kandy.id }).expect(400); // stays in its branch
    // Another restaurant sees and changes nothing.
    await api().get(`/branches/${branchId}/floor-plans`).set(as(rival, rivalTenant)).expect(404);
    await api().patch(`/tables/${t1.id}`).set(as(rival, rivalTenant)).send({ label: 'X' }).expect(404);
  });

  it('the till gets its branch plans at check-in, only with the tables module', async () => {
    const me = (await api().get('/terminals/me').set('Authorization', till).expect(200)).body;
    expect(me.floorPlans.map((p: { name: string }) => p.name)).toEqual(['Inside', 'Terrace']);
    expect(me.floorPlans[0].tables[0]).toMatchObject({ label: '2', seats: 8, shape: 'LONG', w: 2 });

    const ent = app.get(EntitlementsService);
    await ent.changeTenantFeature(owner.id, tenantId, 'tables.basic', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    expect((await api().get('/terminals/me').set('Authorization', till).expect(200)).body.floorPlans).toEqual([]);
    await api().get(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).expect(403);
    await ent.changeTenantFeature(owner.id, tenantId, 'tables.basic', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });

    // Archiving an area takes its tables with it.
    const inside = (await api().get(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).expect(200)).body[0];
    await api().delete(`/floor-plans/${inside.id}`).set(as(owner, tenantId)).expect(204);
    expect((await api().get('/terminals/me').set('Authorization', till).expect(200)).body.floorPlans.map((p: { name: string }) => p.name)).toEqual(['Terrace']);
  });
});
