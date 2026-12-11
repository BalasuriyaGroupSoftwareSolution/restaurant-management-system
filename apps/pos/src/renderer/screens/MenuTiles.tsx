import { useEffect, useState } from 'react';
import { Flame, LayoutGrid, Star, UtensilsCrossed } from 'lucide-react';
import { menuImageFile, type BranchMenu, type BranchMenuProduct } from '@dineflow/shared-types';
import { cn } from '../ui';

/** The rail's extra tabs, next to the real categories. */
export const ALL_ITEMS = 'all';
export const POPULAR = 'popular';

/** Used when a category has no colour of its own. */
const FALLBACK_COLOURS = ['#C8913A', '#0F766E', '#DC2626', '#7C3AED', '#2563EB', '#DB2777', '#65A30D', '#EA580C'];

/** Each category's colour: the one set in the back office, or a steady pick from the palette. */
export function categoryColours(menu: BranchMenu): Map<string, string> {
  return new Map(menu.categories.map((c, i) => [c.id, c.color ?? FALLBACK_COLOURS[i % FALLBACK_COLOURS.length]!]));
}

/** Categories down the left, each with its colour, plus Popular (once something sold) and All. */
export function CategoryRail({
  menu,
  current,
  colours,
  hasPopular,
  onPick,
}: {
  menu: BranchMenu;
  current: string | null;
  colours: Map<string, string>;
  hasPopular: boolean;
  onPick: (id: string) => void;
}) {
  const count = (id: string) => menu.products.filter((p) => p.categoryId === id).length;
  const tab = (id: string, label: string, icon: React.ReactNode, colour: string, n?: number) => (
    <button
      key={id}
      type="button"
      aria-pressed={current === id}
      onClick={() => onPick(id)}
      className={cn(
        'relative flex items-center gap-2 rounded-xl py-2.5 pr-2 pl-3 text-left text-xs font-semibold transition xl:text-sm',
        current === id ? 'bg-ink text-white shadow-lg' : 'text-gray-600 hover:bg-gray-100',
      )}
    >
      <span className="absolute top-2 bottom-2 left-0 w-1 rounded-full" style={{ background: colour }} />
      <span className="shrink-0" style={{ color: current === id ? colour : undefined }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 leading-tight break-words">{label}</span>
      {n !== undefined && <span className={cn('hidden text-[11px] xl:inline', current === id ? 'text-white/60' : 'text-gray-400')}>{n}</span>}
    </button>
  );
  return (
    <nav className="df-card flex w-28 shrink-0 flex-col gap-1 overflow-y-auto p-2 xl:w-44" aria-label="Categories">
      {hasPopular && tab(POPULAR, 'Popular', <Flame size={16} />, '#F59E0B')}
      {menu.categories.map((c) =>
        tab(c.id, c.name, <span className="block h-3 w-3 rounded-full" style={{ background: colours.get(c.id) }} />, colours.get(c.id)!, count(c.id)),
      )}
      {tab(ALL_ITEMS, 'All items', <LayoutGrid size={16} />, '#9CA3AF', menu.products.length)}
    </nav>
  );
}

/** Two letters for a tile with no photo: "Chicken Kottu" -> "CK". */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * One item: its photo (kept on this PC, so it shows offline) with the name on
 * a band in the category's colour, and the price. An item without a photo,
 * or whose photo has not downloaded yet, gets a coloured tile with its initials.
 */
export function ProductTile({
  product,
  colour,
  price,
  highlight,
  popular,
  onPick,
}: {
  product: BranchMenuProduct;
  colour: string;
  price: string;
  highlight: boolean;
  popular: boolean;
  onPick: () => void;
}) {
  const file = menuImageFile(product.imagePath);
  // A new photo may still be downloading: show the coloured tile and look again a few times.
  const [failed, setFailed] = useState<{ file: string; tries: number } | null>(null);
  const tries = failed?.file === file ? failed.tries : 0;
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (tries === 0 || tries > 8) return;
    const timer = setTimeout(() => setRetry((r) => r + 1), 4000);
    return () => clearTimeout(timer);
  }, [tries]);
  const waiting = tries > 0 && retry < tries;
  const showPhoto = file !== null && !waiting && tries <= 8;
  const choices = product.variants.length > 0 ? (product.options.length > 0 ? product.options.map((o) => o.name).join(' · ') : `${product.variants.length} sizes`) : null;
  return (
    <button
      type="button"
      data-testid="menu-item"
      onClick={onPick}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition hover:shadow-lg active:scale-95',
        highlight ? 'border-gold ring-2 ring-gold' : 'border-gray-200/70',
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden" style={{ background: `linear-gradient(135deg, ${colour}99, ${colour})` }}>
        {showPhoto ? (
          <img
            src={`dfimg://menu/${file}${retry ? `?try=${retry}` : ''}`}
            alt=""
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover transition group-hover:scale-105"
            onError={() => setFailed({ file: file!, tries: tries + 1 })}
          />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <div className="flex flex-col items-center gap-1 text-white drop-shadow">
              <UtensilsCrossed size={18} className="opacity-80" />
              <span className="text-2xl font-black tracking-wide">{initials(product.name)}</span>
            </div>
          </div>
        )}
        <span className="absolute top-1.5 right-1.5 rounded-lg bg-white/95 px-1.5 py-0.5 text-xs font-bold text-ink shadow-sm">{price}</span>
        {popular && (
          <span className="absolute top-1.5 left-1.5 grid h-6 w-6 place-items-center rounded-full bg-amber-400 text-white shadow" title="Popular">
            <Star size={13} fill="currentColor" />
          </span>
        )}
      </div>
      <div className="flex min-h-11 flex-1 flex-col justify-center px-2 py-1.5 text-white" style={{ background: colour }}>
        <span className="line-clamp-2 text-[13px] leading-tight font-semibold">{product.name}</span>
        {choices && <span className="truncate text-[11px] opacity-80">{choices}</span>}
      </div>
    </button>
  );
}
