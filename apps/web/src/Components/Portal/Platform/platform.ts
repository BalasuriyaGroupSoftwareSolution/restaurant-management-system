import { useEffect, useState } from 'react';
import type { PlatformRole, SubscriptionStatus } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';

/** Shared bits for the Stage 13 Platform pages (Balasuriya Group staff only). */

export interface PlatformMe {
  userId: string;
  role: PlatformRole;
  settings: { signupMode: 'trial' | 'invite'; trialDays: number; graceDays: number; trialPlanCode: string; reminderDays: number };
}

let mePromise: Promise<PlatformMe | null> | null = null;

/** Is the signed-in user a platform admin? null while loading or when not. Asked once per page load. */
export function usePlatformMe(): PlatformMe | null {
  const [me, setMe] = useState<PlatformMe | null>(null);
  useEffect(() => {
    mePromise ??= dfApi<PlatformMe>('get', '/platform/me').catch(() => null);
    let live = true;
    void mePromise.then((m) => live && setMe(m));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

/** Forget the cached answer (after signing out, or after being made an admin). */
export function resetPlatformMe(): void {
  mePromise = null;
}

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  TRIAL: 'Trial',
  ACTIVE: 'Active',
  PAST_DUE: 'Payment overdue',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
};

/** 1290000 -> "LKR 12,900.00" */
export function money(minor: number | null | undefined, currency = 'LKR'): string {
  if (minor === null || minor === undefined) return '';
  return `${currency} ${(minor / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "12,900" or "12900.50" typed by a person -> 1290000 minor units, or null if it is not a number. */
export function toMinor(text: string): number | null {
  const n = Number(text.replace(/,/g, '').trim());
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** Dates shown in Sri Lanka time, like "24 Dec 2026". */
export function day(at: string | null | undefined): string {
  return at ? new Date(at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }) : '';
}

export function dayTime(at: string | null | undefined): string {
  return at
    ? new Date(at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' })
    : '';
}

export const limit = (n: number | null) => (n === null ? 'No limit' : String(n));

export const errorText = (e: unknown) => String(e instanceof Error ? e.message : e);
