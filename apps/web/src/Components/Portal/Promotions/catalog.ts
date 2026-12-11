import { useEffect, useState } from 'react';
import { dfApi } from '../../../API/dineflowApi';
import type { Category, Product } from '../Menu/menu.types';
import type { Names } from './promotions.types';

/** The menu, branches and customers, for the pickers and for showing names. */
export interface Catalog {
  products: Product[];
  categories: Category[];
  branches: { id: string; name: string }[];
}

export const namesOf = (c: Catalog | null, extra?: Partial<Names>): Partial<Names> => ({
  products: { ...Object.fromEntries((c?.products ?? []).map((p) => [p.id, p.name])), ...extra?.products },
  variants: { ...Object.fromEntries((c?.products ?? []).flatMap((p) => p.variants.map((v) => [v.id, v.name]))), ...extra?.variants },
  categories: { ...Object.fromEntries((c?.categories ?? []).map((x) => [x.id, x.name])), ...extra?.categories },
  branches: { ...Object.fromEntries((c?.branches ?? []).map((b) => [b.id, b.name])), ...extra?.branches },
  customers: extra?.customers ?? {},
});

export function useCatalog(tenantId: string | null) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    void Promise.all([
      dfApi<Product[]>('get', '/menu/products', tenantId),
      dfApi<Category[]>('get', '/menu/categories', tenantId),
      dfApi<{ id: string; name: string }[]>('get', '/branches', tenantId),
    ]).then(([products, categories, branches]) => live && setCatalog({ products, categories, branches }));
    return () => {
      live = false;
    };
  }, [tenantId]);
  return catalog;
}

