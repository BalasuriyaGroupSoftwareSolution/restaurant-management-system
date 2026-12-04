import { useEffect, useState } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { Product } from '../Menu/menu.types';
import { useTenantBranch } from './useTenantBranch';
import '../Menu/Menu.scss';

interface Level {
  stockItemId: string;
  name: string;
  unitCode: string;
  quantity: number;
  reorderLevel: number;
  low: boolean;
  valueMinor: number | null;
}

interface CountLine {
  stockItemId: string;
  name: string;
  unitCode: string;
  expectedMilli: number;
  countedMilli: number;
  varianceMilli: number;
  varianceValueMinor: number | null;
}

interface StockCount {
  id: string;
  countedAt: string;
  note: string | null;
  lines: CountLine[];
}

interface RecipeLine {
  stockItemId: string;
  variantId: string | null;
  quantity: number;
}

const UNITS = ['KG', 'G', 'L', 'ML', 'EACH', 'BOTTLE', 'PORTION'];

/**
 * Stage 11: stock. Items are shared by all branches; each branch has its own
 * quantities. Paid sales use stock up automatically from each dish's recipe.
 * Deliveries, waste and corrections are typed here; a stock count books the
 * difference and shows what it is worth.
 */
export const StockPage = () => {
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const { memberships, tenantId, setTenantId, branches, branchId, setBranchId, currency } = useTenantBranch(fail);
  const [levels, setLevels] = useState<Level[]>([]);
  const [counts, setCounts] = useState<StockCount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  // New item form.
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('KG');
  const [cost, setCost] = useState('');
  const [reorder, setReorder] = useState('');

  // Stock count form: counted quantity per item.
  const [counted, setCounted] = useState<Record<string, string>>({});

  // Recipe editor.
  const [productId, setProductId] = useState('');
  const [recipe, setRecipe] = useState<RecipeLine[]>([]);

  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    Promise.all([
      dfApi<Level[]>('get', `/branches/${branchId}/stock`, tenantId),
      dfApi<StockCount[]>('get', `/branches/${branchId}/stock-counts`, tenantId),
      dfApi<Product[]>('get', '/menu/products', tenantId),
    ])
      .then(([l, c, p]) => {
        if (!live) return;
        setLevels(l);
        setCounts(c);
        setProducts(p);
        setError(null);
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, tick]);

  const chooseProduct = (id: string) => {
    setProductId(id);
    setRecipe([]);
    if (tenantId && id) dfApi<RecipeLine[]>('get', `/menu/products/${id}/recipe`, tenantId).then(setRecipe).catch(fail);
  };

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const qty = (milli: number) => (milli / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setError(null);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const addItem = () =>
    run(async () => {
      await dfApi('post', '/stock-items', tenantId, {
        name,
        unitCode: unit,
        unitCostMinor: cost.trim() ? parseToMinor(cost, 2) : null,
        reorderLevel: reorder.trim() ? Number(reorder) : 0,
      });
      setName('');
      setCost('');
      setReorder('');
    });

  const move = (l: Level, type: 'RECEIVE' | 'WASTE' | 'ADJUST') =>
    run(async () => {
      const amount = window.prompt(
        type === 'RECEIVE' ? `Delivery of ${l.name}: how many ${l.unitCode}?` : type === 'WASTE' ? `${l.name} thrown away: how many ${l.unitCode}?` : `Correct ${l.name} by how many ${l.unitCode}? (negative to reduce)`,
      );
      if (!amount) return;
      let unitCostMinor: number | undefined;
      let reason: string | undefined;
      if (type === 'RECEIVE') {
        const c = window.prompt(`Cost of one ${l.unitCode} (optional)`);
        if (c) unitCostMinor = parseToMinor(c, 2);
      } else {
        reason = window.prompt('Reason') ?? undefined;
      }
      await dfApi('post', `/branches/${branchId}/stock-movements`, tenantId, { stockItemId: l.stockItemId, type, quantity: Number(amount), unitCostMinor, reason });
    });

  const saveCount = () =>
    run(async () => {
      const lines = Object.entries(counted)
        .filter(([, v]) => v.trim() !== '')
        .map(([stockItemId, v]) => ({ stockItemId, counted: Number(v) }));
      if (!lines.length) throw new Error('Enter at least one counted quantity');
      await dfApi('post', `/branches/${branchId}/stock-counts`, tenantId, { lines, note: 'Stock count' });
      setCounted({});
    });

  const saveRecipe = () => run(() => dfApi('put', `/menu/products/${productId}/recipe`, tenantId, { lines: recipe }));
  const product = products.find((p) => p.id === productId);

  return (
    <div>
      <Header brandTitle="DineFlow" dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} settingsPath={`/${PORTAL_ROUTES.SETTINGS}`} />
      <main className="container menu-page">
        <div className="card menu-toolbar">
          <label>
            Restaurant
            <select value={tenantId ?? ''} onChange={(e) => setTenantId(e.target.value)}>
              {memberships.map((m) => (
                <option key={m.tenant.id} value={m.tenant.id}>
                  {m.tenant.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Branch
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}: {b.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}

        <div className="card">
          <h3>Stock at this branch</h3>
          <table className="menu-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>In stock</th>
                <th>Reorder below</th>
                <th>Value</th>
                <th>Counted now</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {levels.map((l) => (
                <tr key={l.stockItemId} className={l.low ? 'menu-error' : ''}>
                  <td>{l.name}</td>
                  <td>
                    {l.quantity} {l.unitCode} {l.low && '(low)'}
                  </td>
                  <td>{l.reorderLevel}</td>
                  <td>{l.valueMinor === null ? '' : money(l.valueMinor)}</td>
                  <td>
                    <input aria-label={`Counted ${l.name}`} inputMode="decimal" size={6} value={counted[l.stockItemId] ?? ''} onChange={(e) => setCounted({ ...counted, [l.stockItemId]: e.target.value })} />
                  </td>
                  <td>
                    <button type="button" className="btn btn-outline" onClick={() => void move(l, 'RECEIVE')}>
                      Delivery
                    </button>{' '}
                    <button type="button" className="btn btn-outline" onClick={() => void move(l, 'WASTE')}>
                      Waste
                    </button>{' '}
                    <button type="button" className="btn btn-outline" onClick={() => void move(l, 'ADJUST')}>
                      Correct
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn-primary" onClick={() => void saveCount()}>
            Save stock count
          </button>
        </div>

        <div className="card">
          <h3>Add a stock item</h3>
          <div className="menu-toolbar">
            <input aria-label="Item name" placeholder="e.g. Basmati rice" value={name} onChange={(e) => setName(e.target.value)} />
            <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
              {UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
            <input aria-label="Cost per unit" placeholder={`Cost per unit (${currency})`} value={cost} onChange={(e) => setCost(e.target.value)} />
            <input aria-label="Reorder level" placeholder="Reorder below" value={reorder} onChange={(e) => setReorder(e.target.value)} />
            <button type="button" className="btn btn-primary" onClick={() => void addItem()}>
              Add
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Recipes</h3>
          <p>What one sold dish uses. Sales use up stock from these when the paid order reaches the cloud.</p>
          <select aria-label="Dish" value={productId} onChange={(e) => chooseProduct(e.target.value)}>
            <option value="">Choose a dish</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {product && (
            <>
              <table className="menu-table">
                <tbody>
                  {recipe.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <select value={r.stockItemId} onChange={(e) => setRecipe(recipe.map((x, j) => (j === i ? { ...x, stockItemId: e.target.value } : x)))}>
                          {levels.map((l) => (
                            <option key={l.stockItemId} value={l.stockItemId}>
                              {l.name} ({l.unitCode})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select value={r.variantId ?? ''} onChange={(e) => setRecipe(recipe.map((x, j) => (j === i ? { ...x, variantId: e.target.value || null } : x)))}>
                          <option value="">All sizes</option>
                          {product.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} only
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input inputMode="decimal" size={6} value={r.quantity} onChange={(e) => setRecipe(recipe.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)))} />
                      </td>
                      <td>
                        <button type="button" className="btn btn-outline" onClick={() => setRecipe(recipe.filter((_, j) => j !== i))}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" className="btn btn-outline" disabled={!levels.length} onClick={() => setRecipe([...recipe, { stockItemId: levels[0]!.stockItemId, variantId: null, quantity: 1 }])}>
                Add ingredient
              </button>{' '}
              <button type="button" className="btn btn-primary" onClick={() => void saveRecipe()}>
                Save recipe
              </button>
            </>
          )}
        </div>

        <div className="card">
          <h3>Stock counts</h3>
          {counts.map((c) => (
            <div key={c.id}>
              <h4>{new Date(c.countedAt).toLocaleString()}</h4>
              <table className="menu-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Expected</th>
                    <th>Counted</th>
                    <th>Difference</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {c.lines.map((l) => (
                    <tr key={l.stockItemId} className={l.varianceMilli < 0 ? 'menu-error' : ''}>
                      <td>{l.name}</td>
                      <td>
                        {qty(l.expectedMilli)} {l.unitCode}
                      </td>
                      <td>{qty(l.countedMilli)}</td>
                      <td>{qty(l.varianceMilli)}</td>
                      <td>{l.varianceValueMinor === null ? '' : money(l.varianceValueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {counts.length === 0 && <p>No counts yet.</p>}
        </div>
      </main>
    </div>
  );
};
