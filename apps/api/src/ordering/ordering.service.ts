import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource, In, IsNull, MoreThanOrEqual, type EntityManager } from 'typeorm';
import bcrypt from 'bcryptjs';
import { FeatureKey, TenantStatus, type BranchMenu } from '@dineflow/shared-types';
import { calculateOrder, type PriceMode, type TaxCategory } from '@dineflow/tax-core';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { StaffMemberEntity } from '../tenancy/entities/staff-member.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { BranchMenuService } from '../catalog/pricing/branch-menu.service.js';
import { TAX_PACKS } from '../catalog/tax/tax-pack.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { AuditService } from '../audit/audit.service.js';
import { localDateOf } from '../reservations/zoned-time.js';
import { DeliveryJobEntity, DeliveryZoneEntity, IncomingOrderEntity, OrderingDeviceEntity, OrderingSettingsEntity, type IncomingLine, type IncomingSource } from './ordering.entities.js';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const MAX_LINES = 50;
const MAX_QUANTITY = 99;
const PIN_TRIES = 5;
const PIN_LOCK_MS = 15 * 60_000;
/** Orders no till took within this long are shown as missed, never silently dropped. */
export const STALE_INCOMING_MS = 60 * 60_000;
export const PREFIX: Record<IncomingSource, string> = { ONLINE: 'O', KIOSK: 'K', WAITER: 'W' };

export interface LineChoice {
  productId: string;
  variantId?: string | null;
  modifierIds?: string[];
  quantity: number;
  note?: string | null;
}
export interface PlaceInput {
  channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  lines: LineChoice[];
  customerName?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  deliveryZoneId?: string | null;
  tableLabel?: string | null;
  note?: string | null;
}
type Place = { tenant: TenantEntity; branch: BranchEntity };

const clean = (v: string | null | undefined, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Phase 6, digital ordering: the online store, kiosks and waiter phones
 * place orders here, and the branch's tills take them in. The till stays
 * the source of truth: it makes the receipt, sends the kitchen tickets and
 * takes the money, exactly as for an order typed on the till.
 */
@Injectable()
export class OrderingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly menus: BranchMenuService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
  ) {}

  // ---------- settings (portal) ----------

  private async branch(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const b = await this.dataSource.getRepository(BranchEntity).findOneBy({ tenantId: ctx.tenantId, id: branchId });
    if (!b) throw new NotFoundException('Branch not found');
    return b;
  }

  async settings(ctx: TenantContext, branchId: string) {
    const b = await this.branch(ctx, branchId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    return { ...this.view(await this.settingsOf(ctx.tenantId, branchId)), storePath: `order/${tenant.slug}/${b.code.toLowerCase()}` };
  }

  private async settingsOf(tenantId: string, branchId: string, m: EntityManager = this.dataSource.manager) {
    return (await m.findOne(OrderingSettingsEntity, { where: { tenantId, branchId } })) ?? m.create(OrderingSettingsEntity, { tenantId, branchId, onlineEnabled: false, pickupEnabled: true, deliveryEnabled: false, minOrderMinor: 0, prepMinutes: 20, customerNote: null });
  }

  private view(s: OrderingSettingsEntity) {
    return { onlineEnabled: s.onlineEnabled, pickupEnabled: s.pickupEnabled, deliveryEnabled: s.deliveryEnabled, minOrderMinor: s.minOrderMinor, prepMinutes: s.prepMinutes, customerNote: s.customerNote };
  }

  async saveSettings(ctx: TenantContext, branchId: string, input: { onlineEnabled: boolean; pickupEnabled: boolean; deliveryEnabled: boolean; minOrderMinor: number; prepMinutes: number; customerNote?: string | null }) {
    await this.branch(ctx, branchId);
    if (input.deliveryEnabled && !(await this.entitlements.has(ctx.tenantId, FeatureKey.DELIVERY))) throw new ForbiddenException('Delivery management is not part of your plan');
    if (input.onlineEnabled && !input.pickupEnabled && !input.deliveryEnabled) throw new BadRequestException('Offer pickup, delivery or both');
    return this.dataSource.transaction(async (m) => {
      const s = await this.settingsOf(ctx.tenantId, branchId, m);
      Object.assign(s, { onlineEnabled: input.onlineEnabled, pickupEnabled: input.pickupEnabled, deliveryEnabled: input.deliveryEnabled, minOrderMinor: input.minOrderMinor, prepMinutes: input.prepMinutes, customerNote: clean(input.customerNote, 300) });
      await m.save(s);
      await this.audit.record(ctx, { action: 'ordering.settings', entityType: 'branch', entityId: branchId, detail: this.view(s) }, m);
      return this.view(s);
    });
  }

  // ---------- kiosks and waiter phones (portal) ----------

  async devices(ctx: TenantContext, branchId: string) {
    await this.branch(ctx, branchId);
    const rows = await this.dataSource.getRepository(OrderingDeviceEntity).find({ where: { tenantId: ctx.tenantId, branchId, revokedAt: IsNull() }, order: { createdAt: 'ASC' } });
    return rows.map((d) => ({ id: d.id, kind: d.kind, name: d.name, lastSeenAt: d.lastSeenAt?.toISOString() ?? null, createdAt: d.createdAt.toISOString() }));
  }

  async createDevice(ctx: TenantContext, branchId: string, kind: 'KIOSK' | 'WAITER', name: string) {
    await this.branch(ctx, branchId);
    const key = kind === 'KIOSK' ? FeatureKey.KIOSK : FeatureKey.WAITER;
    const current = await this.dataSource.getRepository(OrderingDeviceEntity).countBy({ tenantId: ctx.tenantId, kind, revokedAt: IsNull() });
    await this.entitlements.assertLimit(ctx.tenantId, key, kind === 'KIOSK' ? 'maxKiosks' : 'maxDevices', 1, { current, label: kind === 'KIOSK' ? 'kiosks' : 'waiter devices' });
    const token = randomBytes(32).toString('base64url');
    const label = name.trim().slice(0, 40) || (kind === 'KIOSK' ? 'Kiosk' : 'Waiter phone');
    const d = await this.dataSource.transaction(async (m) => {
      const row = await m.save(m.create(OrderingDeviceEntity, { tenantId: ctx.tenantId, branchId, kind, name: label, tokenHash: hash(token), createdBy: ctx.userId, lastSeenAt: null, failedPins: 0, lockedUntil: null, revokedAt: null }));
      await this.audit.record(ctx, { action: 'ordering.device.create', entityType: 'ordering_device', entityId: row.id, detail: { kind, name: label, branchId } }, m);
      return row;
    });
    return { id: d.id, kind, name: d.name, token };
  }

  async revokeDevice(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const d = await m.findOne(OrderingDeviceEntity, { where: { tenantId: ctx.tenantId, id, revokedAt: IsNull() } });
      if (!d) throw new NotFoundException('Device not found');
      assertBranchAccess(ctx, d.branchId);
      d.revokedAt = new Date();
      await m.save(d);
      await this.audit.record(ctx, { action: 'ordering.device.revoke', entityType: 'ordering_device', entityId: id, detail: { name: d.name, kind: d.kind } }, m);
    });
  }

  /** Orders that came in, for the portal (today by default). */
  async incomingForBranch(ctx: TenantContext, branchId: string, date?: string) {
    const b = await this.branch(ctx, branchId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const tz = b.timeZone ?? tenant.timeZone;
    const day = date ?? localDateOf(new Date(), tz);
    const since = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 3600_000);
    const rows = await this.dataSource.getRepository(IncomingOrderEntity).find({ where: { tenantId: ctx.tenantId, branchId, placedAt: MoreThanOrEqual(since) }, order: { placedAt: 'DESC' }, take: 300 });
    return rows.filter((r) => localDateOf(r.placedAt, tz) === day).map((r) => this.incomingView(r));
  }

  private incomingView(r: IncomingOrderEntity) {
    return {
      id: r.id,
      number: `${PREFIX[r.source]}-${r.number}`,
      source: r.source,
      channel: r.channel,
      status: r.status,
      tableLabel: r.tableLabel,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      deliveryAddress: r.deliveryAddress,
      deliveryFeeMinor: r.deliveryFeeMinor,
      note: r.note,
      lines: r.lines,
      totalMinor: r.totalMinor,
      rejectReason: r.rejectReason,
      receiptNo: r.receiptNo,
      placedAt: r.placedAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      missed: r.status === 'NEW' && Date.now() - r.placedAt.getTime() > STALE_INCOMING_MS,
    };
  }

  // ---------- pricing ----------

  /** Checks each choice against the branch menu and prices it like the till does. */
  private price(menu: BranchMenu, countryCode: string, date: string, choices: LineChoice[]): { lines: IncomingLine[]; totalMinor: number } {
    if (!Array.isArray(choices) || choices.length === 0) throw new BadRequestException('Add something to the order');
    if (choices.length > MAX_LINES) throw new BadRequestException(`At most ${MAX_LINES} lines`);
    const pack = TAX_PACKS.get(countryCode);
    if (!pack) throw new BadRequestException('This restaurant cannot take orders yet');
    const lines: (IncomingLine & { priceMode: string; taxCategory: string })[] = [];
    for (const c of choices) {
      const p = menu.products.find((x) => x.id === c.productId);
      if (!p) throw new BadRequestException('An item is not on the menu any more');
      if (!Number.isInteger(c.quantity) || c.quantity < 1 || c.quantity > MAX_QUANTITY) throw new BadRequestException(`Quantity must be 1 to ${MAX_QUANTITY}`);
      let unit = p.priceMinor;
      let variantName: string | null = null;
      if (p.variants.length) {
        const v = p.variants.find((x) => x.id === c.variantId);
        if (!v) throw new BadRequestException(`Choose a size for ${p.name}`);
        unit = v.priceMinor;
        variantName = v.name;
      } else if (c.variantId) throw new BadRequestException(`${p.name} has no sizes`);
      const chosen = c.modifierIds ?? [];
      if (new Set(chosen).size !== chosen.length) throw new BadRequestException('The same extra was chosen twice');
      const mods: { id: string; name: string; priceMinor: number }[] = [];
      for (const gid of p.modifierGroupIds) {
        const g = menu.modifierGroups.find((x) => x.id === gid);
        if (!g) continue;
        const picked = g.modifiers.filter((x) => chosen.includes(x.id));
        if (picked.length < g.minSelect || picked.length > g.maxSelect) throw new BadRequestException(`${p.name}, ${g.name}: choose ${g.minSelect === g.maxSelect ? g.minSelect : `${g.minSelect} to ${g.maxSelect}`}`);
        mods.push(...picked);
      }
      if (mods.length !== chosen.length) throw new BadRequestException('An extra does not belong to its item');
      unit += mods.reduce((s, x) => s + x.priceMinor, 0);
      lines.push({ productId: p.id, variantId: c.variantId ?? null, modifierIds: mods.map((x) => x.id), quantity: c.quantity, note: clean(c.note, 200), name: p.name, variantName, modifiers: mods.map((x) => x.name), unitPriceMinor: unit, totalMinor: 0, priceMode: p.priceMode, taxCategory: p.taxCategory });
    }
    const r = calculateOrder(pack, { date, lines: lines.map((l, i) => ({ id: String(i), quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, priceMode: l.priceMode as PriceMode, taxCategory: l.taxCategory as TaxCategory })) });
    return {
      lines: lines.map(({ priceMode: _pm, taxCategory: _tc, ...l }, i) => ({ ...l, totalMinor: r.lines[i]!.totalMinor })),
      totalMinor: r.totalMinor,
    };
  }

  /** Saves a new order with the branch's next number. */
  private async place(place: Place, source: IncomingSource, input: PlaceInput, extra: { deviceId?: string; staffMemberId?: string; trackingHash?: string; deliveryFeeMinor?: number; deliveryZoneId?: string | null; check?: (totalMinor: number) => void }) {
    const tz = place.branch.timeZone ?? place.tenant.timeZone;
    const menu = await this.menus.menuForBranch(place.tenant.id, place.branch.id, place.tenant.currencyCode);
    const priced = this.price(menu, place.tenant.countryCode, localDateOf(new Date(), tz), input.lines);
    extra.check?.(priced.totalMinor);
    return this.dataSource.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`incoming:${place.tenant.id}:${place.branch.id}`]);
      const [row] = (await m.query(`SELECT coalesce(max(number), 0) + 1 AS n FROM incoming_order WHERE "tenantId" = $1 AND "branchId" = $2`, [place.tenant.id, place.branch.id])) as { n: number }[];
      const o = await m.save(
        m.create(IncomingOrderEntity, {
          tenantId: place.tenant.id,
          branchId: place.branch.id,
          source,
          number: Number(row!.n),
          deviceId: extra.deviceId ?? null,
          staffMemberId: extra.staffMemberId ?? null,
          channel: input.channel,
          tableLabel: clean(input.tableLabel, 40),
          customerName: clean(input.customerName, 120),
          customerPhone: clean(input.customerPhone, 30),
          deliveryAddress: input.channel === 'DELIVERY' ? clean(input.deliveryAddress, 300) : null,
          deliveryZoneId: extra.deliveryZoneId ?? null,
          deliveryFeeMinor: extra.deliveryFeeMinor ?? 0,
          note: clean(input.note, 300),
          lines: priced.lines,
          totalMinor: priced.totalMinor,
          status: 'NEW',
          rejectReason: null,
          terminalId: null,
          posOrderId: null,
          receiptNo: null,
          trackingHash: extra.trackingHash ?? null,
          placedAt: new Date(),
          decidedAt: null,
        }),
      );
      return o;
    });
  }

  // ---------- the online store (public) ----------

  private async store(slug: string, branchCode: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { slug } });
    const branch = tenant ? await this.dataSource.getRepository(BranchEntity).findOne({ where: { tenantId: tenant.id, code: branchCode.toUpperCase() } }) : null;
    const open = tenant && branch && tenant.status !== TenantStatus.SUSPENDED && (await this.entitlements.has(tenant.id, FeatureKey.ONLINE_ORDERING));
    const settings = open ? await this.settingsOf(tenant.id, branch.id) : null;
    if (!tenant || !branch || !settings?.onlineEnabled) throw new NotFoundException('Online ordering is not open for this restaurant');
    const delivery = settings.deliveryEnabled && (await this.entitlements.has(tenant.id, FeatureKey.DELIVERY));
    return { tenant, branch, settings, delivery };
  }

  async publicStore(slug: string, branchCode: string) {
    const s = await this.store(slug, branchCode);
    const menu = await this.menus.menuForBranch(s.tenant.id, s.branch.id, s.tenant.currencyCode);
    const zones = s.delivery ? await this.dataSource.getRepository(DeliveryZoneEntity).find({ where: { tenantId: s.tenant.id, branchId: s.branch.id, active: true }, order: { name: 'ASC' } }) : [];
    return {
      restaurant: s.tenant.name,
      branch: s.branch.name,
      currencyCode: s.tenant.currencyCode,
      pickup: s.settings.pickupEnabled,
      delivery: s.delivery,
      minOrderMinor: s.settings.minOrderMinor,
      prepMinutes: s.settings.prepMinutes,
      customerNote: s.settings.customerNote,
      zones: zones.map((z) => ({ id: z.id, name: z.name, areas: z.areas, feeMinor: z.feeMinor, minOrderMinor: z.minOrderMinor })),
      menu: publicMenu(menu),
    };
  }

  async publicPlace(slug: string, branchCode: string, input: PlaceInput) {
    const s = await this.store(slug, branchCode);
    if (!clean(input.customerName, 120) || !/^[+0-9 ()-]{7,20}$/.test(input.customerPhone ?? '')) throw new BadRequestException('Give your name and a phone number the restaurant can call');
    let fee = 0;
    let zoneId: string | null = null;
    let minOrder = s.settings.minOrderMinor;
    if (input.channel === 'DELIVERY') {
      if (!s.delivery) throw new BadRequestException('This restaurant does not deliver online');
      if (!clean(input.deliveryAddress, 300)) throw new BadRequestException('Give the delivery address');
      const zone = input.deliveryZoneId ? await this.dataSource.getRepository(DeliveryZoneEntity).findOneBy({ tenantId: s.tenant.id, branchId: s.branch.id, id: input.deliveryZoneId, active: true }) : null;
      if (!zone) throw new BadRequestException('Choose your delivery area');
      fee = zone.feeMinor;
      zoneId = zone.id;
      minOrder = Math.max(minOrder, zone.minOrderMinor);
    } else if (input.channel === 'TAKEAWAY') {
      if (!s.settings.pickupEnabled) throw new BadRequestException('This restaurant does not offer pickup online');
    } else throw new BadRequestException('Choose pickup or delivery');
    const token = randomBytes(24).toString('base64url');
    const check = (total: number) => {
      if (total < minOrder) throw new BadRequestException(`The smallest order is ${s.tenant.currencyCode} ${(minOrder / 100).toFixed(2)}`);
    };
    const o = await this.place(s, 'ONLINE', input, { trackingHash: hash(token), deliveryFeeMinor: fee, deliveryZoneId: zoneId, check });
    return { number: `${PREFIX.ONLINE}-${o.number}`, trackingToken: token, totalMinor: o.totalMinor, deliveryFeeMinor: fee, prepMinutes: s.settings.prepMinutes };
  }

  /** What a customer sees on their tracking link. */
  async track(token: string) {
    if (!token || token.length > 64) throw new NotFoundException('Order not found');
    const o = await this.dataSource.getRepository(IncomingOrderEntity).findOneBy({ trackingHash: hash(token) });
    if (!o) throw new NotFoundException('Order not found');
    const branch = await this.dataSource.getRepository(BranchEntity).findOneByOrFail({ id: o.branchId });
    return { number: `${PREFIX[o.source]}-${o.number}`, branch: branch.name, channel: o.channel, placedAt: o.placedAt.toISOString(), totalMinor: o.totalMinor, deliveryFeeMinor: o.deliveryFeeMinor, lines: o.lines.map((l) => ({ name: l.name, variantName: l.variantName, modifiers: l.modifiers, quantity: l.quantity, totalMinor: l.totalMinor })), ...(await this.progress(o)) };
  }

  /** Where an order has got to, from the till's own copy once it took the order. */
  async progress(o: IncomingOrderEntity): Promise<{ stage: 'WAITING' | 'DECLINED' | 'PREPARING' | 'READY' | 'ON_THE_WAY' | 'COMPLETED' | 'MISSED'; reason: string | null }> {
    if (o.status === 'REJECTED' || o.status === 'CANCELLED') return { stage: 'DECLINED', reason: o.rejectReason };
    if (o.status === 'NEW') return { stage: Date.now() - o.placedAt.getTime() > STALE_INCOMING_MS ? 'MISSED' : 'WAITING', reason: null };
    if (o.channel === 'DELIVERY') {
      const job = await this.dataSource.getRepository(DeliveryJobEntity).findOneBy({ tenantId: o.tenantId, incomingOrderId: o.id });
      if (job?.status === 'DELIVERED') return { stage: 'COMPLETED', reason: null };
      if (job?.status === 'PICKED_UP') return { stage: 'ON_THE_WAY', reason: null };
    }
    const sale = o.posOrderId ? await this.dataSource.getRepository(SalesOrderEntity).findOne({ where: { tenantId: o.tenantId, posOrderId: o.posOrderId }, select: { id: true, status: true, snapshot: true } }) : null;
    if (sale?.status === 'PAID' && o.channel !== 'DELIVERY') return { stage: 'COMPLETED', reason: null };
    if (sale?.status === 'VOIDED' || sale?.status === 'REFUNDED') return { stage: 'DECLINED', reason: 'Cancelled by the restaurant' };
    const tickets = (sale?.snapshot.kitchenTickets ?? []).filter((t) => t.kind === 'NEW');
    if (tickets.length && tickets.every((t) => t.readyAt)) return { stage: 'READY', reason: null };
    return { stage: 'PREPARING', reason: null };
  }

  // ---------- kiosks and waiter phones (device link) ----------

  async device(token: string | undefined, kind?: 'KIOSK' | 'WAITER') {
    if (!token || token.length > 100) throw new UnauthorizedException('This device is not connected');
    const d = await this.dataSource.getRepository(OrderingDeviceEntity).findOneBy({ tokenHash: hash(token), revokedAt: IsNull() });
    if (!d || (kind && d.kind !== kind)) throw new UnauthorizedException('This device is not connected');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: d.tenantId });
    if (tenant.status === TenantStatus.SUSPENDED) throw new ForbiddenException('This restaurant is suspended in DineFlow Cloud');
    if (!(await this.entitlements.has(d.tenantId, d.kind === 'KIOSK' ? FeatureKey.KIOSK : FeatureKey.WAITER))) throw new ForbiddenException(d.kind === 'KIOSK' ? 'The kiosk is not part of this restaurant’s plan' : 'The waiter app is not part of this restaurant’s plan');
    const branch = await this.dataSource.getRepository(BranchEntity).findOneByOrFail({ id: d.branchId });
    if (!d.lastSeenAt || Date.now() - d.lastSeenAt.getTime() > 60_000) await this.dataSource.getRepository(OrderingDeviceEntity).update({ id: d.id }, { lastSeenAt: new Date() });
    return { d, tenant, branch };
  }

  async deviceInfo(token: string | undefined) {
    const { d, tenant, branch } = await this.device(token);
    const menu = await this.menus.menuForBranch(tenant.id, branch.id, tenant.currencyCode);
    const staff =
      d.kind === 'WAITER'
        ? (await this.dataSource.getRepository(StaffMemberEntity).find({ where: { tenantId: tenant.id, active: true }, order: { displayName: 'ASC' } }))
            .filter((s) => (s.branchId === null || s.branchId === branch.id) && s.pinHash && s.role !== 'ACCOUNTANT' && s.role !== 'KITCHEN')
            .map((s) => ({ id: s.id, name: s.displayName }))
        : [];
    return { kind: d.kind, name: d.name, restaurant: tenant.name, branch: branch.name, currencyCode: tenant.currencyCode, staff, menu: publicMenu(menu) };
  }

  /** A waiter's PIN, checked in the cloud; five wrong in a row lock the device for 15 minutes. */
  private async checkPin(d: OrderingDeviceEntity, staffId: string | undefined, pin: string | undefined) {
    if (d.lockedUntil && d.lockedUntil.getTime() > Date.now()) throw new ForbiddenException('Too many wrong PINs. Try again in a few minutes.');
    const staff = staffId ? await this.dataSource.getRepository(StaffMemberEntity).findOneBy({ tenantId: d.tenantId, id: staffId, active: true }) : null;
    const ok = !!staff?.pinHash && (staff.branchId === null || staff.branchId === d.branchId) && /^\d{4,8}$/.test(pin ?? '') && (await bcrypt.compare(pin!, staff.pinHash));
    const repo = this.dataSource.getRepository(OrderingDeviceEntity);
    if (!ok) {
      const failed = d.failedPins + 1;
      await repo.update({ id: d.id }, failed >= PIN_TRIES ? { failedPins: 0, lockedUntil: new Date(Date.now() + PIN_LOCK_MS) } : { failedPins: failed });
      throw new UnauthorizedException(failed >= PIN_TRIES ? 'Too many wrong PINs. Try again in 15 minutes.' : 'Wrong PIN');
    }
    if (d.failedPins) await repo.update({ id: d.id }, { failedPins: 0, lockedUntil: null });
    return staff;
  }

  async waiterSignIn(token: string | undefined, staffId: string, pin: string) {
    const { d } = await this.device(token, 'WAITER');
    const s = await this.checkPin(d, staffId, pin);
    return { staffId: s.id, name: s.displayName };
  }

  async devicePlace(token: string | undefined, input: PlaceInput & { staffId?: string; pin?: string }) {
    const { d, tenant, branch } = await this.device(token);
    let staffMemberId: string | undefined;
    if (d.kind === 'WAITER') {
      staffMemberId = (await this.checkPin(d, input.staffId, input.pin)).id;
      if (input.channel === 'DINE_IN' && !clean(input.tableLabel, 40)) throw new BadRequestException('Which table?');
    } else if (input.channel === 'DELIVERY') throw new BadRequestException('Kiosk orders are to eat in or take away');
    if (input.channel === 'DELIVERY') throw new BadRequestException('Delivery orders come from the online store or the till');
    const o = await this.place({ tenant, branch }, d.kind, input, { deviceId: d.id, staffMemberId });
    return { id: o.id, number: `${PREFIX[o.source]}-${o.number}`, totalMinor: o.totalMinor };
  }

  /** The device's orders today, newest first, with how far each has got. */
  async deviceOrders(token: string | undefined) {
    const { d } = await this.device(token);
    const rows = await this.dataSource.getRepository(IncomingOrderEntity).find({ where: { tenantId: d.tenantId, deviceId: d.id, placedAt: MoreThanOrEqual(new Date(Date.now() - 16 * 3600_000)) }, order: { placedAt: 'DESC' }, take: 50 });
    return Promise.all(rows.map(async (o) => ({ id: o.id, number: `${PREFIX[o.source]}-${o.number}`, tableLabel: o.tableLabel, customerName: o.customerName, totalMinor: o.totalMinor, placedAt: o.placedAt.toISOString(), receiptNo: o.receiptNo, ...(await this.progress(o)) })));
  }

  // ---------- tills ----------

  /** New orders for the till's branch (and the last few it decided, so it can show them). */
  async forTill(terminal: TerminalEntity) {
    const rows = await this.dataSource.getRepository(IncomingOrderEntity).find({
      where: { tenantId: terminal.tenantId, branchId: terminal.branchId, status: In(['NEW']), placedAt: MoreThanOrEqual(new Date(Date.now() - 24 * 3600_000)) },
      order: { placedAt: 'ASC' },
      take: 100,
    });
    return rows.map((r) => this.incomingView(r));
  }

  /** A till took the order: it made its own order with these lines. Safe to call twice. */
  async accept(terminal: TerminalEntity, id: string, posOrderId: string, receiptNo: string) {
    if (!/^[A-Za-z0-9_-]{8,36}$/.test(posOrderId ?? '') || !receiptNo || receiptNo.length > 32) throw new BadRequestException('posOrderId and receiptNo are required');
    return this.dataSource.transaction(async (m) => {
      const o = await m.findOne(IncomingOrderEntity, { where: { tenantId: terminal.tenantId, branchId: terminal.branchId, id }, lock: { mode: 'pessimistic_write' } });
      if (!o) throw new NotFoundException('Order not found');
      if (o.status === 'ACCEPTED' && o.posOrderId === posOrderId) return { ok: true };
      if (o.status !== 'NEW') throw new ConflictException(o.status === 'ACCEPTED' ? 'Another till took this order' : 'This order was cancelled');
      Object.assign(o, { status: 'ACCEPTED', posOrderId, receiptNo, terminalId: terminal.id, decidedAt: new Date() });
      await m.save(o);
      if (o.channel === 'DELIVERY' && o.deliveryAddress && (await this.entitlements.has(o.tenantId, FeatureKey.DELIVERY))) {
        await m
          .createQueryBuilder()
          .insert()
          .into(DeliveryJobEntity)
          .values(m.create(DeliveryJobEntity, { tenantId: o.tenantId, branchId: o.branchId, incomingOrderId: o.id, receiptNo, customerName: o.customerName, customerPhone: o.customerPhone, address: o.deliveryAddress, zoneId: o.deliveryZoneId, feeMinor: o.deliveryFeeMinor, collectMinor: o.totalMinor + o.deliveryFeeMinor, collectedMinor: null, driverId: null, status: 'WAITING', failReason: null, pickedUpAt: null, finishedAt: null }))
          .orIgnore()
          .execute();
      }
      return { ok: true };
    });
  }

  async reject(terminal: TerminalEntity, id: string, reason: string) {
    const why = reason?.trim().slice(0, 200);
    if (!why) throw new BadRequestException('Say why, so the customer knows');
    await this.dataSource.transaction(async (m) => {
      const o = await m.findOne(IncomingOrderEntity, { where: { tenantId: terminal.tenantId, branchId: terminal.branchId, id }, lock: { mode: 'pessimistic_write' } });
      if (!o) throw new NotFoundException('Order not found');
      if (o.status === 'REJECTED') return;
      if (o.status !== 'NEW') throw new ConflictException('Another till took this order');
      Object.assign(o, { status: 'REJECTED', rejectReason: why, terminalId: terminal.id, decidedAt: new Date() });
      await m.save(o);
    });
  }
}

/** The menu as customers and kiosks see it (no SKUs, barcodes or kitchen stations). */
export function publicMenu(menu: BranchMenu) {
  return {
    categories: menu.categories.filter((c) => menu.products.some((p) => p.categoryId === c.id)).map((c) => ({ id: c.id, name: c.name })),
    products: menu.products.map((p) => ({ id: p.id, categoryId: p.categoryId, name: p.name, description: p.description, priceMinor: p.priceMinor, imagePath: p.imagePath, variants: p.variants.map((v) => ({ id: v.id, name: v.name, priceMinor: v.priceMinor })), modifierGroupIds: p.modifierGroupIds })),
    modifierGroups: menu.modifierGroups,
  };
}
