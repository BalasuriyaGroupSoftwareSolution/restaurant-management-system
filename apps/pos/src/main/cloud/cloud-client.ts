import type { PromotionFeed } from '@dineflow/promotion-core';
import type { IncomingOrder } from '../../shared/ipc-contract.js';
import { DEVICE_AUTH_SCHEME, type PosUpdateManifest, type SyncPullResponse, type SyncPushEvent, type SyncPushResponse, type CustomerRecord, type CustomerSummary, type TerminalPairingResult, type TaxDocumentView, type TerminalStaffSnapshot, type TillVoucherAnswer, type TillVoucherFeed, type TillVoucherSale, type TillFloorPlan, type TillReservation, type KitchenTicketStatus } from '@dineflow/shared-types';

/** The cloud said this till's credentials are no longer valid (disabled, lost or unpaired). */
export class DeviceRevokedError extends Error {}
/** The cloud could not be reached (no internet, server down, timeout). Not the till's fault. */
export class CloudUnreachableError extends Error {}
/** The cloud answered with an error, e.g. a wrong pairing code. */
export class CloudRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface DeviceCredentials {
  apiUrl: string;
  terminalId: string;
  deviceSecret: string;
}

/** What the till sends to check a voucher against a bill. */
export interface TillVoucherRequest {
  code: string;
  posOrderId: string;
  billTotalMinor: number;
  dueMinor: number;
  lines: { productId: string; categoryId: string | null; amountMinor: number }[];
  customerId?: string | null;
  override?: { staffMemberId: string; reason: string } | null;
}

export interface TerminalMe {
  id: string;
  tenantId: string;
  branchId: string;
  code: string;
  status: string;
  /** Features the restaurant's plan turns on (e.g. voucher.basic). Missing from older clouds. */
  features?: string[];
  /** Kitchen station names and target minutes (KDS). Missing from older clouds. */
  kitchenStations?: { code: string; name: string; targetMinutes: number }[];
  /** This branch's floor plans and tables (tables module). Missing from older clouds. */
  floorPlans?: TillFloorPlan[];
  /** Bookings at this branch in the next 12 hours (reservations module). Missing from older clouds. */
  reservations?: TillReservation[];
}

export interface TillDocuments {
  request: {
    status: 'WAITING' | 'ISSUED' | 'BLOCKED' | 'CANCELLED';
    problem: string | null;
  } | null;
  documents: TaxDocumentView[];
}

export interface CustomerInput {
  name: string;
  phone: string;
  deliveryAddress?: string | null;
  email?: string | null;
  marketingConsent?: boolean;
}

type FetchLike = typeof fetch;

const TIMEOUT_MS = 15_000;

/** Talks to DineFlow Cloud from the main process. The renderer never sees the device secret. */
export class CloudClient {
  constructor(private readonly fetchImpl: FetchLike = fetch) {}

  /** Only https, except localhost for development. */
  static normaliseApiUrl(input: string): string {
    let url: URL;
    try {
      url = new URL(input.trim());
    } catch {
      throw new CloudRequestError('That is not a web address', 400);
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      throw new CloudRequestError('The cloud address must start with https://', 400);
    }
    url.hash = '';
    url.search = '';
    return url.toString().replace(/\/+$/, '');
  }

  pair(apiUrl: string, pairingCode: string, deviceLabel: string): Promise<TerminalPairingResult> {
    return this.request<TerminalPairingResult>(`${apiUrl}/terminals/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode, deviceLabel }),
    });
  }

  me(creds: DeviceCredentials, appVersion?: string): Promise<TerminalMe> {
    const headers: Record<string, string> = { ...this.auth(creds) };
    if (appVersion) headers['x-dineflow-pos-version'] = appVersion;
    return this.request<TerminalMe>(`${creds.apiUrl}/terminals/me`, { headers }, true);
  }

  /** The newest POS release offered to this till (the till id decides staged rollouts). */
  async latestUpdate(apiUrl: string, terminalId?: string | null): Promise<PosUpdateManifest | null> {
    const query = terminalId ? `?terminal=${encodeURIComponent(terminalId)}` : '';
    try {
      return await this.request<PosUpdateManifest | null>(`${apiUrl}/pos-updates/latest${query}`, {});
    } catch (error) {
      if (error instanceof CloudRequestError && error.status === 404) return null;
      throw error;
    }
  }

  staff(creds: DeviceCredentials): Promise<TerminalStaffSnapshot> {
    return this.request<TerminalStaffSnapshot>(`${creds.apiUrl}/terminals/me/staff`, { headers: this.auth(creds) }, true);
  }

  pullMenu(creds: DeviceCredentials, cursor: string | null): Promise<SyncPullResponse> {
    const query = new URLSearchParams({ limit: '500' });
    if (cursor) query.set('cursor', cursor);
    return this.request<SyncPullResponse>(`${creds.apiUrl}/sync/pull?${query}`, { headers: this.auth(creds) }, true);
  }

  /** The approved promotions this till may apply, with usage (Stage 7). */
  promotions(creds: DeviceCredentials): Promise<PromotionFeed> {
    return this.request<PromotionFeed>(`${creds.apiUrl}/sync/promotions`, { headers: this.auth(creds) }, true);
  }

  /** Vouchers this till may accept offline (voucher module). */
  vouchers(creds: DeviceCredentials): Promise<TillVoucherFeed> {
    return this.request<TillVoucherFeed>(`${creds.apiUrl}/sync/vouchers`, { headers: this.auth(creds) }, true);
  }

  /** Asks the cloud whether a voucher can pay this bill. Nothing is held. */
  voucherLookup(creds: DeviceCredentials, body: TillVoucherRequest): Promise<TillVoucherAnswer> {
    return this.post<TillVoucherAnswer>(creds, '/sync/vouchers/lookup', body);
  }

  /** Holds the amount on the voucher for this bill (safe to send again with the same key). */
  voucherReserve(creds: DeviceCredentials, body: TillVoucherRequest & { amountMinor: number; idempotencyKey: string }): Promise<TillVoucherAnswer> {
    return this.post<TillVoucherAnswer>(creds, '/sync/vouchers/reserve', body);
  }

  voucherRelease(creds: DeviceCredentials, idempotencyKey: string): Promise<{ ok: boolean }> {
    return this.post<{ ok: boolean }>(creds, '/sync/vouchers/release', { idempotencyKey });
  }

  /** Sells a gift voucher (the Cloud makes the code). Sending the same saleId again returns the same voucher. */
  voucherSell(creds: DeviceCredentials, body: { saleId: string; campaignId: string; amountMinor: number; method: 'CASH' | 'CARD'; staffMemberId: string; shiftId: string; issuedTo?: string | null; soldAt: string }): Promise<TillVoucherSale> {
    return this.post<TillVoucherSale>(creds, '/sync/vouchers/sell', body);
  }

  /** Takes back a sale while its voucher is untouched. A sale the Cloud never got answers notFound. */
  voucherSaleVoid(creds: DeviceCredentials, saleId: string, reason: string, staffMemberId: string | null): Promise<{ ok: boolean; voided: boolean; notFound?: boolean }> {
    return this.post(creds, `/sync/vouchers/sales/${encodeURIComponent(saleId)}/void`, { reason, staffMemberId });
  }

  /** Open kitchen tickets for kitchen screens that read through the cloud; returns bumps made there. */
  kitchenTickets(creds: DeviceCredentials, tickets: unknown[]): Promise<{ enabled: boolean; statuses: { ticketId: string; status: KitchenTicketStatus }[] }> {
    return this.request(`${creds.apiUrl}/terminals/me/kitchen-tickets`, { method: 'PUT', headers: { ...this.auth(creds), 'Content-Type': 'application/json' }, body: JSON.stringify({ tickets }) }, true);
  }

  /** Orders placed online, on kiosks and by waiters, waiting for a till (Phase 6). */
  incomingOrders(creds: DeviceCredentials): Promise<IncomingOrder[]> {
    return this.request(`${creds.apiUrl}/terminals/me/incoming-orders`, { headers: this.auth(creds) }, true);
  }

  acceptIncoming(creds: DeviceCredentials, id: string, posOrderId: string, receiptNo: string): Promise<{ ok: true }> {
    return this.post(creds, `/terminals/me/incoming-orders/${encodeURIComponent(id)}/accept`, { posOrderId, receiptNo });
  }

  setSoldOut(creds: DeviceCredentials, productId: string, soldOut: boolean): Promise<null> {
    return this.post(creds, '/terminals/me/sold-out', { productId, soldOut });
  }

  rejectIncoming(creds: DeviceCredentials, id: string, reason: string): Promise<null> {
    return this.post(creds, `/terminals/me/incoming-orders/${encodeURIComponent(id)}/reject`, { reason });
  }

  private post<T>(creds: DeviceCredentials, path: string, body: unknown): Promise<T> {
    return this.request<T>(`${creds.apiUrl}${path}`, { method: 'POST', headers: { ...this.auth(creds), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, true);
  }

  /** All customers, or only those changed after `since` (the newest updatedAt the till already has). */
  customers(creds: DeviceCredentials, since?: string | null): Promise<CustomerRecord[]> {
    const query = since ? `?${new URLSearchParams({ since })}` : '';
    return this.request<CustomerRecord[]>(`${creds.apiUrl}/sync/customers${query}`, { headers: this.auth(creds) }, true);
  }

  /** A customer's purchase summary (and offers, from Stage 9) worked out by the cloud. */
  customerSummary(creds: DeviceCredentials, customerId: string): Promise<CustomerSummary> {
    return this.request<CustomerSummary>(`${creds.apiUrl}/sync/customers/${encodeURIComponent(customerId)}/summary`, { headers: this.auth(creds) }, true);
  }

  saveCustomer(creds: DeviceCredentials, customer: CustomerInput): Promise<CustomerRecord> {
    return this.request<CustomerRecord>(
      `${creds.apiUrl}/sync/customers`,
      {
        method: 'POST',
        headers: { ...this.auth(creds), 'Content-Type': 'application/json' },
        body: JSON.stringify(customer),
      },
      true,
    );
  }

  push(creds: DeviceCredentials, events: SyncPushEvent[]): Promise<SyncPushResponse> {
    return this.request<SyncPushResponse>(
      `${creds.apiUrl}/sync/push`,
      {
        method: 'POST',
        headers: { ...this.auth(creds), 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
      },
      true,
    );
  }

  syncState(creds: DeviceCredentials): Promise<{ lastReceiptSeq: number }> {
    return this.request<{ lastReceiptSeq: number }>(`${creds.apiUrl}/sync/state`, { headers: this.auth(creds) }, true);
  }

  /** Documents the cloud issued for one of this till's sales (Stage 10). */
  documents(creds: DeviceCredentials, posOrderId: string): Promise<TillDocuments> {
    return this.request<TillDocuments>(`${creds.apiUrl}/sync/documents?${new URLSearchParams({ posOrderId })}`, { headers: this.auth(creds) }, true);
  }

  private auth(creds: DeviceCredentials): Record<string, string> {
    return {
      Authorization: `${DEVICE_AUTH_SCHEME} ${creds.terminalId}.${creds.deviceSecret}`,
    };
  }

  private async request<T>(url: string, init: RequestInit, deviceAuth = false): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new CloudUnreachableError(error instanceof Error ? error.message : String(error));
    }
    const text = await response.text();
    const body = text ? (JSON.parse(text) as unknown) : null;
    if (response.ok) return body as T;
    if (deviceAuth && response.status === 401) throw new DeviceRevokedError('This till is no longer allowed to connect');
    if (response.status >= 500) throw new CloudUnreachableError(`Cloud error ${response.status}`);
    const message = (body as { message?: string | string[] } | null)?.message;
    throw new CloudRequestError(Array.isArray(message) ? message.join('. ') : message || `Error ${response.status}`, response.status);
  }
}
