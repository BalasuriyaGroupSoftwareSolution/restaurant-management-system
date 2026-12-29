/**
 * Phase 2, reservations: staff bookings with table clash checks, the waiting
 * list, the public booking page (slots, auto table, bot trap, rate limit)
 * and today's bookings on the till. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { TablesModule } from '../src/tables/tables.module.js';
import { ReservationsModule } from '../src/reservations/reservations.module.js';
import { TenantEntity } from '../src/tenancy/entities/tenant.entity.js';
import { localDateOf } from '../src/reservations/zoned-time.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Reservations (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let till: string;
  let slug: string;
  let small: string; // table 1, 2 seats
  let big: string; // table 2, 4 seats
  const tomorrow = localDateOf(new Date(Date.now() + 24 * 3600_000), 'Asia/Colombo');
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, AuditModule, TablesModule, ReservationsModule]);
    owner = await makeUser(app, 'rs-owner@example.com');
    cashier = await makeUser(app, 'rs-cashier@example.com');
    rival = await makeUser(app, 'rs-rival@example.com');
    const t = await setUpTenant(app, owner, 'Booking Cafe', 'BK1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    slug = (await app.get(DataSource).getRepository(TenantEntity).findOneByOrFail({ id: tenantId })).slug;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival Cafe', 'RV1')).tenantId;
    const plan = (await api().post(`/branches/${branchId}/floor-plans`).set(as(owner, tenantId)).send({ name: 'Inside' }).expect(201)).body;
    small = (await api().post(`/floor-plans/${plan.id}/tables`).set(as(owner, tenantId)).send({ label: '1', seats: 2, x: 0, y: 0 }).expect(201)).body.id;
    big = (await api().post(`/floor-plans/${plan.id}/tables`).set(as(owner, tenantId)).send({ label: '2', seats: 4, x: 2, y: 0 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('staff book tables; a table cannot hold two bookings at once; the day lists them in order', async () => {
    const book = (body: object, who = owner) => api().post(`/branches/${branchId}/reservations`).set(as(who, tenantId)).send({ date: tomorrow, guestPhone: '077 123 4567', ...body });
    const perera = (await book({ time: '19:00', partySize: 4, guestName: 'Perera', tableIds: [big], depositMinor: 500000 }, cashier).expect(201)).body;
    expect(perera).toMatchObject({ time: '19:00', date: tomorrow, tables: ['2'], status: 'BOOKED', source: 'STAFF', depositStatus: 'PAID' });
    expect(perera.reference).toMatch(/^[A-Z0-9]{6}$/);
    expect((await book({ time: '20:00', partySize: 2, guestName: 'Silva', tableIds: [big] }).expect(409)).body.message).toContain('Perera');
    await book({ time: '20:30', partySize: 2, guestName: 'Silva', tableIds: [big] }).expect(201); // after 90 minutes
    const fernando = (await book({ time: '19:15', partySize: 2, guestName: 'Fernando', tableIds: [small] }).expect(201)).body;
    await book({ time: '19:00', partySize: 2, guestName: 'Nobody', tableIds: ['nope'] }).expect(400);
    await book({ time: '25:00', partySize: 2, guestName: 'Late' }).expect(400);

    const day = (await api().get(`/branches/${branchId}/reservations?date=${tomorrow}`).set(as(cashier, tenantId)).expect(200)).body;
    expect(day.reservations.map((r: { guestName: string }) => r.guestName)).toEqual(['Perera', 'Fernando', 'Silva']);
    expect(day.covers).toBe(8);

    // Moving Fernando onto table 2 at 19:15 clashes with Perera.
    await api().patch(`/reservations/${fernando.id}`).set(as(owner, tenantId)).send({ tableIds: [big] }).expect(409);
    expect((await api().patch(`/reservations/${fernando.id}`).set(as(owner, tenantId)).send({ time: '18:00', partySize: 3 }).expect(200)).body).toMatchObject({ time: '18:00', partySize: 3 });

    // Seat, finish; no-show; a cancelled booking can be put back while its table is free.
    const status = (id: string, s: string, who = cashier) => api().post(`/reservations/${id}/status`).set(as(who, tenantId)).send({ status: s, reason: 'Called to cancel' });
    expect((await status(perera.id, 'SEATED').expect(201)).body.seatedAt).toBeTruthy();
    await status(perera.id, 'NO_SHOW').expect(400);
    expect((await status(perera.id, 'COMPLETED').expect(201)).body.status).toBe('COMPLETED');
    await status(perera.id, 'BOOKED').expect(400);
    await status(fernando.id, 'NO_SHOW').expect(201);
    await status(fernando.id, 'BOOKED').expect(201);
    expect((await status(fernando.id, 'CANCELLED').expect(201)).body.cancelReason).toBe('Called to cancel');

    // Another restaurant sees nothing.
    await api().get(`/branches/${branchId}/reservations?date=${tomorrow}`).set(as(rival, rivalTenant)).expect(404);
    await status(perera.id, 'BOOKED', rival).set(as(rival, rivalTenant)).expect(404);
  });

  it('the waiting list keeps people in order until they are seated or leave', async () => {
    const add = (guestName: string) => api().post(`/branches/${branchId}/waitlist`).set(as(cashier, tenantId)).send({ guestName, partySize: 2, quotedMinutes: 20 }).expect(201);
    const a = (await add('Wijesinghe')).body;
    await add('Jayasuriya');
    let list = (await api().get(`/branches/${branchId}/reservations?date=${tomorrow}`).set(as(cashier, tenantId)).expect(200)).body.waitlist;
    expect(list.map((w: { guestName: string; position: number }) => [w.position, w.guestName])).toEqual([[1, 'Wijesinghe'], [2, 'Jayasuriya']]);
    await api().post(`/waitlist/${a.id}/status`).set(as(cashier, tenantId)).send({ status: 'SEATED' }).expect(201);
    await api().post(`/waitlist/${a.id}/status`).set(as(cashier, tenantId)).send({ status: 'LEFT' }).expect(400);
    list = (await api().get(`/branches/${branchId}/reservations?date=${tomorrow}`).set(as(cashier, tenantId)).expect(200)).body.waitlist;
    expect(list.map((w: { guestName: string; position: number }) => [w.position, w.guestName])).toEqual([[1, 'Jayasuriya']]);
  });

  it('guests book online only when the branch allows it; tables are picked for them; bots and floods are stopped', async () => {
    const pub = `/public/reservations/${slug}/bk1`;
    await api().get(pub).expect(404);
    await api().put(`/branches/${branchId}/reservation-settings`).set(as(cashier, tenantId)).send({ onlineEnabled: true }).expect(403);
    await api().put(`/branches/${branchId}/reservation-settings`).set(as(owner, tenantId)).send({ onlineEnabled: true, firstTime: '18:00', lastTime: '18:30', slotMinutes: 30, maxPartySize: 4, guestNote: 'Smart casual' }).expect(200);
    expect((await api().get(`/branches/${branchId}/reservation-settings`).set(as(cashier, tenantId)).expect(200)).body).toMatchObject({ onlineEnabled: true, firstTime: '18:00', bookingPath: `book/${slug}/bk1` });
    expect((await api().get(pub).expect(200)).body).toMatchObject({ restaurant: 'Booking Cafe', maxPartySize: 4, guestNote: 'Smart casual', timeZone: 'Asia/Colombo' });

    // Table 2 is free at 18:00 tomorrow (Fernando moved there earlier, then cancelled); table 1 too.
    expect((await api().get(`${pub}/slots?date=${tomorrow}&party=2`).expect(200)).body).toEqual(['18:00', '18:30']);
    expect((await api().get(`${pub}/slots?date=${tomorrow}&party=5`).expect(200)).body).toEqual([]);

    const guest = { date: tomorrow, time: '18:00', guestName: 'Online Guest', guestPhone: '+94 77 999 0000' };
    expect((await api().post(pub).send({ ...guest, partySize: 2, website: 'http://spam' }).expect(201)).body).toEqual({ reference: null, accepted: true });
    const first = (await api().post(pub).send({ ...guest, partySize: 2 }).expect(201)).body;
    expect(first).toMatchObject({ restaurant: 'Booking Cafe', time: '18:00', partySize: 2 });
    const second = (await api().post(pub).send({ ...guest, guestPhone: '+94 77 999 0001', partySize: 2 }).expect(201)).body;
    expect(second.reference).not.toBe(first.reference);
    // Both tables are taken at 18:00 now (the smallest that fits went first).
    const day = (await api().get(`/branches/${branchId}/reservations?date=${tomorrow}`).set(as(owner, tenantId)).expect(200)).body;
    const onlineTables = day.reservations.filter((r: { source: string }) => r.source === 'ONLINE').map((r: { tables: string[] }) => r.tables).sort((a: string[], b: string[]) => a[0]!.localeCompare(b[0]!));
    expect(onlineTables).toEqual([['1'], ['2']]);
    expect((await api().get(`${pub}/slots?date=${tomorrow}&party=2`).expect(200)).body).toEqual([]);
    await api().post(pub).send({ ...guest, guestPhone: '+94 77 999 0002', partySize: 2 }).expect(409);
    await api().post(pub).send({ ...guest, time: '18:30', guestPhone: '+94 77 999 0003', partySize: 2 }).expect(409); // 90 minutes overlap
    // The sixth booking attempt in a minute from one address is refused.
    await api().post(pub).send({ ...guest, partySize: 2 }).expect(429);
  });

  it('the till gets the next 12 hours of bookings with the check-in', async () => {
    const soon = new Date(Date.now() + 2 * 3600_000);
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit', hour12: false }).format(soon);
    const time = `${local.slice(0, 3)}${Number(local.slice(3)) < 30 ? '00' : '30'}`;
    await api().post(`/branches/${branchId}/reservations`).set(as(owner, tenantId)).send({ date: localDateOf(soon, 'Asia/Colombo'), time, partySize: 2, guestName: 'Soon', guestPhone: '0771234567', tableIds: [small] }).expect(201);
    const me = (await api().get('/terminals/me').set('Authorization', till).expect(200)).body;
    expect(me.reservations.map((r: { guestName: string }) => r.guestName)).toContain('Soon');
    expect(me.reservations.find((r: { guestName: string }) => r.guestName === 'Soon')).toMatchObject({ partySize: 2, tableIds: [small], status: 'BOOKED' });
    expect(me.reservations.map((r: { guestName: string }) => r.guestName)).not.toContain('Online Guest'); // tomorrow
  });
});
