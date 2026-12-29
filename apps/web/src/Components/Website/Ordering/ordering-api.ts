import { serviceChargeRate, type OrderChannel, type ServiceChargeSettings } from '@dineflow/shared-types';
import { API_URL } from '../../../constants';

export interface PublicMenu {
  categories: { id: string; name: string }[];
  products: { id: string; categoryId: string; name: string; description: string | null; priceMinor: number; imagePath: string | null; variants: { id: string; name: string; priceMinor: number }[]; modifierGroupIds: string[] }[];
  modifierGroups: { id: string; name: string; minSelect: number; maxSelect: number; modifiers: { id: string; name: string; priceMinor: number }[] }[];
}
export type Product = PublicMenu['products'][number];

export interface BasketLine {
  key: string;
  productId: string;
  variantId: string | null;
  modifierIds: string[];
  quantity: number;
  note: string;
  label: string;
  unitPriceMinor: number;
}

export const money = (currency: string, minor: number) => `${currency} ${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** What the basket shows before the restaurant confirms; prices include tax as on the menu. */
export const basketTotal = (lines: BasketLine[]) => lines.reduce((s, l) => s + l.unitPriceMinor * l.quantity, 0);
/** The branch's service charge on a basket; 0 when it has none for this kind of order. */
export const basketServiceCharge = (settings: ServiceChargeSettings | undefined, channel: OrderChannel, itemsMinor: number) => Math.round((itemsMinor * serviceChargeRate(settings, channel)) / 10_000);
export const toChoices = (lines: BasketLine[]) => lines.map((l) => ({ productId: l.productId, variantId: l.variantId, modifierIds: l.modifierIds, quantity: l.quantity, note: l.note.trim() || null }));

/** Calls the API with a device link's token, or none for the public store. */
export async function orderApi<T>(path: string, init: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const res = await fetch(API_URL + path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const m = (body as { message?: string | string[] } | null)?.message;
    const err = new Error(Array.isArray(m) ? m.join('. ') : m || `Error ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

/** Takes a device token from the link (#t=...) once, keeps it on this device and removes it from the address bar. */
export function readDeviceToken(key: string): string | null {
  const m = /[#&]t=([A-Za-z0-9_-]{20,100})/.exec(window.location.hash);
  if (m) {
    localStorage.setItem(key, m[1]!);
    window.history.replaceState(null, '', window.location.pathname);
    return m[1]!;
  }
  return localStorage.getItem(key);
}
