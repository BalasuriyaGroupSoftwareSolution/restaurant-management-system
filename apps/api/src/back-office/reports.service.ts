import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { JOINED_REASON, type PaymentMethod } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';

const MAX_DAYS = 92;

function hourIn(at: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(at)) % 24;
}

/**
 * Sales reports (Stage 11), from the orders tills uploaded. Sales are paid
 * orders by trading day; refunded orders are shown as refunds, not sales.
 * These are management figures, not a VAT return.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly dataSource: DataSource) {}

  async sales(ctx: TenantContext, from: string, to: string, branchId?: string) {
    if (to < from) throw new BadRequestException('to is before from');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at a time`);
    const branches = await this.branchesFor(ctx, branchId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const orders = await this.dataSource
      .getRepository(SalesOrderEntity)
      .createQueryBuilder('o')
      .where('o."tenantId" = :t AND o."branchId" IN (:...b) AND o."businessDate" BETWEEN :from AND :to', { t: ctx.tenantId, b: branches.map((x) => x.id), from, to })
      .getMany();
    const tzOf = new Map(branches.map((b) => [b.id, b.timeZone ?? tenant.timeZone]));

    const paid = orders.filter((o) => o.status === 'PAID');
    const refunded = orders.filter((o) => o.status === 'REFUNDED');
    const sum = (rows: SalesOrderEntity[], k: 'totalMinor' | 'taxMinor' | 'netMinor' | 'discountMinor') => rows.reduce((s, o) => s + o[k], 0);

    const byDay = new Map<string, { date: string; orders: number; salesMinor: number; taxMinor: number }>();
    const byChannel = new Map<string, { channel: string; orders: number; salesMinor: number }>();
    const byHour = new Map<number, { hour: number; orders: number; salesMinor: number }>();
    const items = new Map<string, { name: string; quantity: number; salesMinor: number }>();
    for (const o of paid) {
      const d = byDay.get(o.businessDate) ?? { date: o.businessDate, orders: 0, salesMinor: 0, taxMinor: 0 };
      d.orders++;
      d.salesMinor += o.totalMinor;
      d.taxMinor += o.taxMinor;
      byDay.set(o.businessDate, d);
      const c = byChannel.get(o.channel) ?? { channel: o.channel, orders: 0, salesMinor: 0 };
      c.orders++;
      c.salesMinor += o.totalMinor;
      byChannel.set(o.channel, c);
      const h = hourIn(o.paidAt ?? o.openedAt, tzOf.get(o.branchId)!);
      const hr = byHour.get(h) ?? { hour: h, orders: 0, salesMinor: 0 };
      hr.orders++;
      hr.salesMinor += o.totalMinor;
      byHour.set(h, hr);
      for (const l of o.snapshot.lines.filter((x) => !x.voidedAt)) {
        const name = l.variantName ? `${l.name} (${l.variantName})` : l.name;
        const key = `${l.productId}|${l.variantId ?? ''}`;
        const it = items.get(key) ?? { name, quantity: 0, salesMinor: 0 };
        it.quantity += l.quantity;
        it.salesMinor += l.totalMinor;
        items.set(key, it);
      }
    }

    // Money taken, by how it was paid (refunds subtract).
    const byPayment: Record<PaymentMethod, number> = { CASH: 0, CARD_TERMINAL: 0, CARD_INTEGRATED: 0, VOUCHER: 0 };
    for (const o of [...paid, ...refunded]) {
      for (const p of o.snapshot.payments ?? []) if (p.status === 'APPROVED') byPayment[p.method] += p.amountMinor;
    }

    // Kitchen: minutes from ticket to ready, per station.
    const kitchen = new Map<string, { station: string; tickets: number; totalMinutes: number }>();
    for (const o of orders) {
      for (const t of o.snapshot.kitchenTickets ?? []) {
        if (t.kind !== 'NEW' || !t.readyAt) continue;
        const k = kitchen.get(t.station) ?? { station: t.station, tickets: 0, totalMinutes: 0 };
        k.tickets++;
        k.totalMinutes += (Date.parse(t.readyAt) - Date.parse(t.createdAt)) / 60_000;
        kitchen.set(t.station, k);
      }
    }

    return {
      from,
      to,
      branchIds: branches.map((b) => b.id),
      currencyCode: tenant.currencyCode,
      orders: {
        paid: paid.length,
        refunded: refunded.length,
        voided: orders.filter((o) => o.status === 'VOIDED' && !o.snapshot.voidReason?.startsWith(JOINED_REASON)).length,
        open: orders.filter((o) => o.status === 'OPEN' || o.status === 'SENT_TO_KITCHEN').length,
      },
      salesMinor: sum(paid, 'totalMinor'),
      taxMinor: sum(paid, 'taxMinor'),
      netMinor: sum(paid, 'netMinor'),
      discountMinor: sum(paid, 'discountMinor'),
      /** Part of the sales, tax included. */
      serviceChargeMinor: paid.reduce((s, o) => s + (o.snapshot.serviceCharge?.totalMinor ?? 0), 0),
      refundsMinor: sum(refunded, 'totalMinor'),
      averageOrderMinor: paid.length ? Math.round(sum(paid, 'totalMinor') / paid.length) : 0,
      taxMismatches: orders.filter((o) => o.taxCheck === 'MISMATCH').length,
      byDay: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
      byChannel: [...byChannel.values()].sort((a, b) => b.salesMinor - a.salesMinor),
      byHour: [...byHour.values()].sort((a, b) => a.hour - b.hour),
      byPayment,
      topItems: [...items.values()].sort((a, b) => b.quantity - a.quantity || b.salesMinor - a.salesMinor).slice(0, 20),
      kitchen: [...kitchen.values()].map((k) => ({ station: k.station, tickets: k.tickets, averageMinutesToReady: Math.round((k.totalMinutes / k.tickets) * 10) / 10 })),
    };
  }

  private async branchesFor(ctx: TenantContext, branchId?: string): Promise<BranchEntity[]> {
    const repo = this.dataSource.getRepository(BranchEntity);
    if (branchId) {
      assertBranchAccess(ctx, branchId);
      const b = await repo.findOneBy({ tenantId: ctx.tenantId, id: branchId });
      if (!b) throw new NotFoundException('Branch not found');
      return [b];
    }
    // All branches the person may see.
    const all = ctx.branchId ? await repo.findBy({ tenantId: ctx.tenantId, id: ctx.branchId }) : await repo.findBy({ tenantId: ctx.tenantId });
    if (!all.length) throw new NotFoundException('No branches');
    return all;
  }
}
