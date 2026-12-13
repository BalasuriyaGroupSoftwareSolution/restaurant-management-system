import { useEffect, useState } from 'react';
import { Award, X } from 'lucide-react';
import type { PosOrder } from '@dineflow/shared-types';
import type { Approval, LoyaltyStatus, OrderResult } from '../../shared/orders.js';

/**
 * The customer's loyalty points in the cart (Stage 10): their balance, and a
 * way to use some as a discount. The discount goes to the tax engine as part
 * of the order discount, like a promotion.
 */
export function LoyaltyPanel({ order, money, editable, apply }: { order: PosOrder; money: (n: number) => string; editable: boolean; apply: (title: string, run: (a?: Approval) => Promise<OrderResult>) => Promise<boolean> }) {
  const [status, setStatus] = useState<LoyaltyStatus | null>(null);
  const [points, setPoints] = useState('');
  const o = window.dineflow.orders;
  // Asked again whenever the order changes (total, customer, points used).
  useEffect(() => {
    let live = true;
    if (!order.customerId) return;
    void o.loyaltyStatus(order.id).then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [o, order.id, order.customerId, order.version]);

  const used = order.loyalty;
  if (!order.customerId || !status || (status.reason === 'Loyalty points are not switched on' && !used)) return null;
  if (status.reason === 'This customer has no points yet' && !used) return null;

  return (
    <li className="py-3" data-testid="cart-loyalty">
      <div className="flex items-center gap-2 text-sm">
        <Award size={15} className="shrink-0 text-amber-600" />
        <span className="flex-1">
          <span className="font-semibold" data-testid="loyalty-balance">
            {(status.points - (used?.points ?? 0)).toLocaleString()} points{used ? ' left' : ''}
          </span>
          {status.tier && <span className="ml-1 rounded bg-amber-100 px-1.5 text-xs font-semibold text-amber-900">{status.tier}</span>}
          <span className="ml-1 text-xs text-gray-500">worth {money((status.points - (used?.points ?? 0)) * status.pointValueMinor)}</span>
        </span>
      </div>
      {used && (
        <div className="mt-1 flex items-center gap-2 text-sm text-emerald-700" data-testid="loyalty-used">
          <span className="min-w-0 flex-1 truncate font-semibold">{used.rewardName ? `${used.rewardName} (${used.points.toLocaleString()} points)` : `${used.points.toLocaleString()} points used`}</span>
          <span className="font-bold">−{money(used.amountMinor)}</span>
          {editable && (
            <button type="button" aria-label="Take off points" className="grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-gray-100" onClick={() => void apply('Points', () => o.usePoints(order.id, 0))}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {editable && !used && status.canUse && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(points);
            if (!Number.isInteger(n) || n <= 0) return;
            void apply('Points', () => o.usePoints(order.id, n)).then((ok) => ok && setPoints(''));
          }}
        >
          <input
            aria-label="Points to use"
            inputMode="numeric"
            className="df-input h-9 flex-1 text-sm"
            placeholder={`Points (${status.minRedeemPoints}–${status.maxPoints})`}
            value={points}
            onChange={(e) => setPoints(e.target.value.replace(/\D/g, ''))}
          />
          <button type="button" className="rounded-lg bg-gray-100 px-3 text-sm font-semibold" onClick={() => setPoints(String(status.maxPoints))}>
            Max
          </button>
          <button type="submit" className="rounded-lg bg-gray-100 px-3 text-sm font-semibold">
            Use
          </button>
        </form>
      )}
      {editable && !used && !status.canUse && status.reason && <p className="mt-1 text-xs text-gray-500">{status.reason}</p>}
      {editable && !used && (status.rewards?.length ?? 0) > 0 && (
        <ul className="mt-2 space-y-1" data-testid="loyalty-rewards" aria-label="Rewards">
          {status.rewards!.map((r) => (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{r.name}</span>
                <span className="ml-1 text-xs text-gray-500">
                  {r.pointsCost.toLocaleString()} points{r.usable ? ` · −${money(r.valueMinor)}` : ''}
                </span>
                {!r.usable && r.reason && <span className="block text-xs text-gray-400">{r.reason}</span>}
              </span>
              <button
                type="button"
                className="rounded-lg bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900 disabled:opacity-40"
                disabled={!r.usable}
                onClick={() => void apply('Reward', () => o.useReward(order.id, r.id))}
              >
                Use
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
