import { API_URL } from '../../../constants';
import type { SyncPullResponse, SyncPushEvent, SyncPushResponse, TerminalPairingResult } from '@dineflow/shared-types';

export interface BrowserTerminal extends TerminalPairingResult {
  apiUrl: string;
}

export interface CashierStaff {
  id: string;
  displayName: string;
  role: string;
}

export class CashierApiError extends Error {
  readonly status?: number;

  constructor(
    message: string,
    status?: number,
  ) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}, terminal?: BrowserTerminal): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (terminal) headers.set('Authorization', `Device ${terminal.terminalId}.${terminal.deviceSecret}`);
  let response: Response;
  try {
    response = await fetch(`${terminal?.apiUrl ?? API_URL}${path}`, {
      ...init,
      headers,
      credentials: 'omit',
    });
  } catch (error) {
    throw new CashierApiError(error instanceof Error ? error.message : 'Could not reach DineFlow');
  }
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new CashierApiError(`DineFlow returned an invalid response (${response.status})`, response.status);
    }
  }
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'message' in body
      ? String((body as { message: unknown }).message)
      : `DineFlow request failed (${response.status})`;
    throw new CashierApiError(message, response.status);
  }
  return body as T;
}

export async function pairBrowserTerminal(code: string, label: string): Promise<BrowserTerminal> {
  const result = await request<TerminalPairingResult>('/terminals/pair', {
    method: 'POST',
    body: JSON.stringify({ pairingCode: code, deviceLabel: label }),
  });
  return { ...result, apiUrl: API_URL.replace(/\/+$/, '') };
}

export function getTerminal(terminal: BrowserTerminal) {
  return request<Record<string, unknown>>('/terminals/me', {}, terminal);
}

export function getStaffDirectory(terminal: BrowserTerminal) {
  return request<{ staff: CashierStaff[] }>('/terminals/me/staff-directory', {}, terminal);
}

export function signInStaff(terminal: BrowserTerminal, staffId: string, pin: string) {
  return request<CashierStaff>(`/terminals/me/staff/${encodeURIComponent(staffId)}/sign-in`, {
    method: 'POST',
    body: JSON.stringify({ pin }),
  }, terminal);
}

export function pullMenu(terminal: BrowserTerminal, cursor: string | null) {
  const query = new URLSearchParams({ limit: '1000' });
  if (cursor) query.set('cursor', cursor);
  return request<SyncPullResponse>(`/sync/pull?${query}`, {}, terminal);
}

export function getSyncState(terminal: BrowserTerminal) {
  return request<{ lastReceiptSeq: number }>('/sync/state', {}, terminal);
}

export function pushEvents(terminal: BrowserTerminal, events: SyncPushEvent[]) {
  return request<SyncPushResponse>('/sync/push', {
    method: 'POST',
    body: JSON.stringify({ events }),
  }, terminal);
}
