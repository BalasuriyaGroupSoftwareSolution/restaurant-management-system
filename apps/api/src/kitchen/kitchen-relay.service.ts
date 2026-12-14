import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource, IsNull, MoreThanOrEqual } from 'typeorm';
import { FeatureKey, TenantStatus } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { KitchenService } from './kitchen.service.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { KitchenRelayEntity, KitchenScreenEntity, type RelayTicket } from './kitchen-relay.entities.js';

const STEPS: RelayTicket['status'][] = ['NEW', 'PREPARING', 'READY', 'DONE'];
/** A till that has not sent for this long is treated as gone; its tickets stop showing. */
export const RELAY_STALE_MS = 2 * 60_000;
const MAX_TICKETS = 300;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** Checks and trims one ticket from a till. */
export function cleanRelayTicket(raw: unknown): RelayTicket | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const id = str(t.id, 64);
  const status = str(t.status, 12) as RelayTicket['status'];
  const createdAt = iso(t.createdAt);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !STEPS.includes(status) || !Array.isArray(t.lines) || !createdAt) return null;
  return {
    id,
    orderId: str(t.orderId, 64),
    station: str(t.station, 40) || 'MAIN',
    number: typeof t.number === 'number' && Number.isInteger(t.number) ? t.number : 0,
    kind: t.kind === 'CANCEL' ? 'CANCEL' : 'NEW',
    status,
    createdAt,
    startedAt: iso(t.startedAt),
    readyAt: iso(t.readyAt),
    receiptNo: str(t.receiptNo, 32),
    channel: str(t.channel, 16) || 'DINE_IN',
    tableLabel: strOrNull(t.tableLabel, 40),
    customerName: strOrNull(t.customerName, 120),
    lines: (t.lines as unknown[]).slice(0, 100).flatMap((l) => {
      if (!l || typeof l !== 'object') return [];
      const x = l as Record<string, unknown>;
      return [
        {
          id: str(x.id, 64),
          quantity: typeof x.quantity === 'number' && Number.isFinite(x.quantity) ? x.quantity : 0,
          name: str(x.name, 120),
          variantName: strOrNull(x.variantName, 60),
          modifiers: Array.isArray(x.modifiers) ? x.modifiers.slice(0, 20).map((m) => str(m, 80)) : [],
          note: strOrNull(x.note, 300),
          voided: x.voided === true,
        },
      ];
    }),
  };
}

/**
 * Kitchen screens through the cloud (branch hub fallback): tills send their
 * open kitchen tickets here every few seconds, and screens paired in the
 * portal read and bump them, so the kitchen keeps working when the shop
 * network or the hub till is down but the internet is up.
 */
@Injectable()
export class KitchenRelayService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly entitlements: EntitlementsService,
    private readonly kitchen: KitchenService,
    private readonly audit: AuditService,
  ) {}

  // ---------- screens (portal) ----------

  async screens(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const rows = await this.dataSource.getRepository(KitchenScreenEntity).find({ where: { tenantId: ctx.tenantId, branchId, revokedAt: IsNull() }, order: { createdAt: 'ASC' } });
    const tills = await this.dataSource.getRepository(KitchenRelayEntity).find({ where: { tenantId: ctx.tenantId, branchId, receivedAt: MoreThanOrEqual(new Date(Date.now() - RELAY_STALE_MS)) } });
    return { screens: rows.map((s) => ({ id: s.id, name: s.name, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt?.toISOString() ?? null })), sendingTills: tills.length };
  }

  /** A new screen; the token is shown once, inside the link the screen opens. */
  async createScreen(ctx: TenantContext, branchId: string, name: string) {
    assertBranchAccess(ctx, branchId);
    if (!(await this.dataSource.getRepository(BranchEntity).existsBy({ tenantId: ctx.tenantId, id: branchId }))) throw new NotFoundException('Branch not found');
    const clean = name.trim().slice(0, 40) || 'Kitchen screen';
    const token = randomBytes(32).toString('base64url');
    const screen = await this.dataSource.transaction(async (m) => {
      const s = await m.save(m.create(KitchenScreenEntity, { tenantId: ctx.tenantId, branchId, name: clean, tokenHash: hash(token), createdBy: ctx.userId, lastSeenAt: null, revokedAt: null }));
      await this.audit.record(ctx, { action: 'kitchen.screen.create', entityType: 'kitchen_screen', entityId: s.id, detail: { name: clean, branchId } }, m);
      return s;
    });
    return { id: screen.id, name: screen.name, token };
  }

  async revokeScreen(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const s = await m.findOne(KitchenScreenEntity, { where: { tenantId: ctx.tenantId, id, revokedAt: IsNull() } });
      if (!s) throw new NotFoundException('Screen not found');
      assertBranchAccess(ctx, s.branchId);
      s.revokedAt = new Date();
      await m.save(s);
      await this.audit.record(ctx, { action: 'kitchen.screen.revoke', entityType: 'kitchen_screen', entityId: id, detail: { name: s.name } }, m);
    });
  }

  // ---------- tills ----------

  /** A till's open tickets; returns the bumps screens made that it should take on. */
  async push(terminal: TerminalEntity, raw: unknown) {
    if (!(await this.entitlements.has(terminal.tenantId, FeatureKey.KDS_BASIC))) return { enabled: false, statuses: [] };
    if (!Array.isArray(raw)) throw new BadRequestException('Send tickets as a list');
    if (raw.length > MAX_TICKETS) throw new BadRequestException('Too many tickets');
    const tickets = raw.map(cleanRelayTicket).filter((t): t is RelayTicket => !!t);
    return this.dataSource.transaction(async (m) => {
      await m.query(
        `INSERT INTO kitchen_relay (id, "tenantId", "branchId", "terminalId", tickets, pending, "receivedAt") VALUES ($1, $2, $3, $4, '[]', '{}', now())
         ON CONFLICT ("tenantId", "terminalId") DO NOTHING`,
        [generateShortId(), terminal.tenantId, terminal.branchId, terminal.id],
      );
      const row = await m.findOneOrFail(KitchenRelayEntity, { where: { tenantId: terminal.tenantId, terminalId: terminal.id }, lock: { mode: 'pessimistic_write' } });
      const ids = new Set(tickets.map((t) => t.id));
      const pending = { ...row.pending };
      for (const t of tickets) if (pending[t.id] === t.status) delete pending[t.id];
      for (const id of Object.keys(pending)) if (!ids.has(id)) delete pending[id];
      await m.update(KitchenRelayEntity, { id: row.id }, { branchId: terminal.branchId, tickets, pending, receivedAt: new Date() });
      return { enabled: true, statuses: Object.entries(pending).map(([ticketId, status]) => ({ ticketId, status })) };
    });
  }

  // ---------- screens (kitchen) ----------

  /** The screen for this token, if it is still connected and the restaurant may use it. */
  async screen(token: string | undefined) {
    if (!token || token.length > 100) throw new UnauthorizedException('This screen is not connected');
    const s = await this.dataSource.getRepository(KitchenScreenEntity).findOneBy({ tokenHash: hash(token), revokedAt: IsNull() });
    if (!s) throw new UnauthorizedException('This screen is not connected');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneBy({ id: s.tenantId });
    if (!tenant || tenant.status === TenantStatus.SUSPENDED) throw new ForbiddenException('This restaurant is suspended in DineFlow Cloud');
    if (!(await this.entitlements.has(s.tenantId, FeatureKey.KDS_BASIC))) throw new ForbiddenException('Kitchen display is not part of this restaurant’s plan');
    if (!s.lastSeenAt || Date.now() - s.lastSeenAt.getTime() > 60_000) await this.dataSource.getRepository(KitchenScreenEntity).update({ id: s.id }, { lastSeenAt: new Date() });
    return s;
  }

  async screenTickets(token: string | undefined, station?: string) {
    const s = await this.screen(token);
    const rows = await this.dataSource.getRepository(KitchenRelayEntity).find({ where: { tenantId: s.tenantId, branchId: s.branchId, receivedAt: MoreThanOrEqual(new Date(Date.now() - RELAY_STALE_MS)) } });
    const out: (RelayTicket & { printed: boolean; doneAt: null; lineIds: string[] })[] = [];
    for (const r of rows) {
      for (const t of r.tickets) {
        const status = r.pending[t.id] ?? t.status;
        if (status === 'DONE' || (station && t.station !== station)) continue;
        out.push({ ...t, status, printed: false, doneAt: null, lineIds: [] });
      }
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async screenStations(token: string | undefined) {
    const s = await this.screen(token);
    const named = await this.kitchen.forTill(s.tenantId, s.branchId);
    const seen = new Set(named.map((n) => n.code));
    const fromTickets = [...new Set((await this.screenTickets(token)).map((t) => t.station))].filter((c) => !seen.has(c)).map((code) => ({ code, name: code, targetMinutes: 20 }));
    return [...named.map((n) => ({ code: n.code, name: n.name, targetMinutes: n.targetMinutes })), ...fromTickets];
  }

  /** A screen bumped a ticket: one step at a time; the till takes it on at its next send. */
  async screenBump(token: string | undefined, ticketId: string, status: string) {
    const s = await this.screen(token);
    if (!STEPS.includes(status as RelayTicket['status'])) throw new BadRequestException('Status: NEW, PREPARING, READY or DONE');
    return this.dataSource.transaction(async (m) => {
      const rows = await m.find(KitchenRelayEntity, { where: { tenantId: s.tenantId, branchId: s.branchId }, lock: { mode: 'pessimistic_write' } });
      const row = rows.find((r) => r.tickets.some((t) => t.id === ticketId));
      if (!row) throw new NotFoundException('Ticket not found');
      const t = row.tickets.find((x) => x.id === ticketId)!;
      const current = row.pending[ticketId] ?? t.status;
      const from = STEPS.indexOf(current);
      const to = STEPS.indexOf(status as RelayTicket['status']);
      if (Math.abs(to - from) !== 1) throw new ConflictException(`A ticket cannot go from ${current} to ${status}`);
      await m.update(KitchenRelayEntity, { id: row.id }, { pending: { ...row.pending, [ticketId]: status as RelayTicket['status'] } });
      return { ...t, status, printed: false, doneAt: null, lineIds: [] };
    });
  }
}
