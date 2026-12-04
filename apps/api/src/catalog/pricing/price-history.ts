import type { EntityManager } from 'typeorm';
import { PriceChangeEntity } from '../entities/price-change.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';

export interface PriceChangeInput {
  productId: string;
  variantId?: string | null;
  branchId?: string | null;
  oldPriceMinor: number | null;
  newPriceMinor: number | null;
}

/** Records a price change in the same transaction as the change itself. Does nothing if the price did not move. */
export async function recordPriceChange(
  manager: EntityManager,
  ctx: TenantContext,
  input: PriceChangeInput,
): Promise<void> {
  if (input.oldPriceMinor === input.newPriceMinor) return;
  await manager.save(
    manager.create(PriceChangeEntity, {
      tenantId: ctx.tenantId,
      productId: input.productId,
      variantId: input.variantId ?? null,
      branchId: input.branchId ?? null,
      oldPriceMinor: input.oldPriceMinor,
      newPriceMinor: input.newPriceMinor,
      changedByStaffId: ctx.staffMemberId,
    }),
  );
}
