import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { Branch, BranchOverride, Category, Membership, Product, TaxPack } from './menu.types';
import './Menu.scss';

const TENANT_KEY = 'dineflow.tenantId';

/**
 * Stage 3 dashboard screen: the shared menu (categories and products) and one
 * branch's own prices and availability. The POS gets the same menu in Stage 5.
 */
export const MenuPage = () => {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [pack, setPack] = useState<TaxPack | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [overrides, setOverrides] = useState<BranchOverride[]>([]);
  const [error, setError] = useState<string | null>(null);

  const showError = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);

  /** Runs a change the user asked for, then shows its error or clears the last one. */
  const run = useCallback(
    async (work: () => Promise<void>) => {
      try {
        await work();
        setError(null);
      } catch (e) {
        showError(e);
      }
    },
    [showError],
  );

  // Which restaurants this user works for.
  useEffect(() => {
    let live = true;
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        if (!live) return;
        setMemberships(mine);
        setTenantId((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
      })
      .catch(showError);
    return () => {
      live = false;
    };
  }, [showError]);

  const [version, setVersion] = useState(0);
  const reload = useCallback(async () => setVersion((v) => v + 1), []);

  // The chosen restaurant's tax pack, branches and menu.
  useEffect(() => {
    if (!tenantId) return;
    localStorage.setItem(TENANT_KEY, tenantId);
    let live = true;
    Promise.all([
      dfApi<TaxPack>('get', '/tax/pack', tenantId),
      dfApi<Branch[]>('get', '/branches', tenantId),
      dfApi<Category[]>('get', '/menu/categories', tenantId),
      dfApi<Product[]>('get', '/menu/products', tenantId),
    ])
      .then(([p, b, c, prods]) => {
        if (!live) return;
        setPack(p);
        setBranches(b);
        setCategories(c);
        setProducts(prods);
        setBranchId((current) => (current && b.some((x) => x.id === current) ? current : (b[0]?.id ?? '')));
      })
      .catch(showError);
    return () => {
      live = false;
    };
  }, [tenantId, version, showError]);

  // The chosen branch's own prices and availability.
  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    dfApi<BranchOverride[]>('get', `/branches/${branchId}/products`, tenantId)
      .then((rows) => {
        if (live) setOverrides(rows);
      })
      .catch(showError);
    return () => {
      live = false;
    };
  }, [tenantId, branchId, version, showError]);

  const membership = memberships.find((m) => m.tenant.id === tenantId);
  const decimals = pack?.currencyDecimals ?? 2;
  const money = (minor: number) => `${membership?.tenant.currencyCode ?? ''} ${formatMinor(minor, decimals)}`;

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
                  {m.tenant.name} ({m.role})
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
        {memberships.length === 0 && <p>You are not staff of any restaurant yet.</p>}

        {tenantId && pack && (
          <>
            <CategoryForm onAdd={(name) => run(async () => {
              await dfApi('post', '/menu/categories', tenantId, { name, sortOrder: categories.length });
              await reload();
            })} />
            <ProductForm
              categories={categories}
              pack={pack}
              onAdd={(body) => run(async () => {
                await dfApi('post', '/menu/products', tenantId, body);
                await reload();
              })}
            />
            {categories.map((c) => (
              <section key={c.id} className="card">
                <h3 className="section-title">{c.name}</h3>
                <table className="menu-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Tax</th>
                      <th>Default price</th>
                      <th>This branch</th>
                      <th>Sold here</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {products
                      .filter((p) => p.categoryId === c.id)
                      .map((p) => {
                        const own = overrides.find((o) => o.productId === p.id && o.variantKey === '-');
                        const setBranch = (priceMinor: number | null, available: boolean) =>
                          run(async () => {
                            await dfApi('put', `/branches/${branchId}/products/${p.id}`, tenantId, { priceMinor, available });
                            await reload();
                          });
                        return (
                          <tr key={p.id}>
                            <td>
                              {p.name}
                              {p.variants.length > 0 && <small> ({p.variants.map((v) => v.name).join(', ')})</small>}
                            </td>
                            <td>
                              {p.taxCategory} · {p.priceMode === 'INCLUSIVE' ? 'incl.' : 'excl.'}
                            </td>
                            <td>{money(p.priceMinor)}</td>
                            <td>
                              {own?.priceMinor != null ? money(own.priceMinor) : 'default'}{' '}
                              <button
                                type="button"
                                className="btn btn-outline btn-small"
                                onClick={() => {
                                  const typed = window.prompt('Price for this branch (leave empty for the default)', '');
                                  if (typed === null) return;
                                  void setBranch(typed.trim() === '' ? null : parseToMinor(typed, decimals), own?.available ?? true);
                                }}
                              >
                                Change
                              </button>
                            </td>
                            <td>
                              <input
                                type="checkbox"
                                checked={own?.available ?? true}
                                onChange={(e) => void setBranch(own?.priceMinor ?? null, e.target.checked)}
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-outline btn-small"
                                onClick={() =>
                                  void run(async () => {
                                    await dfApi('delete', `/menu/products/${p.id}`, tenantId);
                                    await reload();
                                  })
                                }
                              >
                                Archive
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </section>
            ))}
          </>
        )}
      </main>
    </div>
  );
};

function CategoryForm({ onAdd }: { onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onAdd(name.trim());
    setName('');
  };
  return (
    <form className="card menu-form" onSubmit={(e) => void submit(e)}>
      <h3 className="section-title">Add a category</h3>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kottu" maxLength={80} />
      <button type="submit" className="btn btn-primary">
        Add category
      </button>
    </form>
  );
}

function ProductForm({
  categories,
  pack,
  onAdd,
}: {
  categories: Category[];
  pack: TaxPack;
  onAdd: (body: object) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [taxCategory, setTaxCategory] = useState(pack.categories[0]?.category ?? '');
  const [priceMode, setPriceMode] = useState<'INCLUSIVE' | 'EXCLUSIVE'>('INCLUSIVE');
  const [unitCode, setUnitCode] = useState(pack.units[0]?.code ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let priceMinor: number;
    try {
      priceMinor = parseToMinor(price, pack.currencyDecimals);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
      return;
    }
    await onAdd({ name, categoryId: categoryId || categories[0]?.id, priceMinor, taxCategory, priceMode, unitCode });
    setName('');
    setPrice('');
  };

  if (categories.length === 0) return null;
  return (
    <form className="card menu-form" onSubmit={(e) => void submit(e)}>
      <h3 className="section-title">Add an item</h3>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" required maxLength={120} />
      <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price, e.g. 1250.00" required inputMode="decimal" />
      <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as 'INCLUSIVE' | 'EXCLUSIVE')}>
        <option value="INCLUSIVE">Price includes VAT</option>
        <option value="EXCLUSIVE">VAT added on top</option>
      </select>
      <select value={taxCategory} onChange={(e) => setTaxCategory(e.target.value)}>
        {pack.categories.map((c) => (
          <option key={c.category} value={c.category}>
            {c.label}
          </option>
        ))}
      </select>
      <select value={unitCode} onChange={(e) => setUnitCode(e.target.value)}>
        {pack.units.map((u) => (
          <option key={u.code} value={u.code}>
            {u.label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-primary">
        Add item
      </button>
      {formError && <p className="menu-error">{formError}</p>}
    </form>
  );
}
