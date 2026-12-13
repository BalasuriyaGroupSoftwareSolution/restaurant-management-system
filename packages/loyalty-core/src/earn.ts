import { LoyaltyRuleKind, type EarnBonus, type EarnCustomer, type EarnOrder, type EarnResult, type EarnSettings, type LoyaltyRule } from './types.js';

const DAY = 86_400_000;

/** The amount points are earned on, after the restaurant's settings. */
export function earnBase(order: EarnOrder, s: EarnSettings): number {
  const total = Math.max(0, order.totalMinor);
  if (total === 0) return 0;
  const afterVoucher = s.excludeVoucherPaid ? Math.max(0, total - Math.max(0, order.voucherPaidMinor)) : total;
  if (s.includeTax) return afterVoucher;
  // Take tax out in proportion, so a part-voucher bill loses only its own share of tax.
  const tax = Math.min(Math.max(0, order.taxMinor), total);
  return Math.floor((afterVoucher * (total - tax)) / total);
}

/** Whole points from an amount at the base rate and a tier rate. */
export function basePoints(baseMinor: number, spendPerPointMinor: number, tierEarnBp = 10000): number {
  if (baseMinor <= 0 || spendPerPointMinor <= 0) return 0;
  return Math.floor((Math.floor(baseMinor / spendPerPointMinor) * tierEarnBp) / 10000);
}

function toUtc(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Days between a business date and the nearest birthday (MM-DD), across a new year. */
export function daysFromBirthday(businessDate: string, birthday: string): number {
  const year = Number(businessDate.slice(0, 4));
  const [mm, dd] = birthday.split('-').map(Number);
  const day = toUtc(businessDate);
  let best = Infinity;
  for (const y of [year - 1, year, year + 1]) {
    const d = mm === 2 && dd === 29 && !isLeap(y) ? 28 : dd!;
    best = Math.min(best, Math.abs(Math.round((day - Date.UTC(y, mm! - 1, d)) / DAY)));
  }
  return best;
}

/** The year of the birthday nearest to a business date (a 2 January birthday seen on 30 December belongs to next year). */
export function birthdayYear(businessDate: string, birthday: string): number {
  const year = Number(businessDate.slice(0, 4));
  const [mm, dd] = birthday.split('-').map(Number);
  const day = toUtc(businessDate);
  let best = year;
  let bestDiff = Infinity;
  for (const y of [year - 1, year, year + 1]) {
    const d = mm === 2 && dd === 29 && !isLeap(y) ? 28 : dd!;
    const diff = Math.abs(day - Date.UTC(y, mm! - 1, d));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = y;
    }
  }
  return best;
}

/** Does the rule's when-and-where match this order and customer? */
export function ruleApplies(rule: LoyaltyRule, order: EarnOrder, customer: EarnCustomer, baseMinor: number): boolean {
  if (!rule.active) return false;
  if (rule.startsOn && order.businessDate < rule.startsOn) return false;
  if (rule.endsOn && order.businessDate > rule.endsOn) return false;
  if (rule.days.length && !rule.days.includes(order.weekday)) return false;
  if (rule.branchIds.length && !rule.branchIds.includes(order.branchId)) return false;
  if (rule.tierKeys.length && (!customer.tierKey || !rule.tierKeys.includes(customer.tierKey))) return false;
  if (rule.minSpendMinor > 0 && baseMinor < rule.minSpendMinor) return false;
  return true;
}

/** Units on the order that a PRODUCT_BONUS rule counts. */
export function qualifyingUnits(rule: LoyaltyRule, order: EarnOrder): number {
  let units = 0;
  for (const l of order.lines) {
    if (l.voided || l.quantity <= 0) continue;
    if (rule.productIds.includes(l.productId) || (l.categoryId !== null && rule.categoryIds.includes(l.categoryId))) units += l.quantity;
  }
  return Math.floor(units);
}

/** Points one rule would give on its own (0 when it does not match). */
export function rulePoints(rule: LoyaltyRule, order: EarnOrder, customer: EarnCustomer, baseMinor: number, points: number): number {
  if (!ruleApplies(rule, order, customer, baseMinor)) return 0;
  const bonus = Math.max(0, Math.floor(rule.bonusPoints ?? 0));
  switch (rule.kind) {
    case LoyaltyRuleKind.MULTIPLIER:
      return rule.multiplierBp && rule.multiplierBp > 10000 ? Math.floor((points * (rule.multiplierBp - 10000)) / 10000) : 0;
    case LoyaltyRuleKind.PRODUCT_BONUS:
      return bonus * qualifyingUnits(rule, order);
    case LoyaltyRuleKind.BIRTHDAY:
      if (!customer.birthday || customer.birthdayBonusTaken) return 0;
      return daysFromBirthday(order.businessDate, customer.birthday) <= Math.max(0, rule.windowDays ?? 0) ? bonus : 0;
    case LoyaltyRuleKind.FIRST_PURCHASE:
      return customer.firstPurchase ? bonus : 0;
    case LoyaltyRuleKind.FIXED_BONUS:
      return bonus;
    default:
      return 0;
  }
}

/**
 * Points a paid order earns: base rate x tier rate, plus bonus rules.
 * HIGHEST gives only the biggest bonus; ADD adds them all. Either way the
 * restaurant's cap per order applies last. Rules are taken in the order given
 * (the caller sorts them), so equal bonuses always resolve the same way.
 */
export function calculateEarn(order: EarnOrder, customer: EarnCustomer, settings: EarnSettings, rules: LoyaltyRule[]): EarnResult {
  const baseMinor = earnBase(order, settings);
  const points = basePoints(baseMinor, settings.spendPerPointMinor, customer.tierEarnBp);
  const matched: EarnBonus[] = [];
  for (const r of rules) {
    const p = rulePoints(r, order, customer, baseMinor, points);
    if (p > 0) matched.push({ ruleId: r.id, name: r.name, points: p });
  }
  let chosen: EarnBonus[];
  if (settings.combine === 'HIGHEST') {
    const best = matched.reduce<EarnBonus | null>((a, b) => (a === null || b.points > a.points ? b : a), null);
    chosen = best ? [best] : [];
  } else {
    chosen = [...matched];
  }
  const notGiven: EarnBonus[] = matched.filter((m) => !chosen.includes(m));
  const cap = settings.maxBonusPerOrder;
  if (cap !== null && cap >= 0) {
    let left = cap;
    const capped: EarnBonus[] = [];
    for (const b of chosen) {
      const give = Math.min(b.points, left);
      left -= give;
      if (give > 0) capped.push({ ...b, points: give });
      if (give < b.points) notGiven.push({ ...b, points: b.points - give });
    }
    chosen = capped;
  }
  const bonus = chosen.reduce((s, b) => s + b.points, 0);
  return { baseMinor, basePoints: points, bonuses: chosen, notGiven, total: points + bonus };
}
