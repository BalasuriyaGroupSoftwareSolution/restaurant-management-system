/**
 * Points expiry, oldest points first.
 *
 * Points are used in the order they were earned. So the points still left
 * from before the cut-off date are: everything added before the cut-off,
 * minus everything ever taken away (used, reversed, adjusted down or already
 * expired), never below zero. Those are the points that expire now.
 */
export interface ExpiryInput {
  /** Sum of every positive change (earned, given back, adjusted up) dated before the cut-off. */
  creditsBeforeCutoff: number;
  /** Sum of every negative change ever, as a positive number (used, reversed, adjusted down, expired). */
  debitsEver: number;
  /** The account's balance now. Expiry never takes more than this. */
  balance: number;
}

export function pointsToExpire(i: ExpiryInput): number {
  const leftFromOld = i.creditsBeforeCutoff - i.debitsEver;
  return Math.max(0, Math.min(leftFromOld, i.balance));
}

/** The cut-off date for points that expire after `months`: today minus that many months (YYYY-MM-DD). */
export function expiryCutoff(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const target = new Date(Date.UTC(y!, m! - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d!, lastDay));
  return target.toISOString().slice(0, 10);
}
