import { useEffect, useState } from 'react';
import type { BranchMenu } from '@dineflow/shared-types';
import { formatMinor } from '@dineflow/tax-core';

/**
 * The menu as this till has it stored. Read from the local database only, so
 * it works with the network unplugged. Stage 6 turns the tiles into an order screen.
 */
export function MenuBrowser({ version }: { version: string | null }) {
  const [menu, setMenu] = useState<BranchMenu | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.dineflow.getMenu().then((m) => {
      if (live) setMenu(m);
    });
    return () => {
      live = false;
    };
  }, [version]);

  if (!menu) return <p className="text-slate-600">The menu has not been downloaded yet.</p>;
  const current = categoryId ?? menu.categories[0]?.id ?? null;
  const money = (minor: number) => `${menu.currencyCode} ${formatMinor(minor, 2)}`;

  return (
    <section className="flex min-h-0 flex-1 gap-4">
      <nav className="flex w-48 flex-col gap-2">
        {menu.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategoryId(c.id)}
            className={`rounded-lg p-4 text-left font-bold ${c.id === current ? 'bg-slate-900 text-white' : 'bg-white shadow'}`}
          >
            {c.name}
          </button>
        ))}
      </nav>
      <div className="grid flex-1 auto-rows-min grid-cols-4 gap-3 overflow-y-auto">
        {menu.products
          .filter((p) => p.categoryId === current)
          .map((p) => (
            <div key={p.id} className="rounded-xl bg-white p-4 shadow" data-testid="menu-item">
              <div className="font-bold">{p.name}</div>
              {p.variants.length === 0 ? (
                <div className="text-emerald-700">{money(p.priceMinor)}</div>
              ) : (
                p.variants.map((v) => (
                  <div key={v.id} className="text-sm text-emerald-700">
                    {v.name}: {money(v.priceMinor)}
                  </div>
                ))
              )}
            </div>
          ))}
      </div>
    </section>
  );
}
