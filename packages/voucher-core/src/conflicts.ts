/**
 * What the cloud does when redemptions of one stored-value voucher arrive
 * from tills, possibly late and out of order (offline tills).
 *
 * Rules:
 * 1. A sale is never undone by sync: every redemption is kept.
 * 2. Redemptions are applied in till time order (then by id, so the result
 *    never depends on arrival order).
 * 3. A redemption the balance still covers is VALID. The part it does not
 *    cover is `overdrawnMinor` and the redemption is FLAGGED for a manager.
 *    The balance never goes below zero.
 * 4. Too many uses (maxUses) also flags, with the full amount overdrawn.
 * 5. REVERSED redemptions (refund or void) are skipped.
 */
export interface IncomingRedemption {
  id: string;
  /** Till time, ISO 8601. */
  redeemedAt: string;
  amountMinor: number;
  reversed?: boolean;
}

export interface SettledRedemption {
  id: string;
  status: 'VALID' | 'FLAGGED' | 'REVERSED';
  /** Covered by the balance. */
  coveredMinor: number;
  overdrawnMinor: number;
  balanceAfterMinor: number;
  flagReason: 'OVERDRAWN' | 'TOO_MANY_USES' | null;
}

export function settleRedemptions(initialMinor: number, maxUses: number | null, redemptions: IncomingRedemption[]): { balanceMinor: number; uses: number; results: SettledRedemption[] } {
  const ordered = [...redemptions].sort((a, b) => (a.redeemedAt < b.redeemedAt ? -1 : a.redeemedAt > b.redeemedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let balance = initialMinor;
  let uses = 0;
  const results: SettledRedemption[] = [];
  for (const r of ordered) {
    if (r.reversed) {
      results.push({ id: r.id, status: 'REVERSED', coveredMinor: 0, overdrawnMinor: 0, balanceAfterMinor: balance, flagReason: null });
      continue;
    }
    if (maxUses !== null && uses >= maxUses) {
      results.push({ id: r.id, status: 'FLAGGED', coveredMinor: 0, overdrawnMinor: r.amountMinor, balanceAfterMinor: balance, flagReason: 'TOO_MANY_USES' });
      continue;
    }
    uses++;
    const covered = Math.min(balance, r.amountMinor);
    const over = r.amountMinor - covered;
    balance -= covered;
    results.push({ id: r.id, status: over > 0 ? 'FLAGGED' : 'VALID', coveredMinor: covered, overdrawnMinor: over, balanceAfterMinor: balance, flagReason: over > 0 ? 'OVERDRAWN' : null });
  }
  return { balanceMinor: balance, uses, results };
}
