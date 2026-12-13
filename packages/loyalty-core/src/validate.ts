import { LoyaltyRuleKind, type LoyaltyRule } from './types.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const whole = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;

/** Plain-English problems with a rule, empty when it can be saved. */
export function ruleProblems(r: LoyaltyRule): string[] {
  const out: string[] = [];
  if (!r.name?.trim() || r.name.length > 60) out.push('Give the rule a name (up to 60 letters)');
  if (!Object.values(LoyaltyRuleKind).includes(r.kind)) out.push('Choose what the rule does');
  if (r.kind === LoyaltyRuleKind.MULTIPLIER) {
    if (!whole(r.multiplierBp, 10001, 100000)) out.push('Points rate must be more than x1 and at most x10');
  } else if (!whole(r.bonusPoints, 1, 100000)) {
    out.push('Bonus points must be 1 to 100,000');
  }
  if (r.kind === LoyaltyRuleKind.PRODUCT_BONUS && r.productIds.length === 0 && r.categoryIds.length === 0) out.push('Pick at least one item or category');
  if (r.kind === LoyaltyRuleKind.BIRTHDAY && !whole(r.windowDays ?? 0, 0, 31)) out.push('Birthday window must be 0 to 31 days');
  if (r.startsOn && !DATE.test(r.startsOn)) out.push('Start date must be YYYY-MM-DD');
  if (r.endsOn && !DATE.test(r.endsOn)) out.push('End date must be YYYY-MM-DD');
  if (r.startsOn && r.endsOn && r.endsOn < r.startsOn) out.push('End date is before the start date');
  if (r.days.some((d) => !whole(d, 0, 6))) out.push('Days must be 0 (Sunday) to 6 (Saturday)');
  if (!whole(r.minSpendMinor, 0, 100_000_000_00)) out.push('Minimum spend must be 0 or more');
  for (const [name, list] of [['items', r.productIds], ['categories', r.categoryIds], ['branches', r.branchIds], ['tiers', r.tierKeys]] as const) {
    if (list.length > 200) out.push(`Up to 200 ${name}`);
  }
  return out;
}
