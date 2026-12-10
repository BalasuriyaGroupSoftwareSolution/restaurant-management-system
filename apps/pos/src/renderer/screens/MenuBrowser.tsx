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

  if (!menu) return <p className="text-gray-500">The menu has not been downloaded yet.</p>;
  const current = categoryId ?? menu.categories[0]?.id ?? null;
  const money = (minor: number) => `${menu.currencyCode} ${formatMinor(minor, 2)}`;

  return (
    <section className="flex min-h-0 flex-1 gap-4">
      <nav className="df-card flex w-44 shrink-0 flex-col gap-2 p-3">
        {menu.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategoryId(c.id)}
            className={`rounded-2xl p-3 text-left text-sm font-semibold ${c.id === current ? 'bg-ink text-white shadow-lg' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'}`}
          >
            {c.name}
          </button>
        ))}
      </nav>
      <div className="grid flex-1 auto-rows-min grid-cols-4 gap-3 overflow-y-auto">
        {menu.products
          .filter((p) => p.categoryId === current)
          .map((p) => (
            <div key={p.id} className="df-card p-4" data-testid="menu-item">
              <div className="font-bold">{p.name}</div>
              {p.variants.length === 0 ? (
                <div className="font-semibold text-gold">{money(p.priceMinor)}</div>
              ) : (
                p.variants.map((v) => (
                  <div key={v.id} className="text-sm font-semibold text-gold">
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
