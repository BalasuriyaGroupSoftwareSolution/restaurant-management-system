/**
 * The menu as it travels from the cloud to the POS (Stage 5), and the one
 * function that turns it into what a branch sells. The API and the POS both
 * use resolveBranchMenu, so a till offline shows exactly what the dashboard shows.
 */
import type { ServiceChargeSettings } from './orders.js';

/** Product rows carry this for "the product itself" in branch settings. */
export const PRODUCT_ITSELF = '-';

export interface MenuCategoryRow {
  id: string;
  name: string;
  sortOrder: number;
  color: string | null;
  archivedAt: string | null;
}

export interface ProductRow {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  taxCategory: string;
  priceMode: string;
  unitCode: string;
  priceMinor: number;
  sortOrder: number;
  kitchenStation: string | null;
  /**
   * Titles of up to two option rows, e.g. "Type" and "Portion". null = none.
   * Optional because a till may still hold rows pulled before options existed.
   */
  option1Name?: string | null;
  option2Name?: string | null;
  /**
   * The item's photo, as a path on the cloud API (MENU_IMAGE_ROUTE), or null for none.
   * The file name changes on every upload, so a copy never goes stale.
   * Optional because a till may still hold rows pulled before photos existed.
   */
  imagePath?: string | null;
  archivedAt: string | null;
  /** In the order the dashboard set. */
  modifierGroupIds: string[];
}

export interface ProductVariantRow {
  id: string;
  productId: string;
  name: string;
  priceMinor: number;
  sortOrder: number;
  /** This variant's value in the product's option rows, e.g. "Chicken" and "Full". */
  option1?: string | null;
  option2?: string | null;
  archivedAt: string | null;
}

export interface ModifierGroupRow {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  archivedAt: string | null;
}

export interface ModifierRow {
  id: string;
  groupId: string;
  name: string;
  priceMinor: number;
  sortOrder: number;
  archivedAt: string | null;
}

export interface BranchProductRow {
  id: string;
  branchId: string;
  productId: string;
  /** A variant id, or PRODUCT_ITSELF. */
  variantKey: string;
  /** null = the default price. */
  priceMinor: number | null;
  available: boolean;
}

export interface MenuRows {
  categories: MenuCategoryRow[];
  products: ProductRow[];
  variants: ProductVariantRow[];
  modifierGroups: ModifierGroupRow[];
  modifiers: ModifierRow[];
  /** Only this branch's rows. */
  branchProducts: BranchProductRow[];
}

export interface BranchMenuProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  taxCategory: string;
  priceMode: string;
  unitCode: string;
  priceMinor: number;
  kitchenStation: string | null;
  /** Path of the item's photo on the cloud API, or null. The till shows its offline copy. */
  imagePath: string | null;
  /** Every sellable variant, each one combination of option values with its own full price. */
  variants: BranchMenuVariant[];
  /**
   * The option rows the till shows as big buttons, e.g.
   * [{ name: 'Type', values: ['Chicken', 'Egg', 'Mix'] }, { name: 'Portion', values: ['Normal', 'Full'] }].
   * Only values that some sellable variant uses are listed. Empty = plain sizes (or no variants).
   */
  options: { name: string; values: string[] }[];
  modifierGroupIds: string[];
}

export interface BranchMenuVariant {
  id: string;
  name: string;
  priceMinor: number;
  option1: string | null;
  option2: string | null;
}

/**
 * The variant matching the values the cashier picked, one per option row
 * (or null if that combination is not sold). Used by the till's picker.
 */
export function findVariant(product: BranchMenuProduct, picked: (string | null)[]): BranchMenuVariant | null {
  return (
    product.variants.find((v) => product.options.every((_, i) => (i === 0 ? v.option1 : v.option2) === picked[i])) ?? null
  );
}

/** Lists each option row's values in the variants' order, skipping repeats. */
function optionRows(p: ProductRow, sizes: BranchMenuVariant[]): { name: string; values: string[] }[] {
  const names = [p.option1Name ?? null, p.option2Name ?? null];
  const rows: { name: string; values: string[] }[] = [];
  for (const [i, name] of names.entries()) {
    if (!name) break;
    const values = sizes.map((v) => (i === 0 ? v.option1 : v.option2)).filter((x): x is string => !!x);
    rows.push({ name, values: [...new Set(values)] });
  }
  // Only use option rows when every variant has a value in each: otherwise fall back to plain sizes.
  const complete = sizes.every((v) => rows.every((_, i) => (i === 0 ? v.option1 : v.option2)));
  return complete ? rows : [];
}

export interface BranchMenu {
  branchId: string;
  currencyCode: string;
  categories: { id: string; name: string; sortOrder: number; color: string | null }[];
  products: BranchMenuProduct[];
  modifierGroups: {
    id: string;
    name: string;
    minSelect: number;
    maxSelect: number;
    modifiers: { id: string; name: string; priceMinor: number }[];
  }[];
}

const bySortThenName = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

/**
 * The menu one branch sells, in category order: archived rows left out, the branch's own prices
 * applied, items it does not sell removed, and a product whose every size is
 * unavailable removed too.
 */
export function resolveBranchMenu(rows: MenuRows, branchId: string, currencyCode: string): BranchMenu {
  const live = <T extends { archivedAt: string | null }>(list: T[]) => list.filter((r) => r.archivedAt === null);
  const categories = live(rows.categories).sort(bySortThenName);
  const categoryIds = new Set(categories.map((c) => c.id));
  const override = new Map(
    rows.branchProducts.filter((o) => o.branchId === branchId).map((o) => [`${o.productId}/${o.variantKey}`, o]),
  );
  const groups = live(rows.modifierGroups);
  const groupIds = new Set(groups.map((g) => g.id));
  const variants = live(rows.variants).sort(bySortThenName);
  const allVariantProductIds = new Set(variants.map((v) => v.productId));

  const products: BranchMenuProduct[] = [];
  const categoryOrder = new Map(categories.map((c, i) => [c.id, i]));
  const productOrder = (a: ProductRow, b: ProductRow) =>
    (categoryOrder.get(a.categoryId) ?? 0) - (categoryOrder.get(b.categoryId) ?? 0) || bySortThenName(a, b);
  for (const p of live(rows.products).sort(productOrder)) {
    if (!categoryIds.has(p.categoryId)) continue;
    const own = override.get(`${p.id}/${PRODUCT_ITSELF}`);
    if (own && !own.available) continue;
    const sizes = variants
      .filter((v) => v.productId === p.id)
      .map((v) => ({ v, o: override.get(`${p.id}/${v.id}`) }))
      .filter(({ o }) => !o || o.available)
      .map(({ v, o }) => ({
        id: v.id,
        name: v.name,
        priceMinor: o?.priceMinor ?? v.priceMinor,
        option1: v.option1 ?? null,
        option2: v.option2 ?? null,
      }));
    if (allVariantProductIds.has(p.id) && sizes.length === 0) continue;
    products.push({
      id: p.id,
      categoryId: p.categoryId,
      name: p.name,
      description: p.description,
      sku: p.sku,
      barcode: p.barcode,
      taxCategory: p.taxCategory,
      priceMode: p.priceMode,
      unitCode: p.unitCode,
      priceMinor: own?.priceMinor ?? p.priceMinor,
      kitchenStation: p.kitchenStation,
      imagePath: p.imagePath ?? null,
      variants: sizes,
      options: optionRows(p, sizes),
      modifierGroupIds: p.modifierGroupIds.filter((id) => groupIds.has(id)),
    });
  }

  const usedGroups = new Set(products.flatMap((p) => p.modifierGroupIds));
  const modifiers = live(rows.modifiers).sort(bySortThenName);
  return {
    branchId,
    currencyCode,
    categories: categories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, color: c.color })),
    products,
    modifierGroups: groups
      .filter((g) => usedGroups.has(g.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        modifiers: modifiers.filter((m) => m.groupId === g.id).map((m) => ({ id: m.id, name: m.name, priceMinor: m.priceMinor })),
      })),
  };
}

// ---- Menu item photos ----

/** Public route that serves menu photos: GET /menu-images/<tenantId>/<file>. */
export const MENU_IMAGE_ROUTE = '/menu-images';

/** A photo file name: a random id and .jpg, .png or .webp. Anything else is refused. */
export const MENU_IMAGE_FILE = /^[a-f0-9-]{36}\.(jpg|png|webp)$/;

/** The file name at the end of a photo path, if it is a valid one (the till caches photos by it). */
export function menuImageFile(imagePath: string | null | undefined): string | null {
  const file = imagePath?.split('/').pop() ?? '';
  return MENU_IMAGE_FILE.test(file) ? file : null;
}

// ---- Sync: GET /sync/pull ----

/** Which table a pulled change belongs to. Part of the sync contract: add, never rename. */
export const MenuEntity = {
  CATEGORY: 'menu_category',
  PRODUCT: 'product',
  VARIANT: 'product_variant',
  MODIFIER_GROUP: 'modifier_group',
  MODIFIER: 'modifier',
  BRANCH_PRODUCT: 'branch_product',
} as const;
export type MenuEntity = (typeof MenuEntity)[keyof typeof MenuEntity];

export type MenuChange =
  | { entity: typeof MenuEntity.CATEGORY; row: MenuCategoryRow }
  | { entity: typeof MenuEntity.PRODUCT; row: ProductRow }
  | { entity: typeof MenuEntity.VARIANT; row: ProductVariantRow }
  | { entity: typeof MenuEntity.MODIFIER_GROUP; row: ModifierGroupRow }
  | { entity: typeof MenuEntity.MODIFIER; row: ModifierRow }
  | { entity: typeof MenuEntity.BRANCH_PRODUCT; row: BranchProductRow };

export interface SyncPullResponse {
  /** Rows changed since the cursor, oldest change first. Each is the row's full current state. */
  changes: MenuChange[];
  /** Send this back next time. Opaque: do not parse it. */
  cursor: string;
  /** true = call again straight away with the new cursor. */
  hasMore: boolean;
  settings: {
    currencyCode: string;
    countryCode: string;
    timeZone: string;
    /** The POS must have the same country tax pack version, or it stops and asks for an update. */
    taxPackVersion: string;
    /** What the till prints at the top of a receipt (Stage 8). */
    receiptHeader: ReceiptHeader;
    /** The branch's service charge. Missing from older clouds (= none). */
    serviceCharge?: ServiceChargeSettings;
  };
  serverTime: string;
}

export interface ReceiptHeader {
  businessName: string;
  branchName: string;
  address: string;
  phone: string | null;
}

/** How often an online POS pulls the menu. A price change reaches the till within about this long. */
export const MENU_PULL_INTERVAL_MS = 30_000;
