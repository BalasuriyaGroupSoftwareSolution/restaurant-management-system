import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, ChefHat, Percent, Plus, Trash2, TrendingDown } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Bars, Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, StatCard, StatGrid, Tabs } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { BatchesPanel, RecipeHistoryPanel, SwapsPanel } from './StockAdvancedPanels';

interface DishCost {
  productId: string;
  name: string;
  variantId: string | null;
  variantName: string | null;
  priceMinor: number;
  priceMode: string;
  costMinor: number;
  marginMinor: number;
  foodCostBp: number | null;
  missingCosts: string[];
}
interface FoodCost {
  netSalesMinor: number;
  theoreticalCostMinor: number;
  theoreticalBp: number | null;
  usage: { saleMinor: number; wasteMinor: number; countMinor: number };
  actualCostMinor: number;
  actualBp: number | null;
  dishes: { productId: string; variantId: string | null; name: string; quantity: number; netSalesMinor: number; costMinor: number; hasRecipe: boolean; foodCostBp: number | null }[];
}
interface Waste {
  totalMinor: number;
  times: number;
  uncosted: number;
  byItem: { stockItemId: string; name: string; unitCode: string; quantity: number; valueMinor: number; times: number }[];
  byReason: { reason: string; valueMinor: number; times: number }[];
  byDay: { day: string; valueMinor: number; times: number }[];
}
interface Transfer {
  id: string;
  number: string;
  fromBranchId: string;
  toBranchId: string;
  note: string | null;
  at: string;
  valueMinor: number;
  lines: { stockItemId: string; name: string; unitCode: string; quantity: number }[];
}
interface StockItem {
  id: string;
  name: string;
  unitCode: string;
  archivedAt?: string | null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pct = (bp: number | null) => (bp === null ? '–' : `${(bp / 100).toFixed(1)}%`);
/** Above 35% of the price is high for most kitchens; the owner can still judge. */
const costTone = (bp: number | null) => (bp === null ? 'neutral' : bp > 3500 ? 'danger' : bp > 3000 ? 'warning' : 'success');
type Days = '7' | '30' | '90';
const DaysTabs = ({ value, onChange }: { value: Days; onChange: (d: Days) => void }) => (
  <Tabs<Days>
    items={[
      { id: '7', label: '7 days' },
      { id: '30', label: '30 days' },
      { id: '90', label: '90 days' },
    ]}
    value={value}
    onChange={onChange}
  />
);

/** Load a report for the last n days; refetches when the inputs change. */
function useReport<T>(tenantId: string, path: string, days: Days, branchId: string, onError: (e: string) => void) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    dfApi<T>('get', `${path}?from=${dayKey(Number(days) - 1)}&to=${dayKey()}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => live && setData(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, path, days, branchId, onError]);
  return data;
}

function DishCostsPanel({ tenantId, money, onError }: { tenantId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const [rows, setRows] = useState<DishCost[] | null>(null);
  useEffect(() => {
    dfApi<DishCost[]>('get', '/reports/dish-costs', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  return (
    <Panel title="Dish cost" description="The cost of one portion from its recipe, at today's ingredient costs, against the menu price. Prices that include tax are compared as they are." flush>
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={ChefHat} title="No recipes yet" text="Add recipes to menu items (Stock, Recipes) to see what each dish costs to make." />
      ) : (
        <table className="ui-table" data-testid="dish-costs">
          <thead>
            <tr>
              <th>Dish</th>
              <th className="num">Price</th>
              <th className="num">Cost</th>
              <th className="num">Margin</th>
              <th className="num">Food cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.productId}|${r.variantId ?? ''}`}>
                <td>
                  <strong>{r.name}</strong>
                  {r.variantName && <span className="muted"> · {r.variantName}</span>}
                  {r.missingCosts.length > 0 && <div className="muted">No cost yet for {r.missingCosts.join(', ')}</div>}
                </td>
                <td className="num">{money(r.priceMinor)}</td>
                <td className="num">{money(r.costMinor)}</td>
                <td className="num">{money(r.marginMinor)}</td>
                <td className="num">
                  <Badge tone={costTone(r.foodCostBp)}>{pct(r.foodCostBp)}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function FoodCostPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const r = useReport<FoodCost>(tenantId, '/reports/food-cost', days, branchId, onError);
  return (
    <>
      <Panel flush>
        <DaysTabs value={days} onChange={setDays} />
      </Panel>
      {r && (
        <>
          <StatGrid>
            <StatCard label="Sales without tax" value={money(r.netSalesMinor)} icon={Percent} />
            <StatCard label="Food cost by recipes" value={pct(r.theoreticalBp)} hint={money(r.theoreticalCostMinor)} icon={ChefHat} tone="info" />
            <StatCard
              label="Food cost actually used"
              value={pct(r.actualBp)}
              hint={`Sales ${money(r.usage.saleMinor)} · waste ${money(r.usage.wasteMinor)} · count differences ${money(r.usage.countMinor)}`}
              icon={TrendingDown}
              tone={r.actualBp !== null && r.theoreticalBp !== null && r.actualBp > r.theoreticalBp + 200 ? 'warning' : 'success'}
            />
          </StatGrid>
          <Panel title="By dish" description="Dishes without a recipe count in sales but not in cost." flush>
            {r.dishes.length === 0 ? (
              <EmptyState icon={ChefHat} title="No sales in this period" />
            ) : (
              <table className="ui-table" data-testid="food-cost">
                <thead>
                  <tr>
                    <th>Dish</th>
                    <th className="num">Sold</th>
                    <th className="num">Sales</th>
                    <th className="num">Cost</th>
                    <th className="num">Food cost</th>
                  </tr>
                </thead>
                <tbody>
                  {r.dishes.map((d) => (
                    <tr key={`${d.productId}|${d.variantId ?? ''}`}>
                      <td>{d.name}</td>
                      <td className="num">{d.quantity}</td>
                      <td className="num">{money(d.netSalesMinor)}</td>
                      <td className="num">{d.hasRecipe ? money(d.costMinor) : 'No recipe'}</td>
                      <td className="num">
                        <Badge tone={costTone(d.foodCostBp)}>{pct(d.foodCostBp)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </>
      )}
    </>
  );
}

function WastePanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const w = useReport<Waste>(tenantId, '/reports/waste', days, branchId, onError);
  return (
    <>
      <Panel flush>
        <DaysTabs value={days} onChange={setDays} />
      </Panel>
      {w && (
        <>
          <StatGrid>
            <StatCard label="Wasted" value={money(w.totalMinor)} hint={`${w.times} times${w.uncosted ? `, ${w.uncosted} with no cost` : ''}`} icon={Trash2} tone={w.totalMinor > 0 ? 'warning' : 'success'} />
          </StatGrid>
          {w.byDay.length > 0 && (
            <Panel title="By day">
              <Bars items={w.byDay.map((d) => ({ key: d.day, label: d.day.slice(5), value: d.valueMinor, title: `${money(d.valueMinor)}, ${d.times} times` }))} />
            </Panel>
          )}
          <Panel title="By item" flush>
            {w.byItem.length === 0 ? (
              <EmptyState icon={Trash2} title="No waste recorded" text="Record waste on the Stock page, with a reason, to see it here." />
            ) : (
              <table className="ui-table" data-testid="waste-items">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Quantity</th>
                    <th className="num">Times</th>
                    <th className="num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {w.byItem.map((i) => (
                    <tr key={i.stockItemId}>
                      <td>{i.name}</td>
                      <td className="num">
                        {i.quantity} {i.unitCode}
                      </td>
                      <td className="num">{i.times}</td>
                      <td className="num">{money(i.valueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          {w.byReason.length > 0 && (
            <Panel title="By reason" flush>
              <table className="ui-table">
                <tbody>
                  {w.byReason.map((r) => (
                    <tr key={r.reason}>
                      <td style={{ textTransform: 'capitalize' }}>{r.reason}</td>
                      <td className="num">{r.times} times</td>
                      <td className="num">{money(r.valueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
    </>
  );
}

type TransferForm = { fromBranchId: string; toBranchId: string; note: string; lines: { stockItemId: string; quantity: string }[] };

function TransfersPanel({ tenantId, branches, money, onError }: { tenantId: string; branches: { id: string; name: string }[]; money: (m: number) => string; onError: (e: string) => void }) {
  const [rows, setRows] = useState<Transfer[] | null>(null);
  const [items, setItems] = useState<StockItem[]>([]);
  const [form, setForm] = useState<TransferForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    dfApi<Transfer[]>('get', '/stock-transfers', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  useEffect(() => {
    dfApi<StockItem[]>('get', '/stock-items', tenantId)
      .then((r) => setItems(r.filter((i) => !i.archivedAt)))
      .catch(() => setItems([]));
  }, [tenantId]);
  const name = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  const valid = !!form && !!form.fromBranchId && !!form.toBranchId && form.fromBranchId !== form.toBranchId && form.lines.length > 0 && form.lines.every((l) => l.stockItemId && Number(l.quantity) > 0);
  const save = async () => {
    if (!form) return;
    setBusy(true);
    setProblem(null);
    try {
      await dfApi('post', '/stock-transfers', tenantId, { fromBranchId: form.fromBranchId, toBranchId: form.toBranchId, note: form.note || null, lines: form.lines.map((l) => ({ stockItemId: l.stockItemId, quantity: Number(l.quantity) })) });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const setLine = (i: number, patch: Partial<TransferForm['lines'][number]>) => form && setForm({ ...form, lines: form.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  if (branches.length < 2) return <EmptyState icon={ArrowRightLeft} title="One branch only" text="Transfers move stock between your branches. Add a second branch to use them." />;
  return (
    <Panel
      title="Transfers"
      description="Send stock from one branch to another. It leaves one branch and arrives at the other in one step; send it back to undo."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ fromBranchId: branches[0]!.id, toBranchId: branches[1]!.id, note: '', lines: [{ stockItemId: '', quantity: '' }] })}>
          <Plus size={16} /> New transfer
        </button>
      }
      flush
    >
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={ArrowRightLeft} title="No transfers yet" />
      ) : (
        <table className="ui-table" data-testid="transfers">
          <thead>
            <tr>
              <th>Transfer</th>
              <th>From</th>
              <th>To</th>
              <th>Items</th>
              <th className="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>{t.number}</strong>
                  <div className="muted">{new Date(t.at).toLocaleString()}</div>
                </td>
                <td>{name(t.fromBranchId)}</td>
                <td>{name(t.toBranchId)}</td>
                <td>
                  {t.lines.map((l) => `${l.quantity} ${l.unitCode} ${l.name}`).join(', ')}
                  {t.note && <div className="muted">{t.note}</div>}
                </td>
                <td className="num">{money(t.valueMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title="New transfer"
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={() => void save()}>
              Send stock
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            <FieldRow>
              <Field label="From">
                <select aria-label="From branch" value={form.fromBranchId} onChange={(e) => setForm({ ...form, fromBranchId: e.target.value })}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="To">
                <select aria-label="To branch" value={form.toBranchId} onChange={(e) => setForm({ ...form, toBranchId: e.target.value })}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldRow>
            {form.lines.map((l, i) => (
              <FieldRow key={i}>
                <Field label={`Item ${i + 1}`}>
                  <select aria-label={`Item ${i + 1}`} value={l.stockItemId} onChange={(e) => setLine(i, { stockItemId: e.target.value })}>
                    <option value="">Choose…</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.unitCode})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Quantity">
                  <input aria-label={`Quantity ${i + 1}`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                </Field>
              </FieldRow>
            ))}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ ...form, lines: [...form.lines, { stockItemId: '', quantity: '' }] })}>
              <Plus size={14} /> Add item
            </button>
            <Field label="Note" wide>
              <input aria-label="Note" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

type Tab = 'dishes' | 'food' | 'waste' | 'transfers' | 'batches' | 'swaps' | 'history';

/** Phase 3: what dishes cost, food cost over time, waste, and moving stock between branches. */
export const FoodCostPage = () => {
  const { tenantId, branchId, branches, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('dishes');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  return (
    <div className="ui-page">
      <PageHeader title="Food cost" description="What your dishes cost to make, what the kitchen really used, what was thrown away, and stock moved between branches." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'dishes', label: 'Dish cost' },
          { id: 'food', label: 'Food cost' },
          { id: 'waste', label: 'Waste' },
          { id: 'transfers', label: 'Transfers' },
          { id: 'batches', label: 'Batches & expiry' },
          { id: 'swaps', label: 'Ingredient swaps' },
          { id: 'history', label: 'Recipe history' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId && tab === 'dishes' && (
        <FeatureGate feature="recipes.costing" name="Food cost">
          <DishCostsPanel tenantId={tenantId} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'food' && (
        <FeatureGate feature="recipes.costing" name="Food cost">
          <FoodCostPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'waste' && (
        <FeatureGate feature="waste.analytics" name="Waste reports">
          <WastePanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'transfers' && (
        <FeatureGate feature="inventory.advanced" name="Advanced stock">
          <TransfersPanel tenantId={tenantId} branches={branches} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'batches' && (
        <FeatureGate feature="inventory.advanced" name="Advanced stock">
          <BatchesPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'swaps' && (
        <FeatureGate feature="inventory.advanced" name="Advanced stock">
          <SwapsPanel tenantId={tenantId} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'history' && (
        <FeatureGate feature="inventory.advanced" name="Advanced stock">
          <RecipeHistoryPanel tenantId={tenantId} money={money} onError={onError} />
        </FeatureGate>
      )}
    </div>
  );
};
