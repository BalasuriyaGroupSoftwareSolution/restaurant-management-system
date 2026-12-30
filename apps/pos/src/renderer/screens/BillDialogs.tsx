import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { MoveItem, OrderSummary, PosOrder } from '../../shared/orders';
import { Dialog } from '../ui';

const btn = 'df-btn';

/** Choose what goes on the new bill: tap an item once for each piece. */
export function SplitBillDialog({ order, money, onSplit, onCancel }: { order: PosOrder; money: (n: number) => string; onSplit: (items: MoveItem[]) => void; onCancel: () => void }) {
  const [take, setTake] = useState<Record<string, number>>({});
  const lines = order.lines.filter((l) => !l.voidedAt && !l.rewardOf);
  const all = lines.reduce((n, l) => n + l.quantity, 0);
  const chosen = lines.reduce((n, l) => n + (take[l.id] ?? 0), 0);
  // Before discounts and service charge: a guide only, the new bill shows the real total.
  const worth = lines.reduce((n, l) => n + l.unitPriceMinor * (take[l.id] ?? 0), 0);
  const set = (id: string, quantity: number) => setTake({ ...take, [id]: quantity });
  return (
    <Dialog title={`Split ${order.receiptNo}`}>
      <p className="text-sm text-gray-600">Choose the items for the new bill. The rest stays on this one.</p>
      <ul className="max-h-[45vh] overflow-y-auto" data-testid="split-lines">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2 border-b border-gray-100 py-2">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => set(l.id, (take[l.id] ?? 0) >= l.quantity ? 0 : (take[l.id] ?? 0) + 1)}>
              <span className="block truncate text-sm font-semibold">{l.name}</span>
              <span className="block truncate text-xs text-gray-500">{[l.variantName, ...l.modifiers.map((m) => m.name)].filter(Boolean).join(', ') || money(l.unitPriceMinor)}</span>
            </button>
            <button type="button" aria-label={`Fewer ${l.name} on the new bill`} className="grid h-10 w-10 place-items-center rounded-lg bg-gray-100 disabled:opacity-40" disabled={!take[l.id]} onClick={() => set(l.id, (take[l.id] ?? 0) - 1)}>
              <Minus size={16} />
            </button>
            <span className="w-14 text-center text-sm font-bold">
              {take[l.id] ?? 0} of {l.quantity}
            </span>
            <button type="button" aria-label={`More ${l.name} on the new bill`} className="grid h-10 w-10 place-items-center rounded-lg bg-ink text-white disabled:opacity-40" disabled={(take[l.id] ?? 0) >= l.quantity} onClick={() => set(l.id, (take[l.id] ?? 0) + 1)}>
              <Plus size={16} />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm font-semibold" data-testid="split-worth">
        New bill: {chosen} {chosen === 1 ? 'item' : 'items'}, {money(worth)} before discounts and service charge
      </p>
      {chosen === all && <p className="text-xs text-amber-800">Leave at least one item on this bill.</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`${btn} df-btn-primary`} disabled={chosen === 0 || chosen === all} onClick={() => onSplit(lines.filter((l) => take[l.id]).map((l) => ({ lineId: l.id, quantity: take[l.id]! })))}>
          Make new bill
        </button>
      </div>
    </Dialog>
  );
}

/** Choose the open bill whose items come onto this one. */
export function JoinBillDialog({ order, bills, money, who, onJoin, onCancel }: { order: PosOrder; bills: OrderSummary[]; money: (n: number) => string; who: (o: OrderSummary) => string; onJoin: (orderId: string) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <Dialog title={`Join a bill to ${order.receiptNo}`}>
      <p className="text-sm text-gray-600">Everything on the chosen bill moves here, and that bill is closed.</p>
      <ul className="max-h-[45vh] space-y-2 overflow-y-auto" data-testid="join-bills">
        {bills.map((b) => (
          <li key={b.id}>
            <button type="button" aria-pressed={picked === b.id} className={`flex w-full items-center justify-between gap-2 rounded-xl border-2 p-3 text-left ${picked === b.id ? 'border-ink bg-gray-50' : 'border-gray-100'}`} onClick={() => setPicked(b.id)}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{who(b)}</span>
                <span className="block text-xs text-gray-500">
                  {b.receiptNo}, {b.lineCount} {b.lineCount === 1 ? 'item' : 'items'}
                </span>
              </span>
              <span className="font-bold">{money(b.totalMinor)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`${btn} df-btn-primary`} disabled={!picked} onClick={() => picked && onJoin(picked)}>
          Join bills
        </button>
      </div>
    </Dialog>
  );
}
