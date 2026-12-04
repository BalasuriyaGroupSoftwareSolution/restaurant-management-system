/**
 * The menu as it travels from the cloud to the POS (Stage 5), and the one
 * function that turns it into what a branch sells. The API and the POS both
 * use resolveBranchMenu, so a till offline shows exactly what the dashboard shows.
 */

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
  variants: { id: string; name: string; priceMinor: number }[];
  modifierGroupIds: string[];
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
      .map(({ v, o }) => ({ id: v.id, name: v.name, priceMinor: o?.priceMinor ?? v.priceMinor }));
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
      variants: sizes,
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
