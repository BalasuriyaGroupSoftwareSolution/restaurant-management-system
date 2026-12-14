import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, History, Plus, Repeat, Trash2 } from 'lucide-react';
import { parseToMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Panel, StatCard, StatGrid } from '../UI/ui';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
interface StockItem {
  id: string;
  name: string;
  unitCode: string;
  archivedAt?: string | null;
}
function useItems(tenantId: string) {
  const [items, setItems] = useState<StockItem[]>([]);
  useEffect(() => {
    dfApi<StockItem[]>('get', '/stock-items', tenantId)
      .then((r) => setItems(r.filter((i) => !i.archivedAt)))
      .catch(() => setItems([]));
  }, [tenantId]);
  return items;
}
const ItemSelect = ({ label, items, value, onChange }: { label: string; items: StockItem[]; value: string; onChange: (v: string) => void }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Choose…</option>
    {items.map((it) => (
      <option key={it.id} value={it.id}>
        {it.name} ({it.unitCode})
      </option>
    ))}
  </select>
);

interface Batch {
  id: string;
  item: string;
  unitCode: string;
  batchNo: string;
  expiresOn: string;
  received: number;
  onHand: number;
  valueMinor: number;
  state: 'EXPIRED' | 'EXPIRING' | 'OK' | 'USED' | 'WRITTEN_OFF';
  writtenOff: number;
}
const STATE: Record<Batch['state'], { label: string; tone: 'danger' | 'warning' | 'success' | 'neutral' }> = {
  EXPIRED: { label: 'Expired', tone: 'danger' },
  EXPIRING: { label: 'Use soon', tone: 'warning' },
  OK: { label: 'In date', tone: 'success' },
  USED: { label: 'Used up', tone: 'neutral' },
  WRITTEN_OFF: { label: 'Written off', tone: 'neutral' },
};

/** Batches with expiry dates at one branch. */
export function BatchesPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const items = useItems(tenantId);
  const [data, setData] = useState<{ batches: Batch[]; expiredValueMinor: number; expiringValueMinor: number } | null>(null);
  const [form, setForm] = useState<{ stockItemId: string; batchNo: string; expiresOn: string; quantity: string; cost: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!branchId) return;
    dfApi<typeof data>('get', `/branches/${branchId}/stock-batches`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);
  const save = async () => {
    if (!form) return;
    try {
      await dfApi('post', `/branches/${branchId}/stock-batches`, tenantId, { stockItemId: form.stockItemId, batchNo: form.batchNo, expiresOn: form.expiresOn, quantity: Number(form.quantity), unitCostMinor: form.cost.trim() ? parseToMinor(form.cost, 2) : null });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const writeOff = async (b: Batch) => {
    if (!window.confirm(`Write off what is left of batch ${b.batchNo} (${b.onHand} ${b.unitCode}) as waste?`)) return;
    try {
      await dfApi('post', `/stock-batches/${b.id}/write-off`, tenantId);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const valid = !!form && !!form.stockItemId && !!form.batchNo.trim() && !!form.expiresOn && Number(form.quantity) > 0;
  return (
    <>
      {data && (
        <StatGrid>
          <StatCard label="Expired, still on the shelf" value={money(data.expiredValueMinor)} icon={CalendarClock} tone={data.expiredValueMinor > 0 ? 'danger' : 'success'} />
          <StatCard label="Expiring in 14 days" value={money(data.expiringValueMinor)} icon={CalendarClock} tone={data.expiringValueMinor > 0 ? 'warning' : 'success'} />
        </StatGrid>
      )}
      <Panel
        title="Batches and expiry"
        description="Deliveries with a batch number and use-by date. Stock is taken from the batch that expires first, so what is left is the newest stock."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setProblem(null); setForm({ stockItemId: '', batchNo: '', expiresOn: '', quantity: '', cost: '' }); }}>
            <Plus size={16} /> Receive a batch
          </button>
        }
        flush
      >
        {!data ? null : data.batches.length === 0 ? (
          <EmptyState icon={CalendarClock} title="No batches yet" text="Receive a delivery with its batch number and use-by date to track expiry." />
        ) : (
          <table className="ui-table" data-testid="batches">
            <thead>
              <tr>
                <th>Item</th>
                <th>Batch</th>
                <th>Use by</th>
                <th className="num">Left</th>
                <th className="num">Value</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.batches.map((b) => (
                <tr key={b.id}>
                  <td>{b.item}</td>
                  <td>{b.batchNo}</td>
                  <td>{b.expiresOn}</td>
                  <td className="num">
                    {b.onHand} / {b.received} {b.unitCode}
                  </td>
                  <td className="num">{money(b.valueMinor)}</td>
                  <td>
                    <Badge tone={STATE[b.state].tone}>{STATE[b.state].label}</Badge>
                  </td>
                  <td className="num">
                    {(b.state === 'EXPIRED' || b.state === 'EXPIRING') && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => void writeOff(b)}>
                        Write off
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Drawer
          open={!!form}
          title="Receive a batch"
          onClose={() => setForm(null)}
          footer={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!valid} onClick={() => void save()}>
                Receive
              </button>
            </>
          }
        >
          {form && (
            <>
              <ErrorBanner error={problem} />
              <Field label="Item" wide>
                <ItemSelect label="Item" items={items} value={form.stockItemId} onChange={(v) => setForm({ ...form, stockItemId: v })} />
              </Field>
              <FieldRow>
                <Field label="Batch number">
                  <input aria-label="Batch number" maxLength={60} value={form.batchNo} onChange={(e) => setForm({ ...form, batchNo: e.target.value })} />
                </Field>
                <Field label="Use by">
                  <input aria-label="Use by" type="date" value={form.expiresOn} onChange={(e) => setForm({ ...form, expiresOn: e.target.value })} />
                </Field>
              </FieldRow>
              <FieldRow>
                <Field label="Quantity">
                  <input aria-label="Quantity" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
                </Field>
                <Field label="Cost per unit" hint="Leave empty to keep the current cost">
                  <input aria-label="Cost per unit" inputMode="decimal" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
                </Field>
              </FieldRow>
            </>
          )}
        </Drawer>
      </Panel>
    </>
  );
}

interface Swap {
  id: string;
  item: string;
  substitute: string;
  ratio: number;
  note: string | null;
}

/** When a branch runs out of an ingredient, sales use the substitute. */
export function SwapsPanel({ tenantId, onError }: { tenantId: string; onError: (e: string) => void }) {
  const items = useItems(tenantId);
  const [rows, setRows] = useState<Swap[] | null>(null);
  const [form, setForm] = useState<{ stockItemId: string; substituteId: string; ratio: string; note: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<Swap[]>('get', '/stock-substitutions', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  const save = async () => {
    if (!form) return;
    try {
      await dfApi('post', '/stock-substitutions', tenantId, { stockItemId: form.stockItemId, substituteId: form.substituteId, ratio: Number(form.ratio), note: form.note || null });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const remove = async (id: string) => {
    try {
      await dfApi('delete', `/stock-substitutions/${id}`, tenantId);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const valid = !!form && !!form.stockItemId && !!form.substituteId && form.stockItemId !== form.substituteId && Number(form.ratio) > 0;
  return (
    <Panel
      title="Ingredient swaps"
      description="If a branch has run out of an ingredient when a dish is sold, the missing part is taken from its substitute instead, at the ratio you set. The stock history says which sale used it."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setProblem(null); setForm({ stockItemId: '', substituteId: '', ratio: '1', note: '' }); }}>
          <Plus size={16} /> New swap
        </button>
      }
      flush
    >
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={Repeat} title="No swaps" text="For example: when coconut milk runs out, use 0.25 kg of milk powder for each litre." />
      ) : (
        <table className="ui-table" data-testid="swaps">
          <thead>
            <tr>
              <th>When this runs out</th>
              <th>Use</th>
              <th className="num">Per unit</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>{s.item}</td>
                <td>
                  {s.substitute}
                  {s.note && <div className="muted">{s.note}</div>}
                </td>
                <td className="num">{s.ratio}</td>
                <td className="num">
                  <button type="button" className="ui-icon-btn" aria-label={`Remove swap for ${s.item}`} onClick={() => void remove(s.id)}>
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title="New ingredient swap"
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!valid} onClick={() => void save()}>
              Save swap
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            <Field label="When this runs out" wide>
              <ItemSelect label="Ingredient" items={items} value={form.stockItemId} onChange={(v) => setForm({ ...form, stockItemId: v })} />
            </Field>
            <Field label="Use this instead" wide>
              <ItemSelect label="Substitute" items={items} value={form.substituteId} onChange={(v) => setForm({ ...form, substituteId: v })} />
            </Field>
            <FieldRow>
              <Field label="Amount of the substitute per unit" hint="For each unit of the missing item">
                <input aria-label="Ratio" inputMode="decimal" value={form.ratio} onChange={(e) => setForm({ ...form, ratio: e.target.value })} />
              </Field>
              <Field label="Note">
                <input aria-label="Note" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

interface Version {
  version: number;
  savedAt: string;
  lines: { stockItemId: string; item: string; variantId: string | null; quantity: number }[];
  costThenMinor: number;
  costNowMinor: number;
}

/** Every saved recipe of a dish, with its cost then and at today's prices. */
export function RecipeHistoryPanel({ tenantId, money, onError }: { tenantId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [productId, setProductId] = useState('');
  const [rows, setRows] = useState<Version[] | null>(null);
  useEffect(() => {
    dfApi<{ id: string; name: string }[]>('get', '/menu/products', tenantId)
      .then(setProducts)
      .catch(() => setProducts([]));
  }, [tenantId]);
  useEffect(() => {
    if (!productId) return;
    let live = true;
    dfApi<Version[]>('get', `/menu/products/${productId}/recipe-versions`, tenantId)
      .then((r) => live && setRows(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, productId, onError]);
  return (
    <Panel title="Recipe history" description="Each time a recipe is saved it is kept as a new version. Compare what it cost then with what the same recipe costs at today's ingredient prices." flush>
      <div style={{ padding: '0 16px 12px' }}>
        <Field label="Dish">
          <select aria-label="Dish" value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">Choose a dish…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!productId ? null : rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={History} title="No saved versions" text="Versions start from the next time this dish's recipe is saved." />
      ) : (
        <table className="ui-table" data-testid="recipe-versions">
          <thead>
            <tr>
              <th>Version</th>
              <th>Ingredients</th>
              <th className="num">Cost then</th>
              <th className="num">Cost now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.version}>
                <td>
                  <strong>v{v.version}</strong>
                  <div className="muted">{new Date(v.savedAt).toLocaleString()}</div>
                </td>
                <td>{v.lines.map((l) => `${l.quantity} ${l.item}${l.variantId ? ' (one size)' : ''}`).join(', ')}</td>
                <td className="num">{money(v.costThenMinor)}</td>
                <td className="num">
                  {money(v.costNowMinor)}
                  {v.costNowMinor !== v.costThenMinor && (
                    <div>
                      <Badge tone={v.costNowMinor > v.costThenMinor ? 'warning' : 'success'}>
                        {v.costNowMinor > v.costThenMinor ? '+' : '−'}
                        {money(Math.abs(v.costNowMinor - v.costThenMinor))}
                      </Badge>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
