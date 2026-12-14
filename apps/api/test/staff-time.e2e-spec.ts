/**
 * Phase 4, HR: clock in and out from a till (idempotent, a manager's
 * correction wins), hours worked, manual entries and voids, and weekly
 * rosters with planned against actual hours, leave, and the payroll
 * hours export. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { SyncPushEvent } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { StaffTimeModule } from '../src/staff-time/staff-time.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Attendance and rosters (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let tenantId: string;
  let branchId: string;
  let till: string;
  let kamal: string;
  let nimali: string;
  let seq = 0;
  const api = () => request(app.getHttpServer());
  const push = async (entry: { id: string; staffMemberId: string; clockInAt: string; clockOutAt: string | null; version: number }) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: `att-${process.pid}-${++seq}-x`, type: 'attendance.updated', aggregateId: entry.id, payload: entry as unknown as SyncPushEvent['payload'], createdAt: entry.clockInAt }];
    return (await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200)).body.results[0];
  };

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, StaffTimeModule]);
    owner = await makeUser(app, 'hr-owner@example.com');
    accountant = await makeUser(app, 'hr-accountant@example.com');
    const t = await setUpTenant(app, owner, 'People Cafe', 'HR1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    for (const key of ['hr.basic', 'hr.attendance', 'hr.rostering']) await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    kamal = (await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER' }).expect(201)).body.id;
    nimali = (await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Nimali', role: 'WAITER' }).expect(201)).body.id;
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('tills clock people in and out; hours add up; a manager correction wins', async () => {
    const id = '01938a70-0000-7000-8000-00000000a001';
    expect((await push({ id, staffMemberId: kamal, clockInAt: '2026-12-07T03:00:00.000Z', clockOutAt: null, version: 1 })).status).toBe('APPLIED');
    let week = (await api().get(`/branches/${branchId}/attendance?from=2026-12-07&to=2026-12-13`).set(as(owner, tenantId)).expect(200)).body;
    expect(week.onShiftNow).toEqual([expect.objectContaining({ name: 'Kamal' })]);
    // Clocked out 8 hours later (version 2); an old copy arriving late is stale.
    expect((await push({ id, staffMemberId: kamal, clockInAt: '2026-12-07T03:00:00.000Z', clockOutAt: '2026-12-07T11:00:00.000Z', version: 2 })).status).toBe('APPLIED');
    expect((await push({ id, staffMemberId: kamal, clockInAt: '2026-12-07T03:00:00.000Z', clockOutAt: null, version: 1 })).status).toBe('STALE');
    expect((await push({ id: '01938a70-0000-7000-8000-00000000a002', staffMemberId: kamal, clockInAt: '2026-12-08T03:00:00.000Z', clockOutAt: '2026-12-08T02:00:00.000Z', version: 1 })).status).toBe('REJECTED');
    expect((await push({ id: '01938a70-0000-7000-8000-00000000a003', staffMemberId: 'nobody', clockInAt: '2026-12-08T03:00:00.000Z', clockOutAt: null, version: 1 })).status).toBe('REJECTED');

    week = (await api().get(`/branches/${branchId}/attendance?from=2026-12-07&to=2026-12-13`).set(as(accountant, tenantId)).expect(200)).body;
    expect(week.totals).toEqual([expect.objectContaining({ name: 'Kamal', minutes: 480, entries: 1, open: 0 })]);
    expect(week.entries[0]).toMatchObject({ date: '2026-12-07', minutes: 480, source: 'TILL' });

    const entryId = week.entries[0].id;
    await api().patch(`/attendance/${entryId}`).set(as(owner, tenantId)).send({ clockInAt: '2026-12-07T03:30:00.000Z', clockOutAt: '2026-12-07T11:00:00.000Z' }).expect(400); // needs a reason
    await api().patch(`/attendance/${entryId}`).set(as(owner, tenantId)).send({ clockInAt: '2026-12-07T03:30:00.000Z', clockOutAt: '2026-12-07T11:00:00.000Z', reason: 'Came in late, clocked early' }).expect(200);
    await api().patch(`/attendance/${entryId}`).set(as(accountant, tenantId)).send({ clockInAt: '2026-12-07T03:30:00.000Z', reason: 'x' }).expect(403);
    expect((await push({ id, staffMemberId: kamal, clockInAt: '2026-12-07T03:00:00.000Z', clockOutAt: '2026-12-07T12:00:00.000Z', version: 3 })).status).toBe('STALE');

    // Nimali forgot to clock: a manager adds it; a wrong one is voided, not deleted.
    await api().post(`/branches/${branchId}/attendance`).set(as(owner, tenantId)).send({ staffMemberId: nimali, clockInAt: '2026-12-08T04:00:00.000Z', clockOutAt: '2026-12-08T10:00:00.000Z', reason: 'Forgot to clock' }).expect(201);
    const wrong = (await api().post(`/branches/${branchId}/attendance`).set(as(owner, tenantId)).send({ staffMemberId: nimali, clockInAt: '2026-12-09T04:00:00.000Z', clockOutAt: '2026-12-09T05:00:00.000Z', reason: 'Typo' }).expect(201)).body.id;
    await api().post(`/attendance/${wrong}/void`).set(as(owner, tenantId)).send({ reason: 'Added twice' }).expect(204);
    week = (await api().get(`/branches/${branchId}/attendance?from=2026-12-07&to=2026-12-13`).set(as(owner, tenantId)).expect(200)).body;
    expect(week.totals.map((t: { name: string; minutes: number }) => [t.name, t.minutes])).toEqual([
      ['Kamal', 450],
      ['Nimali', 360],
    ]);
    expect(week.entries.find((e: { id: string }) => e.id === wrong)).toMatchObject({ voided: true, minutes: null });
  });

  it('rosters: shifts without overlaps, planned against worked hours, copy and publish', async () => {
    const s = (body: object) => api().post(`/branches/${branchId}/roster/shifts`).set(as(owner, tenantId)).send(body);
    await s({ staffMemberId: kamal, date: '2026-12-07', startTime: '08:30', endTime: '17:00', breakMinutes: 30 }).expect(201);
    await s({ staffMemberId: kamal, date: '2026-12-07', startTime: '16:00', endTime: '20:00' }).expect(409);
    await s({ staffMemberId: nimali, date: '2026-12-08', startTime: '18:00', endTime: '02:00' }).expect(201); // past midnight
    await s({ staffMemberId: nimali, date: '2026-12-09', startTime: '10:00', endTime: '11:00', breakMinutes: 60 }).expect(400);
    const week = (await api().get(`/branches/${branchId}/roster?week=2026-12-10`).set(as(accountant, tenantId)).expect(200)).body;
    expect(week.weekStart).toBe('2026-12-07');
    expect(week.published).toBe(false);
    const byName = Object.fromEntries(week.staff.map((x: { name: string; plannedMinutes: number; workedMinutes: number }) => [x.name, [x.plannedMinutes, x.workedMinutes]]));
    expect(byName.Kamal).toEqual([480, 450]);
    expect(byName.Nimali).toEqual([480, 360]);
    expect((await api().post(`/branches/${branchId}/roster/publish?week=2026-12-07`).set(as(owner, tenantId)).expect(201)).body.published).toBe(2);
    expect((await api().post(`/branches/${branchId}/roster/copy`).set(as(owner, tenantId)).send({ from: '2026-12-07', to: '2026-12-14' }).expect(201)).body.copied).toBe(2);
    await api().post(`/branches/${branchId}/roster/copy`).set(as(owner, tenantId)).send({ from: '2026-12-07', to: '2026-12-14' }).expect(409);
    const next = (await api().get(`/branches/${branchId}/roster?week=2026-12-14`).set(as(owner, tenantId)).expect(200)).body;
    expect(next.shifts.map((x: { date: string; published: boolean }) => [x.date, x.published])).toEqual([
      ['2026-12-14', false],
      ['2026-12-15', false],
    ]);
    await api().delete(`/roster/shifts/${next.shifts[0].id}`).set(as(owner, tenantId)).expect(204);
    await api().post(`/branches/${branchId}/roster/shifts`).set(as(accountant, tenantId)).send({ staffMemberId: kamal, date: '2026-12-16', startTime: '08:00', endTime: '12:00' }).expect(403);
  });

  it('leave: request, no double booking, decide once; the payroll export adds hours and leave', async () => {
    const leave = (body: object) => api().post(`/branches/${branchId}/leave`).set(as(owner, tenantId)).send(body);
    const annual = (await leave({ staffMemberId: kamal, kind: 'ANNUAL', fromDate: '2026-12-10', toDate: '2026-12-11', reason: 'Wedding' }).expect(201)).body.id;
    await leave({ staffMemberId: kamal, kind: 'SICK', fromDate: '2026-12-11', toDate: '2026-12-12' }).expect(409); // overlaps
    await leave({ staffMemberId: kamal, kind: 'CASUAL', fromDate: '2026-12-13', toDate: '2026-12-12' }).expect(400);
    await leave({ staffMemberId: kamal, kind: 'CASUAL', fromDate: '2026-12-13', toDate: '2026-12-13', days: 2 }).expect(400); // more days than the span
    const half = (await leave({ staffMemberId: nimali, kind: 'CASUAL', fromDate: '2026-12-12', toDate: '2026-12-12', days: 0.5 }).expect(201)).body.id;
    await api().post(`/branches/${branchId}/leave`).set(as(accountant, tenantId)).send({ staffMemberId: nimali, kind: 'SICK', fromDate: '2026-12-20', toDate: '2026-12-20' }).expect(403);

    let list = (await api().get(`/branches/${branchId}/leave?from=2026-12-01&to=2026-12-31`).set(as(accountant, tenantId)).expect(200)).body;
    expect(list.pending).toBe(2);
    expect(list.requests.map((r: { name: string; days: number; status: string }) => [r.name, r.days, r.status])).toEqual([
      ['Kamal', 2, 'PENDING'],
      ['Nimali', 0.5, 'PENDING'],
    ]);
    const decide = (id: string, body: object) => api().post(`/leave/${id}/decision`).set(as(owner, tenantId)).send(body);
    await decide(annual, { status: 'APPROVED' }).expect(201);
    await decide(annual, { status: 'REJECTED', note: 'Too late' }).expect(409); // decided once
    await decide(half, { status: 'REJECTED' }).expect(400); // needs a reason
    await decide(half, { status: 'REJECTED', note: 'Short staffed that day' }).expect(201);
    list = (await api().get(`/branches/${branchId}/leave?from=2026-12-01&to=2026-12-31`).set(as(owner, tenantId)).expect(200)).body;
    expect(list.requests.map((r: { status: string; decisionNote: string | null }) => [r.status, r.decisionNote])).toEqual([
      ['APPROVED', null],
      ['REJECTED', 'Short staffed that day'],
    ]);

    // Week of 7 December: rosters published in the test before; Kamal 7.5 h clocked, 8 h planned, 2 days annual leave.
    const pay = (await api().get(`/branches/${branchId}/payroll?from=2026-12-07&to=2026-12-13`).set(as(accountant, tenantId)).expect(200)).body;
    const kamalRow = pay.rows.find((r: { name: string }) => r.name === 'Kamal');
    expect(kamalRow).toMatchObject({ shiftsPlanned: 1, plannedMinutes: 480, workedMinutes: 450, differenceMinutes: -30, daysWorked: 1, openEntries: 0, leave: { ANNUAL: 2, SICK: 0 } });
    expect(pay.rows.find((r: { name: string }) => r.name === 'Nimali')).toMatchObject({ plannedMinutes: 480, workedMinutes: 360, leave: { CASUAL: 0 } });
    // Leave that runs past the period counts only the days inside it.
    expect((await api().get(`/branches/${branchId}/payroll?from=2026-12-11&to=2026-12-13`).set(as(owner, tenantId)).expect(200)).body.rows.find((r: { name: string }) => r.name === 'Kamal').leave.ANNUAL).toBe(1);
    const csv = await api().get(`/branches/${branchId}/payroll.csv?from=2026-12-07&to=2026-12-13`).set(as(accountant, tenantId)).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\r\n')[0]).toContain('Hours clocked');
    expect(csv.text).toContain('Kamal,2026-12-07,2026-12-13,1,8.00,7.50,-0.50,0.00,1,0,2,0,0,0,0,0.00,0.00,0.00');
    await api().get(`/branches/${branchId}/payroll?from=2026-10-01&to=2026-12-31`).set(as(owner, tenantId)).expect(400); // over 62 days
  });

  it('overtime by the restaurant own rules; staff meals against the allowance, put right by reversal', async () => {
    expect((await api().get('/staff-policy').set(as(owner, tenantId)).expect(200)).body).toEqual({ dailyOvertimeAfterMinutes: null, weeklyOvertimeAfterMinutes: null, mealAllowancePerDayMinor: 0 });
    await api().put('/staff-policy').set(as(accountant, tenantId)).send({ dailyOvertimeAfterMinutes: 420, weeklyOvertimeAfterMinutes: null, mealAllowancePerDayMinor: 50000 }).expect(403);
    await api().put('/staff-policy').set(as(owner, tenantId)).send({ dailyOvertimeAfterMinutes: 30, weeklyOvertimeAfterMinutes: null, mealAllowancePerDayMinor: 0 }).expect(400);
    await api().put('/staff-policy').set(as(owner, tenantId)).send({ dailyOvertimeAfterMinutes: 420, weeklyOvertimeAfterMinutes: null, mealAllowancePerDayMinor: 50000 }).expect(200);

    const meal = (body: object) => api().post(`/branches/${branchId}/staff-meals`).set(as(owner, tenantId)).send(body);
    await meal({ staffMemberId: kamal, date: '2026-12-07', valueMinor: 0 }).expect(400);
    await meal({ staffMemberId: kamal, date: '2999-01-01', valueMinor: 100 }).expect(400);
    await meal({ staffMemberId: kamal, date: '2026-12-07', valueMinor: 80000, note: 'Lunch' }).expect(201);
    const wrong = (await meal({ staffMemberId: kamal, date: '2026-12-07', valueMinor: 99900 }).expect(201)).body.id;
    await api().post(`/staff-meals/${wrong}/reverse`).set(as(owner, tenantId)).send({ reason: 'Typed twice' }).expect(201);
    await api().post(`/staff-meals/${wrong}/reverse`).set(as(owner, tenantId)).send({ reason: 'Again' }).expect(409);
    const list = (await api().get(`/branches/${branchId}/staff-meals?from=2026-12-01&to=2026-12-31`).set(as(accountant, tenantId)).expect(200)).body;
    expect(list).toHaveLength(3);
    expect(list.find((m: { id: string }) => m.id === wrong)).toMatchObject({ reversed: true });

    // Kamal: 7.5 h on 7 December with a 7 h day = 30 min overtime; meals 800 against a 500 allowance.
    const pay = (await api().get(`/branches/${branchId}/payroll?from=2026-12-07&to=2026-12-13`).set(as(accountant, tenantId)).expect(200)).body;
    expect(pay.rows.find((r: { name: string }) => r.name === 'Kamal')).toMatchObject({ overtimeMinutes: 30, mealsMinor: 80000, mealAllowanceMinor: 50000, mealsOverAllowanceMinor: 30000 });
    expect(pay.rows.find((r: { name: string }) => r.name === 'Nimali')).toMatchObject({ overtimeMinutes: 0, mealsMinor: 0 });
    const csv = await api().get(`/branches/${branchId}/payroll.csv?from=2026-12-07&to=2026-12-13`).set(as(accountant, tenantId)).expect(200);
    expect(csv.text).toContain('Kamal,2026-12-07,2026-12-13,1,8.00,7.50,-0.50,0.50,1,0,2,0,0,0,0,800.00,500.00,300.00');
  });
});
