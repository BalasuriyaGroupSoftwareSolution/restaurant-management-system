/**
 * When a till may install a downloaded POS update by itself.
 *
 * The rule is simple on purpose, so managers can predict it:
 *  - never while an order is open on this till (it would be cut off mid-sale);
 *  - only after nobody has touched the PC for IDLE_MINUTES;
 *  - only when this till's shift is closed, or in the quiet hours (2-5 am,
 *    restaurant time) for restaurants that leave a shift open overnight;
 *  - not while a manager has postponed a normal (not required) update;
 *  - stop after MAX_ATTEMPTS failed installs of the same version, so a broken
 *    installer cannot restart the till again and again.
 */

export const IDLE_MINUTES = 15;
export const QUIET_HOURS = { from: 2, to: 5 } as const;
/** A manager may postpone a normal update for at most this long after it was downloaded. */
export const MAX_POSTPONE_DAYS = 3;
/** Each press of "Postpone" moves the install this far ahead (capped by MAX_POSTPONE_DAYS). */
export const POSTPONE_STEP_HOURS = 24;
export const MAX_ATTEMPTS = 3;
/** Wait this long before trying a failed install again. */
export const RETRY_AFTER_MINUTES = 30;

export interface InstallAttempt {
  version: string;
  count: number;
  lastAt: string;
}

export interface UpdatePolicyInput {
  ready: boolean;
  version: string | null;
  mandatory: boolean;
  now: number;
  openOrders: number;
  shiftOpen: boolean;
  /** Seconds since anyone used the keyboard, mouse or touch screen on this PC. */
  idleSeconds: number;
  /** Hour of the day (0-23) in the restaurant's time zone. */
  localHour: number;
  postponedUntil: number | null;
  attempt: InstallAttempt | null;
}

export type WaitReason = 'NOT_READY' | 'FAILED_TOO_OFTEN' | 'RETRY_LATER' | 'POSTPONED' | 'OPEN_ORDERS' | 'IN_USE' | 'SHIFT_OPEN';

export type PolicyDecision = { install: true } | { install: false; waitingFor: WaitReason };

export function inQuietHours(localHour: number): boolean {
  return localHour >= QUIET_HOURS.from && localHour < QUIET_HOURS.to;
}

export function decideAutoInstall(input: UpdatePolicyInput): PolicyDecision {
  if (!input.ready || !input.version) return { install: false, waitingFor: 'NOT_READY' };
  const attempt = input.attempt && input.attempt.version === input.version ? input.attempt : null;
  if (attempt && attempt.count >= MAX_ATTEMPTS) return { install: false, waitingFor: 'FAILED_TOO_OFTEN' };
  if (attempt && input.now - Date.parse(attempt.lastAt) < RETRY_AFTER_MINUTES * 60_000) {
    return { install: false, waitingFor: 'RETRY_LATER' };
  }
  if (!input.mandatory && input.postponedUntil !== null && input.postponedUntil > input.now) {
    return { install: false, waitingFor: 'POSTPONED' };
  }
  if (input.openOrders > 0) return { install: false, waitingFor: 'OPEN_ORDERS' };
  if (input.idleSeconds < IDLE_MINUTES * 60) return { install: false, waitingFor: 'IN_USE' };
  if (input.shiftOpen && !inQuietHours(input.localHour)) return { install: false, waitingFor: 'SHIFT_OPEN' };
  return { install: true };
}

/** Where a new postpone would end, or null if this update may not be postponed (any more). */
export function nextPostponeUntil(input: {
  mandatory: boolean;
  now: number;
  readySince: number;
  postponedUntil: number | null;
}): number | null {
  if (input.mandatory) return null;
  const limit = input.readySince + MAX_POSTPONE_DAYS * 24 * 3_600_000;
  const from = Math.max(input.now, input.postponedUntil ?? 0);
  const until = Math.min(from + POSTPONE_STEP_HOURS * 3_600_000, limit);
  return until > from + 60_000 ? until : null;
}

/** The hour of the day (0-23) at `now` in an IANA time zone such as Asia/Colombo. */
export function hourIn(timeZone: string, now: number): number {
  try {
    const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now));
    return Number(hour) % 24;
  } catch {
    return new Date(now).getHours();
  }
}
