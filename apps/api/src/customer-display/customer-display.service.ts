import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantStatus, TerminalStatus } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { CustomerDisplayEntity, type SharedCustomerView } from './customer-display.entity.js';

/** The till sends at least once a minute. After this long without it, the bill is taken off the screen. */
export const DISPLAY_STALE_MS = 3 * 60_000;
const SEEN_EVERY_MS = 10_000;
const MAX_LINES = 200;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
const int = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : 0);

/** Checks and trims a till's view. Anything not listed here is dropped, so a till cannot put personal details on the screen by mistake. */
export function cleanCustomerView(raw: unknown): SharedCustomerView {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const names = { businessName: strOrNull(v.businessName, 120), branchName: strOrNull(v.branchName, 120) };
  if (v.kind === 'IDLE') return { kind: 'IDLE', ...names };
  if ((v.kind !== 'ORDER' && v.kind !== 'PAYING' && v.kind !== 'PAID') || !Array.isArray(v.lines) || v.lines.length > MAX_LINES) {
    throw new BadRequestException('This is not a customer display view');
  }
  return {
    kind: v.kind,
    ...names,
    currencyCode: str(v.currencyCode, 3),
    receiptNo: str(v.receiptNo, 32),
    lines: v.lines.flatMap((l: unknown) => {
      if (!l || typeof l !== 'object') return [];
      const x = l as Record<string, unknown>;
      return [{ id: str(x.id, 64), quantity: int(x.quantity), name: str(x.name, 120), detail: str(x.detail, 300), free: x.free === true, amountMinor: int(x.amountMinor) }];
    }),
    itemCount: int(v.itemCount),
    discountMinor: int(v.discountMinor),
    taxAddedMinor: int(v.taxAddedMinor),
    serviceChargeMinor: int(v.serviceChargeMinor),
    serviceChargeBasisPoints: int(v.serviceChargeBasisPoints),
    totalMinor: int(v.totalMinor),
    paidMinor: int(v.paidMinor),
    dueMinor: int(v.dueMinor),
    cashReceivedMinor: int(v.cashReceivedMinor),
    changeMinor: int(v.changeMinor),
  };
}

/**
 * A till's customer display on another phone or tablet. A tablet till has no
 * second monitor, so it sends what the customer may see here and the other
 * screen reads it with the token from its link.
 */
@Injectable()
export class CustomerDisplayService {
  constructor(private readonly dataSource: DataSource) {}

  private rows() {
    return this.dataSource.getRepository(CustomerDisplayEntity);
  }

  /** A new link for this till's display. A screen on the old link stops working. */
  async connect(terminal: TerminalEntity): Promise<{ token: string }> {
    const token = randomBytes(32).toString('base64url');
    await this.rows().query(
      `INSERT INTO customer_display (id, "tenantId", "terminalId", "tokenHash") VALUES ($1, $2, $3, $4)
       ON CONFLICT ("tenantId", "terminalId") DO UPDATE SET "tokenHash" = EXCLUDED."tokenHash", view = NULL, "receivedAt" = NULL, "lastSeenAt" = NULL, "updatedAt" = now()`,
      [generateShortId(), terminal.tenantId, terminal.id, hash(token)],
    );
    return { token };
  }

  async disconnect(terminal: TerminalEntity): Promise<void> {
    await this.rows().delete({ tenantId: terminal.tenantId, terminalId: terminal.id });
  }

  /** What the till shows now. Answers whether a screen is connected and when it last asked. */
  async push(terminal: TerminalEntity, raw: unknown): Promise<{ connected: boolean; lastSeenAt: string | null }> {
    const view = cleanCustomerView(raw);
    const where = { tenantId: terminal.tenantId, terminalId: terminal.id };
    const done = await this.rows().update(where, { view, receivedAt: new Date() });
    if (!done.affected) return { connected: false, lastSeenAt: null };
    const row = await this.rows().findOneBy(where);
    return { connected: !!row, lastSeenAt: row?.lastSeenAt?.toISOString() ?? null };
  }

  /** The screen facing the customer. */
  async view(token: string | undefined): Promise<SharedCustomerView> {
    if (!token || token.length > 100) throw new UnauthorizedException('This screen is not connected');
    const row = await this.rows().findOneBy({ tokenHash: hash(token) });
    if (!row) throw new UnauthorizedException('This screen is not connected');
    const till = await this.dataSource.getRepository(TerminalEntity).findOneBy({ id: row.terminalId, tenantId: row.tenantId });
    // A till reported lost or switched off must not keep a screen open.
    if (till?.status !== TerminalStatus.ACTIVE) throw new UnauthorizedException('This screen is not connected');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneBy({ id: row.tenantId });
    if (!tenant || tenant.status === TenantStatus.SUSPENDED) throw new ForbiddenException('This restaurant is suspended in DineFlow Cloud');
    const now = Date.now();
    if (!row.lastSeenAt || now - row.lastSeenAt.getTime() > SEEN_EVERY_MS) await this.rows().update({ id: row.id }, { lastSeenAt: new Date(now) });
    const idle: SharedCustomerView = { kind: 'IDLE', businessName: row.view?.businessName ?? null, branchName: row.view?.branchName ?? null };
    return row.view && row.receivedAt && now - row.receivedAt.getTime() < DISPLAY_STALE_MS ? row.view : idle;
  }
}
