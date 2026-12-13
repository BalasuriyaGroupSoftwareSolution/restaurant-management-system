import { useState } from 'react';
import { BadgePercent, RotateCcw, X } from 'lucide-react';
import type { PosOrder } from '@dineflow/shared-types';
import type { Approval, OrderResult } from '../../shared/orders.js';

/** Why a promotion the cashier might expect did not apply, in plain words. */
const SKIP_TEXT: Record<string, string> = {
  NOT_THIS_TIME: 'not at this time',
  NOT_THIS_DAY: 'not today',
  CUSTOMER_NEEDED: 'add the customer',
  NOT_FIRST_PURCHASE: 'first purchase only',
  NOT_LOYALTY_MEMBER: 'loyalty members only',
  NOT_THIS_TIER: 'for another loyalty tier',
  COUPON_NEEDED: 'needs a coupon',
  COUPON_EXPIRED: 'coupon has expired',
  COUPON_USED: 'coupon already used',
  LIMIT_REACHED: 'used up',
  CUSTOMER_LIMIT_REACHED: 'used up for this customer',
  BUDGET_USED: 'budget used up',
  BELOW_MINIMUM: 'order below the minimum',
  NOT_COMBINABLE: 'cannot combine with another offer',
  REMOVED_BY_MANAGER: 'taken off',
};

/**
 * What the automatic promotions did to this order, shown in the cart: each
 * promotion and its saving, any that nearly applied and why not, a way to
 * take one off (with discount rights or a manager's PIN), and coupons.
 */
export function PromotionsPanel({ order, money, editable, apply }: { order: PosOrder; money: (n: number) => string; editable: boolean; apply: (title: string, run: (a?: Approval) => Promise<OrderResult>) => Promise<boolean> }) {
  const [coupon, setCoupon] = useState('');
  const p = order.promotions;
  const o = window.dineflow.orders;
  if (!p) return null;
  const hints = p.skipped.filter((s) => SKIP_TEXT[s.reason] && s.reason !== 'REMOVED_BY_MANAGER');
  const removed = p.skipped.filter((s) => s.reason === 'REMOVED_BY_MANAGER');
  if (!p.paused && !p.applied.length && !hints.length && !removed.length && !editable) return null;
  return (
    <li className="py-3" data-testid="cart-promotions">
      {p.paused === 'STALE' && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900" data-testid="promotions-paused">
          Automatic promotions are paused: this till has not reached the cloud for 24 hours. Sales and manual discounts still work.
        </p>
      )}
      {p.applied.map((a) => (
        <div key={a.promotionId} className="flex items-center gap-2 text-sm text-emerald-700">
          <BadgePercent size={15} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate font-semibold">{a.name}</span>
          <span className="font-bold">−{money(a.discountMinor)}</span>
          {editable && (
            <button type="button" aria-label={`Take off ${a.name}`} className="grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-gray-100" onClick={() => void apply('Remove promotion', (ap) => o.removePromotion(order.id, a.promotionId, ap))}>
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {removed.map((r) => (
        <div key={r.promotionId} className="flex items-center gap-2 text-xs text-gray-500">
          <span className="min-w-0 flex-1 truncate line-through">{r.name}</span>
          {editable && (
            <button type="button" className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-ink hover:bg-gray-100" onClick={() => void apply('Put back promotion', () => o.restorePromotion(order.id, r.promotionId))}>
              <RotateCcw size={12} /> Put back
            </button>
          )}
        </div>
      ))}
      {hints.slice(0, 3).map((h) => (
        <div key={h.promotionId} className="text-xs text-gray-500">
          {h.name}: {SKIP_TEXT[h.reason]}
        </div>
      ))}
      {editable && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!coupon.trim()) return;
            void apply('Coupon', () => o.setCouponCodes(order.id, [...p.couponCodes, coupon])).then((ok) => ok && setCoupon(''));
          }}
        >
          <input aria-label="Coupon code" className="df-input h-9 flex-1 text-sm uppercase" placeholder="Coupon code" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
          <button type="submit" className="rounded-lg bg-gray-100 px-3 text-sm font-semibold">
            Add
          </button>
        </form>
      )}
      {p.couponCodes.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {p.couponCodes.map((c) => (
            <span key={c} className="flex items-center gap-1 rounded-md bg-gray-100 px-1.5 py-0.5 text-xs font-semibold">
              {c}
              {editable && (
                <button type="button" aria-label={`Remove coupon ${c}`} onClick={() => void apply('Coupon', () => o.setCouponCodes(order.id, p.couponCodes.filter((x) => x !== c)))}>
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </li>
  );
}
