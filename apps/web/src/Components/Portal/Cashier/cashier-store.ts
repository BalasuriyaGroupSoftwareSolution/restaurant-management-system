import type { MenuChange, MenuRows, SyncPullResponse, SyncPushEvent, SyncPushResult } from '@dineflow/shared-types';
import type { BrowserTerminal } from './cashier-api';

const DATABASE = 'dineflow-browser-cashier';
const VERSION = 1;
const STORES = { state: 'state', menu: 'menu', orders: 'orders', outbox: 'outbox' } as const;

export interface CashierSession {
  staffId: string;
  displayName: string;
  role: string;
  signedInAt: string;
  lastActivityAt: string;
}

export interface StoredEvent extends SyncPushEvent {
  status: 'PENDING' | 'REJECTED';
  error?: string;
}

export interface CachedOrder {
  id: string;
  receiptNo: string;
  totalMinor: number;
  paidAt: string;
  synced: boolean;
}

interface StateRow<T = unknown> {
  key: string;
  value: T;
}

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('This browser does not support durable offline storage'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.state)) db.createObjectStore(STORES.state, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORES.menu)) db.createObjectStore(STORES.menu, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.orders)) db.createObjectStore(STORES.orders, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.outbox)) db.createObjectStore(STORES.outbox, { keyPath: 'idempotencyKey' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open offline storage'));
    request.onblocked = () => reject(new Error('Offline storage is blocked by another DineFlow tab'));
  });
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Offline storage transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Offline storage transaction was aborted'));
  });
}

function value<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline storage request failed'));
  });
}

export async function getState<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.state, 'readonly');
    const row = await value(tx.objectStore(STORES.state).get(key)) as StateRow<T> | undefined;
    await completed(tx);
    return row?.value ?? null;
  } finally {
    db.close();
  }
}

export async function setState(key: string, data: unknown): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.state, 'readwrite');
    tx.objectStore(STORES.state).put({ key, value: data } satisfies StateRow);
    await completed(tx);
  } finally {
    db.close();
  }
}

export async function storeTerminal(terminal: BrowserTerminal): Promise<void> {
  await setState('terminal', terminal);
}

export async function loadTerminal(): Promise<BrowserTerminal | null> {
  return getState<BrowserTerminal>('terminal');
}

export async function storeSession(session: CashierSession | null): Promise<void> {
  await setState('session', session);
}

export async function storeMenuPage(response: SyncPullResponse): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction([STORES.state, STORES.menu], 'readwrite');
    const rows = tx.objectStore(STORES.menu);
    for (const change of response.changes) rows.put({ id: `${change.entity}/${change.row.id}`, entity: change.entity, row: change.row } satisfies MenuChangeRecord);
    const state = tx.objectStore(STORES.state);
    state.put({ key: 'menu-cursor', value: response.cursor } satisfies StateRow);
    state.put({ key: 'menu-settings', value: response.settings } satisfies StateRow);
    if (!response.hasMore) state.put({ key: 'menu-pulled-at', value: response.serverTime } satisfies StateRow);
    await completed(tx);
  } finally {
    db.close();
  }
}

interface MenuChangeRecord {
  id: string;
  entity: MenuChange['entity'];
  row: MenuChange['row'];
}

export async function loadMenuRows(): Promise<MenuRows> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.menu, 'readonly');
    const rows = await value(tx.objectStore(STORES.menu).getAll()) as MenuChangeRecord[];
    await completed(tx);
    const all: MenuRows = { categories: [], products: [], variants: [], modifierGroups: [], modifiers: [], branchProducts: [] };
    for (const item of rows) {
      switch (item.entity) {
        case 'menu_category':
          all.categories.push(item.row as MenuRows['categories'][number]);
          break;
        case 'product':
          all.products.push(item.row as MenuRows['products'][number]);
          break;
        case 'product_variant':
          all.variants.push(item.row as MenuRows['variants'][number]);
          break;
        case 'modifier_group':
          all.modifierGroups.push(item.row as MenuRows['modifierGroups'][number]);
          break;
        case 'modifier':
          all.modifiers.push(item.row as MenuRows['modifiers'][number]);
          break;
        case 'branch_product':
          all.branchProducts.push(item.row as MenuRows['branchProducts'][number]);
          break;
      }
    }
    return all;
  } finally {
    db.close();
  }
}

export async function saveEvents(events: SyncPushEvent[]): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.outbox, 'readwrite');
    const outbox = tx.objectStore(STORES.outbox);
    for (const event of events) outbox.put({ ...event, status: 'PENDING' } satisfies StoredEvent);
    await completed(tx);
  } finally {
    db.close();
  }
}

export async function pendingEvents(): Promise<StoredEvent[]> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.outbox, 'readonly');
    const records = await value(tx.objectStore(STORES.outbox).getAll()) as StoredEvent[];
    await completed(tx);
    return records.filter((event) => event.status === 'PENDING').sort((a, b) => {
      const byTime = a.createdAt.localeCompare(b.createdAt);
      if (byTime) return byTime;
      if (a.aggregateId === b.aggregateId) {
        const aVersion = typeof a.payload === 'object' && a.payload !== null && 'version' in a.payload ? Number(a.payload.version) : 0;
        const bVersion = typeof b.payload === 'object' && b.payload !== null && 'version' in b.payload ? Number(b.payload.version) : 0;
        if (aVersion !== bVersion) return aVersion - bVersion;
      }
      return a.idempotencyKey.localeCompare(b.idempotencyKey);
    });
  } finally {
    db.close();
  }
}

export async function applySyncResults(results: SyncPushResult[]): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction([STORES.outbox, STORES.orders], 'readwrite');
    const outbox = tx.objectStore(STORES.outbox);
    const orders = tx.objectStore(STORES.orders);
    for (const result of results) {
      const old = await value(outbox.get(result.idempotencyKey)) as StoredEvent | undefined;
      if (result.status === 'REJECTED') {
        if (old) outbox.put({ ...old, status: 'REJECTED', error: result.error ?? 'The cloud rejected this sale' });
      } else {
        if (old?.type.startsWith('order.')) {
          const order = await value(orders.get(old.aggregateId)) as CachedOrder | undefined;
          if (order) orders.put({ ...order, synced: true });
        }
        outbox.delete(result.idempotencyKey);
      }
    }
    await completed(tx);
  } finally {
    db.close();
  }
}

export async function rejectedEvents(): Promise<StoredEvent[]> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.outbox, 'readonly');
    const records = await value(tx.objectStore(STORES.outbox).getAll()) as StoredEvent[];
    await completed(tx);
    return records.filter((event) => event.status === 'REJECTED').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } finally {
    db.close();
  }
}

export async function nextReceiptSequence(serverSequence: number): Promise<number> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.state, 'readwrite');
    const state = tx.objectStore(STORES.state);
    const row = await value(state.get('receipt-sequence')) as StateRow<number> | undefined;
    const next = Math.max(row?.value ?? 0, serverSequence) + 1;
    state.put({ key: 'receipt-sequence', value: next } satisfies StateRow<number>);
    await completed(tx);
    return next;
  } finally {
    db.close();
  }
}

export async function saveOrder(order: CachedOrder): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.orders, 'readwrite');
    tx.objectStore(STORES.orders).put(order);
    await completed(tx);
  } finally {
    db.close();
  }
}

export async function recentOrders(): Promise<CachedOrder[]> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORES.orders, 'readonly');
    const orders = await value(tx.objectStore(STORES.orders).getAll()) as CachedOrder[];
    await completed(tx);
    return orders.sort((a, b) => b.paidAt.localeCompare(a.paidAt)).slice(0, 20);
  } finally {
    db.close();
  }
}

export async function saveShiftAndEvents(shift: unknown, events: SyncPushEvent[]): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction([STORES.state, STORES.outbox], 'readwrite');
    tx.objectStore(STORES.state).put({ key: 'shift', value: shift } satisfies StateRow);
    const outbox = tx.objectStore(STORES.outbox);
    for (const event of events) outbox.put({ ...event, status: 'PENDING' } satisfies StoredEvent);
    await completed(tx);
  } finally {
    db.close();
  }
}

export async function saveSale(order: CachedOrder, shift: unknown, events: SyncPushEvent[]): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction([STORES.state, STORES.orders, STORES.outbox], 'readwrite');
    tx.objectStore(STORES.state).put({ key: 'shift', value: shift } satisfies StateRow);
    tx.objectStore(STORES.orders).put(order);
    const outbox = tx.objectStore(STORES.outbox);
    for (const event of events) outbox.put({ ...event, status: 'PENDING' } satisfies StoredEvent);
    await completed(tx);
  } finally {
    db.close();
  }
}
