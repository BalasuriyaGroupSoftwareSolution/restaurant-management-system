import { money } from '../UI/format';
import type { SegmentRule } from './customers.types';

/** A rule in plain words, e.g. "Spent LKR 50,000.00 or more in the last 90 days". */
export function ruleText(r: SegmentRule, currency: string): string {
  const parts: string[] = [];
  const period = r.periodDays ? ` in the last ${r.periodDays} days` : '';
  if (r.minOrders != null && r.maxOrders != null && r.minOrders === r.maxOrders) parts.push(`exactly ${r.minOrders} paid order${r.minOrders === 1 ? '' : 's'}${period}`);
  else {
    if (r.minOrders != null) parts.push(`${r.minOrders}+ paid orders${period}`);
    if (r.maxOrders != null) parts.push(`at most ${r.maxOrders} paid orders${period}`);
  }
  if (r.minSpendMinor != null) parts.push(`spent ${money(r.minSpendMinor, currency)} or more${period}`);
  if (r.minAverageOrderMinor != null) parts.push(`average order ${money(r.minAverageOrderMinor, currency)} or more`);
  if (r.lastVisitWithinDays != null) parts.push(`bought in the last ${r.lastVisitWithinDays} days`);
  if (r.noVisitForDays != null) parts.push(`no purchase for ${r.noVisitForDays}+ days`);
  if (r.minDiscountedShareBp != null) parts.push(`${r.minDiscountedShareBp / 100}%+ of orders had a discount`);
  if (r.productIds?.length) parts.push(`${r.productIds.length} chosen product${r.productIds.length === 1 ? '' : 's'} among favourites`);
  const text = parts.join(', ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'No conditions';
}
