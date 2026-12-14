import { orderApi } from './ordering-api';

/**
 * Orders a kiosk or waiter phone made while offline. Each has its own id
 * (clientRef), so the cloud takes it once even if it is sent twice. The
 * waiter's PIN is never stored: a waiter's queued orders go when that
 * waiter is signed in on the phone.
 */
export interface Queued {
  clientRef: string;
  createdAt: string;
  label: string;
  staffId?: string;
  body: Record<string, unknown>;
}
export interface Failed {
  clientRef: string;
  label: string;
  reason: string;
}

const key = (kind: string) => `df-outbox-${kind}`;
const failKey = (kind: string) => `df-outbox-failed-${kind}`;
const read = <T>(k: string): T[] => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '[]') as T[];
  } catch {
    return [];
  }
};

export const queued = (kind: string) => read<Queued>(key(kind));
export const failed = (kind: string) => read<Failed>(failKey(kind));
export const clearFailed = (kind: string) => localStorage.removeItem(failKey(kind));

export function newClientRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[b % 56]).join('');
}

/** A network failure, as opposed to the cloud saying no. */
export const isOffline = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return status === undefined || status === 429 || status >= 500;
};

export function enqueue(kind: string, item: Queued) {
  localStorage.setItem(key(kind), JSON.stringify([...queued(kind), item]));
}

/**
 * Sends what is waiting. Stops at the first network failure; an order the
 * cloud refuses is set aside with the reason, so staff can see it.
 */
export async function flush(kind: string, token: string, pinFor?: (staffId: string) => string | null): Promise<{ sent: string[]; left: number }> {
  const sent: string[] = [];
  for (const item of queued(kind)) {
    let body = item.body;
    if (item.staffId) {
      const pin = pinFor?.(item.staffId);
      if (!pin) continue;
      body = { ...body, staffId: item.staffId, pin };
    }
    try {
      const r = await orderApi<{ number: string }>('/ordering-device/orders', { method: 'POST', token, body: { ...body, clientRef: item.clientRef } });
      sent.push(`${item.label}: ${r.number}`);
    } catch (e) {
      if (isOffline(e)) break;
      if ((e as { status?: number }).status === 401 && item.staffId) continue; // wrong or changed PIN: wait for that waiter
      localStorage.setItem(failKey(kind), JSON.stringify([...failed(kind), { clientRef: item.clientRef, label: item.label, reason: (e as Error).message }]));
    }
    localStorage.setItem(key(kind), JSON.stringify(queued(kind).filter((q) => q.clientRef !== item.clientRef)));
  }
  return { sent, left: queued(kind).length };
}

/** Registers the offline cache for this screen (production builds only). */
export function registerOfflineCache(scope: '/kiosk' | '/waiter') {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/ordering-sw.js', { scope }).catch(() => undefined);
}
