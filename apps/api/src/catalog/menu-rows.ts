import type {
  BranchProductRow,
  MenuCategoryRow,
  ModifierGroupRow,
  ModifierRow,
  ProductRow,
  ProductVariantRow,
} from '@dineflow/shared-types';
import type { BranchProductEntity } from './entities/branch-product.entity.js';
import type { MenuCategoryEntity } from './entities/menu-category.entity.js';
import type { ModifierGroupEntity } from './entities/modifier-group.entity.js';
import type { ModifierEntity } from './entities/modifier.entity.js';
import type { ProductModifierGroupEntity } from './entities/product-modifier-group.entity.js';
import type { ProductEntity } from './entities/product.entity.js';
import type { ProductVariantEntity } from './entities/product-variant.entity.js';
import { menuImagePath } from './images/menu-image.service.js';

/** Turns database rows into the shapes the dashboard and the POS share (packages/shared-types/src/menu.ts). */
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toCategoryRow = (c: MenuCategoryEntity): MenuCategoryRow => ({
  id: c.id,
  name: c.name,
  sortOrder: c.sortOrder,
  color: c.color,
  archivedAt: iso(c.archivedAt),
});

/** `links` may hold other products' links; only this product's are used, in their saved order. */
export const toProductRow = (p: ProductEntity, links: ProductModifierGroupEntity[]): ProductRow => ({
  id: p.id,
  categoryId: p.categoryId,
  name: p.name,
  description: p.description,
  sku: p.sku,
  barcode: p.barcode,
  taxCategory: p.taxCategory,
  priceMode: p.priceMode,
  unitCode: p.unitCode,
  priceMinor: p.priceMinor,
  sortOrder: p.sortOrder,
  kitchenStation: p.kitchenStation,
  option1Name: p.option1Name,
  option2Name: p.option2Name,
  imagePath: menuImagePath(p.imageKey),
  archivedAt: iso(p.archivedAt),
  modifierGroupIds: links
    .filter((l) => l.productId === p.id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => l.groupId),
});

export const toVariantRow = (v: ProductVariantEntity): ProductVariantRow => ({
  id: v.id,
  productId: v.productId,
  name: v.name,
  priceMinor: v.priceMinor,
  sortOrder: v.sortOrder,
  option1: v.option1,
  option2: v.option2,
  archivedAt: iso(v.archivedAt),
});

export const toModifierGroupRow = (g: ModifierGroupEntity): ModifierGroupRow => ({
  id: g.id,
  name: g.name,
  minSelect: g.minSelect,
  maxSelect: g.maxSelect,
  archivedAt: iso(g.archivedAt),
});

export const toModifierRow = (m: ModifierEntity): ModifierRow => ({
  id: m.id,
  groupId: m.groupId,
  name: m.name,
  priceMinor: m.priceMinor,
  sortOrder: m.sortOrder,
  archivedAt: iso(m.archivedAt),
});

export const toBranchProductRow = (o: BranchProductEntity): BranchProductRow => ({
  id: o.id,
  branchId: o.branchId,
  productId: o.productId,
  variantKey: o.variantKey,
  priceMinor: o.priceMinor,
  available: o.available,
});
