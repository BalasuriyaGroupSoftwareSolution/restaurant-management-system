import { useCallback, useState } from 'react';
import { CircleSlash } from 'lucide-react';
import type { SaleItem } from '../../shared/ipc-contract';
import { Dialog, Notice, cn } from '../ui';

/** Takes items off sale when the kitchen runs out, for the whole branch, and puts them back. */
export function SoldOut({ canChange, online, onChanged }: { canChange: boolean; online: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SaleItem[]>([]);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => setItems(await window.dineflow.soldOut.items()), []);

  if (!canChange) return null;
  const change = async (item: SaleItem) => {
    setBusy(item.productId);
    const r = await window.dineflow.soldOut.set(item.productId, !item.soldOut);
    setProblem(r.ok ? null : r.message);
    await load();
    setBusy(null);
    if (r.ok) onChanged();
  };
  const wanted = find.trim().toLowerCase();
  const shown = items.filter((i) => i.name.toLowerCase().includes(wanted)).sort((a, b) => Number(b.soldOut) - Number(a.soldOut));

  return (
    <>
      <button
        type="button"
        className="df-pill bg-gray-100 text-gray-700"
        onClick={() => {
          setOpen(true);
          setFind('');
          setProblem(null);
          void load();
        }}
      >
        <CircleSlash size={14} />
        Sold out
      </button>
      {open && (
        <Dialog label="Sold out items" title="What is sold out?" width="w-[36rem]">
          <p className="mt-1 text-sm text-gray-600">Sold out items go off every till, waiter phone, kiosk and the online shop of this branch until you put them back.</p>
          {!online && <Notice>This needs the internet.</Notice>}
          {problem && <Notice tone="red">{problem}</Notice>}
          <input aria-label="Find an item" className="df-input mt-3 w-full" placeholder="Item name" value={find} onChange={(e) => setFind(e.target.value)} />
          <ul className="mt-3 max-h-[50vh] divide-y overflow-y-auto">
            {shown.map((i) => (
              <li key={i.productId} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className={cn('font-semibold', i.soldOut && 'text-red-700')}>{i.name}</span>
                  <span className="block text-xs text-gray-500">{i.soldOut ? 'Sold out' : i.category}</span>
                </span>
                <button type="button" aria-label={`${i.name}: ${i.soldOut ? 'back on sale' : 'sold out'}`} className={cn('df-btn h-10', i.soldOut ? 'df-btn-primary' : 'df-btn-light')} disabled={!online || busy !== null} onClick={() => void change(i)}>
                  {busy === i.productId ? 'Saving…' : i.soldOut ? 'Back on sale' : 'Sold out'}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end">
            <button type="button" className="df-btn df-btn-light h-10" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
