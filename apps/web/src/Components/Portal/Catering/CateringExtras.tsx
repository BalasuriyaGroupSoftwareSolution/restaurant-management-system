import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, Drawer, EmptyState, Field, FieldRow, Notice, Panel, RowMenu, StatCard, StatGrid } from '../UI/ui';

export interface PackageItem {
  productId: string | null;
  description: string;
  quantity: number;
}
export interface Package {
  id: string;
  name: string;
  description: string | null;
  pricePerGuestMinor: number;
  minGuests: number;
  items: PackageItem[];
  active: boolean;
}
export interface Dish {
  id: string;
  name: string;
  priceMinor: number;
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type PkgForm = { id: string | null; name: string; description: string; price: string; minGuests: string; active: boolean; items: { productId: string; description: string; quantity: string }[] };

/** Set menus sold per guest. Each dish linked to the menu can be costed from its recipe. */
export function PackagesPanel({ tenantId, dishes, packages, reload, money, currency, onError }: { tenantId: string; dishes: Dish[]; packages: Package[] | null; reload: () => void; money: (m: number) => string; currency: string; onError: (e: string) => void }) {
  const [form, setForm] = useState<PkgForm | null>(null);
  const save = async () => {
    if (!form) return;
    const body = {
      name: form.name,
      description: form.description || null,
      pricePerGuestMinor: Math.round(Number(form.price || 0) * 100),
      minGuests: Number(form.minGuests),
      active: form.active,
      items: form.items.filter((i) => i.description.trim()).map((i) => ({ productId: i.productId || null, description: i.description, quantity: Number(i.quantity) })),
    };
    try {
      await (form.id ? dfApi('put', `/catering-packages/${form.id}`, tenantId, body) : dfApi('post', '/catering-packages', tenantId, body));
      setForm(null);
      reload();
    } catch (e) {
      onError(errText(e));
    }
  };
  const edit = (p: Package) => setForm({ id: p.id, name: p.name, description: p.description ?? '', price: String(p.pricePerGuestMinor / 100), minGuests: String(p.minGuests), active: p.active, items: p.items.map((i) => ({ productId: i.productId ?? '', description: i.description, quantity: String(i.quantity) })) });
  return (
    <Panel
      title="Packages"
      description="Set menus sold per guest. Orders keep the dishes as they were when the quote was made."
      flush
      actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ id: null, name: '', description: '', price: '', minGuests: '20', active: true, items: [{ productId: '', description: '', quantity: '1' }] })}>
          <Plus size={14} /> New package
        </button>
      }
    >
      {packages && packages.length === 0 ? (
        <EmptyState title="No packages yet" text="For example: Wedding buffet A, rice and three curries, from 50 guests." />
      ) : (
        <table className="ui-table" data-testid="catering-packages">
          <tbody>
            {packages?.map((p) => (
              <tr key={p.id} className={p.active ? undefined : 'muted'}>
                <td>
                  <strong>{p.name}</strong> {!p.active && <Badge>Not sold</Badge>}
                  <div className="muted">{p.items.map((i) => (i.quantity === 1 ? i.description : `${i.quantity} × ${i.description}`)).join(', ')}</div>
                </td>
                <td className="num">{money(p.pricePerGuestMinor)} a guest</td>
                <td className="num">from {p.minGuests}</td>
                <td className="num">
                  <RowMenu items={[{ label: 'Edit', onClick: () => edit(p) }]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        wide
        title={form?.id ? 'Edit package' : 'New package'}
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.name.trim() || !form.items.some((i) => i.description.trim())} onClick={() => void save()}>
            Save package
          </button>
        }
      >
        {form && (
          <>
            <FieldRow>
              <Field label="Name">
                <input maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label={`Price a guest (${currency})`}>
                <input type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              </Field>
              <Field label="Fewest guests">
                <input type="number" min={1} value={form.minGuests} onChange={(e) => setForm({ ...form, minGuests: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Description">
              <input maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Dish from the menu</th>
                  <th>Shown as</th>
                  <th style={{ width: 110 }}>Per guest</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.items.map((it, i) => {
                  const set = (patch: Partial<typeof it>) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <tr key={i}>
                      <td>
                        <select aria-label="Dish" value={it.productId} onChange={(e) => set({ productId: e.target.value, description: it.description || dishes.find((d) => d.id === e.target.value)?.name || '' })}>
                          <option value="">Not on the menu (not costed)</option>
                          {dishes.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input aria-label="Shown as" maxLength={200} value={it.description} onChange={(e) => set({ description: e.target.value })} style={{ width: '100%' }} />
                      </td>
                      <td>
                        <input aria-label="Per guest" type="number" min={0} step="any" value={it.quantity} onChange={(e) => set({ quantity: e.target.value })} style={{ width: '100%' }} />
                      </td>
                      <td>
                        {form.items.length > 1 && (
                          <button type="button" className="btn btn-ghost btn-sm" aria-label="Remove dish" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ ...form, items: [...form.items, { productId: '', description: '', quantity: '1' }] })}>
              <Plus size={14} /> Add dish
            </button>
            <label className="ui-check">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Still sold
            </label>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

interface Costing {
  number: string;
  guests: number;
  totalMinor: number;
  foodCostMinor: number;
  marginMinor: number;
  foodCostBp: number | null;
  costPerGuestMinor: number;
  lines: { description: string; quantity: number; priceMinor: number; costMinor: number; complete: boolean }[];
  notCosted: string[];
  ingredients: { stockItemId: string; name: string; unitCode: string; neededMilli: number; onHandMilli: number; shortMilli: number; costMinor: number | null }[];
}
const qty = (milli: number) => (milli / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });

/** What an event should cost to make, and the ingredients to have ready. */
export function CostingDrawer({ tenantId, orderId, onClose, money }: { tenantId: string; orderId: string | null; onClose: () => void; money: (m: number) => string }) {
  const [res, setRes] = useState<{ id: string; data?: Costing; error?: string } | null>(null);
  useEffect(() => {
    if (!orderId) return;
    let live = true;
    dfApi<Costing>('get', `/catering/${orderId}/costing`, tenantId)
      .then((data) => live && setRes({ id: orderId, data }))
      .catch((e: unknown) => live && setRes({ id: orderId, error: errText(e) }));
    return () => {
      live = false;
    };
  }, [tenantId, orderId]);
  const shown = res && res.id === orderId ? res : null;
  const data = shown?.data ?? null;
  const error = shown?.error ?? null;
  return (
    <Drawer open={!!orderId} wide title={data ? `Cost of ${data.number}` : 'Event cost'} description="An estimate from each dish's recipe and today's ingredient costs." onClose={onClose}>
      {error && <Notice tone="warning">{error}</Notice>}
      {data && (
        <>
          <StatGrid>
            <StatCard label="Food cost" value={money(data.foodCostMinor)} hint={data.foodCostBp === null ? undefined : `${(data.foodCostBp / 100).toFixed(1)}% of the price`} />
            <StatCard label="Margin" value={money(data.marginMinor)} />
            <StatCard label="Cost a guest" value={money(data.costPerGuestMinor)} hint={`${data.guests} guests`} />
          </StatGrid>
          {data.notCosted.length > 0 && <Notice tone="warning">Not costed (no dish or no recipe with costs): {data.notCosted.join(', ')}.</Notice>}
          <table className="ui-table">
            <thead>
              <tr>
                <th>Line</th>
                <th className="num">Price</th>
                <th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    {l.description} <span className="muted">× {l.quantity}</span>
                  </td>
                  <td className="num">{money(l.priceMinor)}</td>
                  <td className="num">
                    {money(l.costMinor)}
                    {!l.complete && <div className="muted">part costed</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Ingredients to have ready</h3>
          {data.ingredients.length === 0 ? (
            <EmptyState title="No recipes on this order" text="Link lines or package dishes to menu dishes with recipes to see the ingredients." />
          ) : (
            <table className="ui-table" data-testid="catering-ingredients">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th className="num">Needed</th>
                  <th className="num">In stock now</th>
                  <th className="num">To buy</th>
                </tr>
              </thead>
              <tbody>
                {data.ingredients.map((g) => (
                  <tr key={g.stockItemId}>
                    <td>{g.name}</td>
                    <td className="num">
                      {qty(g.neededMilli)} {g.unitCode}
                    </td>
                    <td className="num">
                      {qty(g.onHandMilli)} {g.unitCode}
                    </td>
                    <td className="num">{g.shortMilli > 0 ? <Badge tone="warning">{`${qty(g.shortMilli)} ${g.unitCode}`}</Badge> : <span className="muted">Enough</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Drawer>
  );
}
