import { useMemo, useState } from 'react';
import { photoUrl } from '../../Portal/Menu/menu-photo-api';
import { money, type BasketLine, type Product, type PublicMenu } from './ordering-api';

/** The menu as the store, kiosk and waiter pages get it (public fields only). */
const fromPrice = (p: Product) => (p.variants.length ? Math.min(...p.variants.map((v) => v.priceMinor)) : p.priceMinor);

/** Size and extras for one item, then Add. */
function Customise({ menu, product, currency, onAdd, onClose }: { menu: PublicMenu; product: Product; currency: string; onAdd: (line: BasketLine) => void; onClose: () => void }) {
  const [variantId, setVariantId] = useState<string | null>(product.variants[0]?.id ?? null);
  const [mods, setMods] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const groups = product.modifierGroupIds.map((id) => menu.modifierGroups.find((g) => g.id === id)).filter((g): g is PublicMenu['modifierGroups'][number] => !!g);
  const variant = product.variants.find((v) => v.id === variantId) ?? null;
  const chosen = groups.flatMap((g) => g.modifiers.filter((m) => mods.includes(m.id)));
  const unit = (variant?.priceMinor ?? product.priceMinor) + chosen.reduce((s, m) => s + m.priceMinor, 0);
  const problem = groups.find((g) => {
    const n = g.modifiers.filter((m) => mods.includes(m.id)).length;
    return n < g.minSelect || n > g.maxSelect;
  });
  const toggle = (g: PublicMenu['modifierGroups'][number], id: string) => {
    if (mods.includes(id)) return setMods(mods.filter((m) => m !== id));
    const inGroup = g.modifiers.filter((m) => mods.includes(m.id));
    // One choice only: swap it.
    if (g.maxSelect === 1 && inGroup.length) return setMods([...mods.filter((m) => !inGroup.some((x) => x.id === m)), id]);
    if (inGroup.length >= g.maxSelect) return;
    setMods([...mods, id]);
  };
  return (
    <div className="ord-sheet" role="dialog" aria-label={product.name}>
      <div className="ord-sheet-card">
        <h2>{product.name}</h2>
        {product.description && <p className="ord-muted">{product.description}</p>}
        {product.variants.length > 0 && (
          <fieldset>
            <legend>Size</legend>
            <div className="ord-chips">
              {product.variants.map((v) => (
                <button key={v.id} type="button" className={v.id === variantId ? 'is-on' : ''} onClick={() => setVariantId(v.id)}>
                  {v.name} · {money(currency, v.priceMinor)}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {groups.map((g) => (
          <fieldset key={g.id}>
            <legend>
              {g.name}
              <span className="ord-muted"> {g.minSelect > 0 ? `choose ${g.minSelect === g.maxSelect ? g.minSelect : `${g.minSelect} to ${g.maxSelect}`}` : `up to ${g.maxSelect}`}</span>
            </legend>
            <div className="ord-chips">
              {g.modifiers.map((m) => (
                <button key={m.id} type="button" className={mods.includes(m.id) ? 'is-on' : ''} onClick={() => toggle(g, m.id)}>
                  {m.name}
                  {m.priceMinor ? ` +${money(currency, m.priceMinor)}` : ''}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        <label>
          Note for the kitchen
          <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: no onions" />
        </label>
        <div className="ord-row">
          <div className="ord-qty">
            <button type="button" aria-label="One less" onClick={() => setQuantity(Math.max(1, quantity - 1))}>
              −
            </button>
            <span>{quantity}</span>
            <button type="button" aria-label="One more" onClick={() => setQuantity(Math.min(99, quantity + 1))}>
              +
            </button>
          </div>
          <button type="button" className="ord-btn ord-btn-light" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ord-btn ord-btn-primary"
            disabled={!!problem}
            title={problem ? `${problem.name}: choose ${problem.minSelect}` : undefined}
            onClick={() =>
              onAdd({
                key: `${product.id}|${variantId ?? ''}|${[...mods].sort().join(',')}|${note.trim()}`,
                productId: product.id,
                variantId,
                modifierIds: mods,
                quantity,
                note,
                label: [product.name, variant?.name, chosen.map((m) => m.name).join(', ')].filter(Boolean).join(' · '),
                unitPriceMinor: unit,
              })
            }
          >
            Add {money(currency, unit * quantity)}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Categories, item cards and the customise sheet. Adding the same choice again adds to its quantity. */
export function MenuPicker({ menu, currency, lines, onChange, big = false }: { menu: PublicMenu; currency: string; lines: BasketLine[]; onChange: (lines: BasketLine[]) => void; big?: boolean }) {
  const [category, setCategory] = useState(menu.categories[0]?.id ?? '');
  const [open, setOpen] = useState<Product | null>(null);
  const products = useMemo(() => menu.products.filter((p) => p.categoryId === category), [menu, category]);
  const add = (line: BasketLine) => {
    const same = lines.find((l) => l.key === line.key);
    onChange(same ? lines.map((l) => (l.key === line.key ? { ...l, quantity: Math.min(99, l.quantity + line.quantity) } : l)) : [...lines, line]);
    setOpen(null);
  };
  return (
    <div className={big ? 'ord-menu is-big' : 'ord-menu'}>
      <nav className="ord-cats" aria-label="Menu sections">
        {menu.categories.map((c) => (
          <button key={c.id} type="button" className={c.id === category ? 'is-on' : ''} onClick={() => setCategory(c.id)}>
            {c.name}
          </button>
        ))}
      </nav>
      <div className="ord-items">
        {products.map((p) => {
          const url = photoUrl(p.imagePath);
          const quick = p.variants.length === 0 && p.modifierGroupIds.length === 0;
          return (
            <button
              key={p.id}
              type="button"
              className="ord-item"
              onClick={() => (quick ? add({ key: `${p.id}|||`, productId: p.id, variantId: null, modifierIds: [], quantity: 1, note: '', label: p.name, unitPriceMinor: p.priceMinor }) : setOpen(p))}
            >
              {url ? <img src={url} alt="" /> : <span className="ord-item-letter">{p.name.slice(0, 1)}</span>}
              <strong>{p.name}</strong>
              {p.description && <span className="ord-muted">{p.description}</span>}
              <span className="ord-price">
                {p.variants.length ? 'from ' : ''}
                {money(currency, fromPrice(p))}
              </span>
            </button>
          );
        })}
      </div>
      {open && <Customise menu={menu} product={open} currency={currency} onAdd={add} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The basket: change quantities or remove lines. */
export function Basket({ currency, lines, onChange }: { currency: string; lines: BasketLine[]; onChange: (lines: BasketLine[]) => void }) {
  if (!lines.length) return <p className="ord-muted">Nothing yet. Tap an item to add it.</p>;
  const set = (key: string, quantity: number) => onChange(quantity < 1 ? lines.filter((l) => l.key !== key) : lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(99, quantity) } : l)));
  return (
    <ul className="ord-basket">
      {lines.map((l) => (
        <li key={l.key}>
          <div className="ord-qty">
            <button type="button" aria-label={`One less ${l.label}`} onClick={() => set(l.key, l.quantity - 1)}>
              −
            </button>
            <span>{l.quantity}</span>
            <button type="button" aria-label={`One more ${l.label}`} onClick={() => set(l.key, l.quantity + 1)}>
              +
            </button>
          </div>
          <span className="ord-basket-label">
            {l.label}
            {l.note.trim() && <span className="ord-muted"> · {l.note}</span>}
          </span>
          <span>{money(currency, l.unitPriceMinor * l.quantity)}</span>
        </li>
      ))}
    </ul>
  );
}
