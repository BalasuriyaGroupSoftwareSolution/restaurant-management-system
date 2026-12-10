import { useCallback, useEffect, useState } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import { Archive, BookOpen, FolderPlus, Plus, RotateCcw, Search, Tag } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import type { BranchOverride, Category, Product, TaxPack } from './menu.types';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import './Menu.scss';

const ALL = 'all';

/**
 * Stage 3 dashboard screen: the shared menu (categories and products) and one
 * branch's own prices and availability. The POS gets the same menu in Stage 5.
 * The restaurant and branch come from the top bar.
 */
export const MenuPage = () => {
  const { tenantId, branchId, branches, currency, memberships } = useWorkspace();
  const [pack, setPack] = useState<TaxPack | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [overrides, setOverrides] = useState<BranchOverride[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<string>(ALL);
  const [search, setSearch] = useState('');
  const [drawer, setDrawer] = useState<null | 'item' | 'categories'>(null);
  const [priceFor, setPriceFor] = useState<Product | null>(null);

  const showError = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);

  /** Runs a change the user asked for, then shows its error or clears the last one. Says whether it worked. */
  const run = useCallback(
    async (work: () => Promise<void>) => {
      try {
        await work();
        setError(null);
        return true;
      } catch (e) {
        showError(e);
        return false;
      }
    },
    [showError],
  );

  const [version, setVersion] = useState(0);
  const reload = useCallback(async () => setVersion((v) => v + 1), []);

  // The chosen restaurant's tax pack and menu.
  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    Promise.all([
      dfApi<TaxPack>('get', '/tax/pack', tenantId),
      dfApi<Category[]>('get', '/menu/categories', tenantId),
      dfApi<Product[]>('get', '/menu/products', tenantId),
    ])
      .then(([p, c, prods]) => {
        if (!live) return;
        setPack(p);
        setCategories(c);
        setProducts(prods);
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

  const decimals = pack?.currencyDecimals ?? 2;
  const money = (minor: number) => `${currency} ${formatMinor(minor, decimals)}`;
  const branchName = branches.find((b) => b.id === branchId)?.name ?? 'this branch';
  const own = (p: Product) => overrides.find((o) => o.productId === p.id && o.variantKey === '-');
  const taxLabel = (c: string) => pack?.categories.find((x) => x.category === c)?.label ?? c;
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '';

  const setBranch = (p: Product, priceMinor: number | null, available: boolean) =>
    run(async () => {
      await dfApi('put', `/branches/${branchId}/products/${p.id}`, tenantId, { priceMinor, available });
      await reload();
    });

  const archive = (p: Product) => {
    if (!window.confirm(`Archive ${p.name}? It disappears from every till.`)) return;
    void run(async () => {
      await dfApi('delete', `/menu/products/${p.id}`, tenantId);
      await reload();
    });
  };

  const q = search.trim().toLowerCase();
  const shown = products.filter((p) => (tab === ALL || p.categoryId === tab) && (!q || p.name.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q)));
  const soldOut = products.filter((p) => own(p)?.available === false).length;
  const branchPrices = overrides.filter((o) => o.variantKey === '-' && o.priceMinor != null).length;

  const priceText = (p: Product) => {
    if (p.variants.length === 0) return money(p.priceMinor);
    const prices = p.variants.map((v) => v.priceMinor);
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    return lo === hi ? money(lo) : `${money(lo)} – ${formatMinor(hi, decimals)}`;
  };

  if (memberships.length === 0) {
    return (
      <div className="ui-page">
        <PageHeader title="Menu" />
        <Panel>
          <EmptyState icon={BookOpen} title="You are not staff of any restaurant yet" text="Create a restaurant on Restaurant setup first." />
        </Panel>
      </div>
    );
  }

  return (
    <div className="ui-page">
      <PageHeader
        title="Menu"
        description="Items and prices the tills sell. Changes reach the tills within a minute."
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDrawer('categories')}>
              <FolderPlus size={18} />
              Categories
            </button>
            <button type="button" className="btn btn-primary" disabled={categories.length === 0} onClick={() => setDrawer('item')}>
              <Plus size={18} />
              Add item
            </button>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />

      <StatGrid>
        <StatCard label="Items on the menu" value={products.length} icon={BookOpen} />
        <StatCard label="Categories" value={categories.length} icon={Tag} tone="info" />
        <StatCard label={`Sold out at ${branchName}`} value={soldOut} tone={soldOut ? 'warning' : 'neutral'} />
        <StatCard label="Branch price changes" value={branchPrices} tone="neutral" />
      </StatGrid>

      <Panel flush>
        <Toolbar>
          <Tabs
            items={[
              { id: ALL, label: 'All', count: products.length },
              ...categories.map((c) => ({ id: c.id, label: c.name, count: products.filter((p) => p.categoryId === c.id).length })),
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="ui-toolbar-right ui-search">
            <Search size={16} />
            <input aria-label="Search items" placeholder="Search items or SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Toolbar>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Category</th>
              <th>Tax</th>
              <th className="num">Price</th>
              <th>At {branchName}</th>
              <th>Selling here</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const o = own(p);
              const available = o?.available ?? true;
              return (
                <tr key={p.id}>
                  <td>
                    <div className="menu-item">
                      <span className="menu-thumb">{p.name.slice(0, 1).toUpperCase()}</span>
                      <div>
                        <span className="strong">{p.name}</span>
                        <span className="ui-sub">{p.variants.length > 0 ? `${p.variants.length} sizes: ${p.variants.map((v) => v.name).join(', ')}` : (p.sku ?? '')}</span>
                      </div>
                    </div>
                  </td>
                  <td>{catName(p.categoryId)}</td>
                  <td>
                    <Badge>
                      {taxLabel(p.taxCategory)} · {p.priceMode === 'INCLUSIVE' ? 'incl.' : 'excl.'}
                    </Badge>
                  </td>
                  <td className="num strong">{priceText(p)}</td>
                  <td>{o?.priceMinor != null ? <Badge tone="gold">{money(o.priceMinor)} here</Badge> : <span className="muted">Same as default</span>}</td>
                  <td>
                    <input
                      type="checkbox"
                      className="ui-switch"
                      aria-label={`Sell ${p.name} at ${branchName}`}
                      checked={available}
                      onChange={(e) => void setBranch(p, o?.priceMinor ?? null, e.target.checked)}
                    />{' '}
                    {!available && <Badge>Sold out</Badge>}
                  </td>
                  <td className="actions">
                    <RowMenu
                      label={`Actions for ${p.name}`}
                      items={[
                        { label: `Price at ${branchName}`, icon: Tag, onClick: () => setPriceFor(p) },
                        { label: 'Use the default price', icon: RotateCcw, onClick: () => void setBranch(p, null, available), hidden: o?.priceMinor == null },
                        { label: 'Archive item', icon: Archive, danger: true, onClick: () => archive(p) },
                      ]}
                    />
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="ui-table-empty">
                  {categories.length === 0 ? (
                    <EmptyState
                      icon={BookOpen}
                      title="Start your menu"
                      text="Add categories first (for example Rice & Curry, Kottu, Drinks), then the items."
                      action={
                        <button type="button" className="btn btn-primary" onClick={() => setDrawer('categories')}>
                          Add categories
                        </button>
                      }
                    />
                  ) : (
                    <EmptyState icon={BookOpen} title={products.length === 0 ? 'No items yet' : 'No items match'} text={products.length === 0 ? 'Click Add item to add the first one.' : 'Try another category or search.'} />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      {pack && (
        <ItemDrawer
          key={drawer === 'item' ? `open-${tab}` : 'closed'}
          open={drawer === 'item'}
          categories={categories}
          defaultCategory={tab === ALL ? '' : tab}
          pack={pack}
          onClose={() => setDrawer(null)}
          onAdd={(body) =>
            run(async () => {
              await dfApi('post', '/menu/products', tenantId, body);
              await reload();
            })
          }
        />
      )}
      <CategoriesDrawer
        open={drawer === 'categories'}
        categories={categories}
        counts={(id) => products.filter((p) => p.categoryId === id).length}
        onClose={() => setDrawer(null)}
        onAdd={(name) =>
          run(async () => {
            await dfApi('post', '/menu/categories', tenantId, { name, sortOrder: categories.length });
            await reload();
          })
        }
      />
      <BranchPriceDrawer
        key={priceFor?.id ?? 'none'}
        product={priceFor}
        branchName={branchName}
        current={priceFor ? (own(priceFor)?.priceMinor ?? null) : null}
        defaultText={priceFor ? priceText(priceFor) : ''}
        decimals={decimals}
        onClose={() => setPriceFor(null)}
        onSave={(priceMinor) => (priceFor ? setBranch(priceFor, priceMinor, own(priceFor)?.available ?? true) : Promise.resolve(false))}
      />
    </div>
  );
};

function CategoriesDrawer({
  open,
  categories,
  counts,
  onClose,
  onAdd,
}: {
  open: boolean;
  categories: Category[];
  counts: (id: string) => number;
  onClose: () => void;
  onAdd: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const add = async () => {
    if (!name.trim()) return;
    if (await onAdd(name.trim())) setName('');
  };
  return (
    <Drawer open={open} title="Categories" description="Groups on the till screen, in this order." onClose={onClose}>
      <form
        className="menu-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field label="New category">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kottu" maxLength={80} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          Add
        </button>
      </form>
      <ul className="menu-category-list">
        {categories.map((c) => (
          <li key={c.id}>
            <span className="strong">{c.name}</span>
            <span className="ui-sub">{counts(c.id)} items</span>
          </li>
        ))}
        {categories.length === 0 && <li className="muted">No categories yet.</li>}
      </ul>
    </Drawer>
  );
}

function ItemDrawer({
  open,
  categories,
  defaultCategory,
  pack,
  onClose,
  onAdd,
}: {
  open: boolean;
  categories: Category[];
  defaultCategory: string;
  pack: TaxPack;
  onClose: () => void;
  onAdd: (body: object) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(defaultCategory || categories[0]?.id || '');
  const [price, setPrice] = useState('');
  const [sku, setSku] = useState('');
  const [taxCategory, setTaxCategory] = useState(pack.categories[0]?.category ?? '');
  const [priceMode, setPriceMode] = useState<'INCLUSIVE' | 'EXCLUSIVE'>('INCLUSIVE');
  const [unitCode, setUnitCode] = useState(pack.units[0]?.code ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async () => {
    setFormError(null);
    let priceMinor: number;
    try {
      priceMinor = parseToMinor(price, pack.currencyDecimals);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
      return;
    }
    const body: Record<string, unknown> = { name, categoryId: categoryId || categories[0]?.id, priceMinor, taxCategory, priceMode, unitCode };
    if (sku.trim()) body.sku = sku.trim();
    if (await onAdd(body)) {
      setName('');
      setPrice('');
      setSku('');
      onClose();
    }
  };

  return (
    <Drawer
      open={open}
      title="Add item"
      description="It shows on every till at every branch."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!name.trim() || !price.trim()} onClick={() => void submit()}>
            Save item
          </button>
        </>
      }
    >
      {formError && <div className="ui-alert ui-alert-error">{formError}</div>}
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Seafood Kottu" maxLength={120} />
      </Field>
      <FieldRow>
        <Field label="Category">
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Unit">
          <select value={unitCode} onChange={(e) => setUnitCode(e.target.value)}>
            {pack.units.map((u) => (
              <option key={u.code} value={u.code}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Price">
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 1250.00" inputMode="decimal" />
        </Field>
        <Field label="VAT">
          <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as 'INCLUSIVE' | 'EXCLUSIVE')}>
            <option value="INCLUSIVE">Price includes VAT</option>
            <option value="EXCLUSIVE">VAT added on top</option>
          </select>
        </Field>
      </FieldRow>
      <Field label="Tax category" hint="From the country tax pack. The tax engine works out the tax.">
        <select value={taxCategory} onChange={(e) => setTaxCategory(e.target.value)}>
          {pack.categories.map((c) => (
            <option key={c.category} value={c.category}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="SKU (optional)">
        <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. SKU-120" maxLength={40} />
      </Field>
    </Drawer>
  );
}

function BranchPriceDrawer({
  product,
  branchName,
  current,
  defaultText,
  decimals,
  onClose,
  onSave,
}: {
  product: Product | null;
  branchName: string;
  current: number | null;
  defaultText: string;
  decimals: number;
  onClose: () => void;
  onSave: (priceMinor: number | null) => Promise<boolean>;
}) {
  const [price, setPrice] = useState(current == null ? '' : formatMinor(current, decimals).replace(/,/g, ''));
  const [formError, setFormError] = useState<string | null>(null);

  const save = async () => {
    let minor: number | null = null;
    if (price.trim() !== '') {
      try {
        minor = parseToMinor(price, decimals);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    if (await onSave(minor)) onClose();
  };

  return (
    <Drawer
      open={product !== null}
      title={`Price at ${branchName}`}
      description={product ? `${product.name} · default ${defaultText}` : undefined}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void save()}>
            Save price
          </button>
        </>
      }
    >
      {formError && <div className="ui-alert ui-alert-error">{formError}</div>}
      <Field label="Price at this branch" hint="Leave empty to use the default price.">
        <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Default" inputMode="decimal" autoFocus />
      </Field>
    </Drawer>
  );
}
