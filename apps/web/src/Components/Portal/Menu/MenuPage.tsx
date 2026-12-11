import { useCallback, useEffect, useState } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import { Archive, BookOpen, FolderPlus, ImageIcon, Images, Layers, ListChecks, Plus, RotateCcw, Search, Tag } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import type { BranchOverride, Category, Product, TaxPack } from './menu.types';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { buildVariants, cellKey, readOptions } from './menu-options';
import { MenuThumb, PhotoPicker, SamplePhotos } from './menu-photo';
import { fillWithSamplePhotos, listSamplePhotos, removePhoto, uploadPhoto, type SamplePhoto } from './menu-photo-api';
import { ChoiceChips, PresetsDrawer } from './menu-presets';
import { addPreset, deletePreset, kindForRow, listPresets, namesOf, updatePreset, type OptionPreset } from './menu-presets-api';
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
  const [drawer, setDrawer] = useState<null | 'item' | 'categories' | 'presets'>(null);
  const [presets, setPresets] = useState<OptionPreset[]>([]);
  const [samples, setSamples] = useState<SamplePhoto[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [priceFor, setPriceFor] = useState<Product | null>(null);
  const [optionsFor, setOptionsFor] = useState<Product | null>(null);
  const [photoFor, setPhotoFor] = useState<Product | null>(null);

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

  // The restaurant's portions & types list, and the sample photos. Neither is needed to show the menu.
  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    listPresets(tenantId)
      .then((rows) => live && setPresets(rows))
      .catch(showError);
    listSamplePhotos(tenantId)
      .then((rows) => live && setSamples(rows))
      .catch(() => live && setSamples([]));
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

  const fillPhotos = () =>
    void run(async () => {
      const { added, names } = await fillWithSamplePhotos(tenantId);
      setNotice(added === 0 ? 'No sample photo fits the items that have no photo. Add one from the item’s menu.' : `Added sample photos to ${names.join(', ')}. Tills show them within a minute.`);
      await reload();
    });

  const movePreset = (p: OptionPreset, other: OptionPreset) =>
    run(async () => {
      const rows = presets.filter((x) => x.kind === p.kind);
      const from = rows.indexOf(p);
      const to = rows.indexOf(other);
      rows.splice(from, 1);
      rows.splice(to, 0, p);
      // Number the list again from 0, and save only the rows whose place changed.
      for (const [i, row] of rows.entries()) if (row.sortOrder !== i) await updatePreset(tenantId, row.id, { sortOrder: i });
      await reload();
    });

  const q = search.trim().toLowerCase();
  const shown = products.filter((p) => (tab === ALL || p.categoryId === tab) && (!q || p.name.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q)));
  const soldOut = products.filter((p) => own(p)?.available === false).length;
  const branchPrices = overrides.filter((o) => o.variantKey === '-' && o.priceMinor != null).length;
  const withoutPhoto = products.filter((p) => !p.imagePath).length;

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
            <button type="button" className="btn btn-outline" onClick={() => setDrawer('presets')}>
              <ListChecks size={18} />
              Portions list
            </button>
            {withoutPhoto > 0 && samples.length > 0 && (
              <button type="button" className="btn btn-outline" onClick={fillPhotos} title="Give items without a photo the sample photo that fits their name">
                <Images size={18} />
                Add sample photos
              </button>
            )}
            <button type="button" className="btn btn-primary" disabled={categories.length === 0} onClick={() => setDrawer('item')}>
              <Plus size={18} />
              Add item
            </button>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <div className="ui-alert" role="status">
          {notice}{' '}
          <button type="button" className="menu-link-btn" onClick={() => setNotice(null)}>
            OK
          </button>
        </div>
      )}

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
                      <MenuThumb name={p.name} imagePath={p.imagePath} onClick={() => setPhotoFor(p)} />
                      <div>
                        <span className="strong">{p.name}</span>
                        <span className="ui-sub">{variantSummary(p)}</span>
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
                        { label: p.imagePath ? 'Change photo' : 'Add photo', icon: ImageIcon, onClick: () => setPhotoFor(p) },
                        { label: 'Types & portions', icon: Layers, onClick: () => setOptionsFor(p) },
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
          portions={namesOf(presets, 'PORTION')}
          samples={samples}
          onClose={() => setDrawer(null)}
          onAdd={(body, photo) =>
            run(async () => {
              const created = await dfApi<Product>('post', '/menu/products', tenantId, body);
              try {
                if (photo) await uploadPhoto(tenantId, created.id, photo);
              } finally {
                await reload();
              }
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
        variantPrices={priceFor ? priceFor.variants.map((v) => ({ variant: v, current: overrides.find((o) => o.productId === priceFor.id && o.variantKey === v.id) ?? null })) : []}
        money={money}
        onSave={(priceMinor) => (priceFor ? setBranch(priceFor, priceMinor, own(priceFor)?.available ?? true) : Promise.resolve(false))}
        onSaveVariant={(variantId, priceMinor, available) =>
          run(async () => {
            if (!priceFor) return;
            await dfApi('put', `/branches/${branchId}/products/${priceFor.id}`, tenantId, { variantId, priceMinor, available });
            await reload();
          })
        }
      />
      <PresetsDrawer
        open={drawer === 'presets'}
        presets={presets}
        onClose={() => setDrawer(null)}
        onAdd={(kind, name) =>
          run(async () => {
            await addPreset(tenantId, kind, name);
            await reload();
          })
        }
        onRename={(p, name) =>
          run(async () => {
            await updatePreset(tenantId, p.id, { name });
            await reload();
          })
        }
        onMove={movePreset}
        onDelete={(p) =>
          run(async () => {
            await deletePreset(tenantId, p.id);
            await reload();
          })
        }
      />
      <PhotoDrawer
        key={photoFor ? `photo-${photoFor.id}` : 'photo-none'}
        product={photoFor}
        samples={samples}
        onClose={() => setPhotoFor(null)}
        onSave={(photo) =>
          run(async () => {
            if (!photoFor) return;
            if (photo) await uploadPhoto(tenantId, photoFor.id, photo);
            else await removePhoto(tenantId, photoFor.id);
            await reload();
          })
        }
      />
      <OptionsDrawer
        key={optionsFor ? `options-${optionsFor.id}` : 'options-none'}
        product={optionsFor}
        decimals={decimals}
        presets={presets}
        onEditList={() => {
          setOptionsFor(null);
          setDrawer('presets');
        }}
        onClose={() => setOptionsFor(null)}
        onSave={(body) =>
          run(async () => {
            if (!optionsFor) return;
            await dfApi('patch', `/menu/products/${optionsFor.id}`, tenantId, body);
            await reload();
          })
        }
      />
    </div>
  );
};

/** Add, replace or remove one item's photo. Tills pick up the change with the menu, within a minute. */
function PhotoDrawer({
  product,
  samples,
  onClose,
  onSave,
}: {
  product: Product | null;
  samples: SamplePhoto[];
  onClose: () => void;
  onSave: (photo: Blob | null) => Promise<boolean>;
}) {
  const [picked, setPicked] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const save = async (photo: Blob | null) => {
    setBusy(true);
    const ok = await onSave(photo);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Drawer
      open={product !== null}
      title={product ? `Photo: ${product.name}` : 'Photo'}
      description="Shown on the till's menu tiles. Tills keep a copy, so it shows offline too."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!picked || busy} onClick={() => void save(picked)}>
            {busy ? 'Saving…' : 'Save photo'}
          </button>
        </>
      }
    >
      {formError && <div className="ui-alert ui-alert-error">{formError}</div>}
      {product && (
        <PhotoPicker
          current={product.imagePath}
          picked={picked}
          busy={busy}
          onPick={(photo, error) => {
            setFormError(error ?? null);
            setPicked(photo);
          }}
          onRemove={() => {
            if (window.confirm(`Remove the photo of ${product.name}? The till shows a coloured tile instead.`)) void save(null);
          }}
        />
      )}
      {product && (
        <SamplePhotos
          samples={samples}
          onPick={(photo, error) => {
            setFormError(error ?? null);
            if (photo) setPicked(photo);
          }}
        />
      )}
    </Drawer>
  );
}

/** "Type · Portion: 9 choices", "3 sizes: Small, Medium, Large", or the SKU. */
function variantSummary(p: Product) {
  if (p.variants.length === 0) return p.sku ?? '';
  if (p.option1Name) return `${[p.option1Name, p.option2Name].filter(Boolean).join(' · ')}: ${p.variants.length} choices`;
  return `${p.variants.length} sizes: ${p.variants.map((v) => v.name).join(', ')}`;
}

/**
 * Types and portions for one item, as a price grid: rows are the first option's
 * values (Chicken, Egg, Mix), columns the second's (Normal, Full, 4 portions).
 * Each cell is that combination's full price; an empty cell is not sold.
 * Each branch can still set its own price per combination (Price at branch).
 */
function OptionsDrawer({
  product,
  decimals,
  presets,
  onEditList,
  onClose,
  onSave,
}: {
  product: Product | null;
  decimals: number;
  presets: OptionPreset[];
  onEditList: () => void;
  onClose: () => void;
  onSave: (body: object) => Promise<boolean>;
}) {
  const start = product ? readOptions(product) : null;
  const [name1, setName1] = useState(start?.name1 ?? 'Type');
  const [name2, setName2] = useState(start?.name2 ?? '');
  const [picked1, setPicked1] = useState<string[]>(start?.values1 ?? []);
  const [picked2, setPicked2] = useState<string[]>(start?.values2 ?? []);
  const [cells, setCells] = useState<Map<string, string>>(
    () => new Map([...(start?.prices ?? new Map<string, number>())].map(([k, v]) => [k, formatMinor(v, decimals).replace(/,/g, '')])),
  );
  const [formError, setFormError] = useState<string | null>(null);
  if (!product) return <Drawer open={false} title="Types & portions" onClose={onClose}>{null}</Drawer>;

  const values1 = picked1;
  const values2 = name2.trim() ? picked2 : [];
  const list1 = namesOf(presets, kindForRow(name1));
  const list2 = namesOf(presets, kindForRow(name2));
  const cols = values2.length > 0 ? values2 : [''];

  const save = async () => {
    setFormError(null);
    if (values1.length > 0 && !name1.trim()) return setFormError('Give the first row a name, e.g. Type.');
    const prices = new Map<string, number>();
    for (const a of values1) {
      for (const b of cols) {
        const raw = cells.get(cellKey(a, b))?.trim();
        if (!raw) continue;
        try {
          prices.set(cellKey(a, b), parseToMinor(raw, decimals));
        } catch (err) {
          return setFormError(`${b ? `${a} · ${b}` : a}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    const variants = buildVariants(product, values1, values2, prices);
    if (values1.length > 0 && variants.length === 0) return setFormError('Enter a price for at least one combination.');
    const body =
      values1.length === 0
        ? { option1Name: null, option2Name: null, variants: [] }
        : { option1Name: name1.trim(), option2Name: values2.length > 0 ? name2.trim() : null, variants };
    if (await onSave(body)) onClose();
  };

  return (
    <Drawer
      open
      wide
      title={`Types & portions: ${product.name}`}
      description="Each cell is the full price of that combination. Leave a cell empty if you do not sell it. The till shows each row as big buttons."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void save()}>
            Save prices
          </button>
        </>
      }
    >
      {formError && <div className="ui-alert ui-alert-error">{formError}</div>}
      <FieldRow>
        <Field label="First row name" hint="e.g. Type, or Portion if the item has only portions">
          <input value={name1} onChange={(e) => setName1(e.target.value)} maxLength={30} />
        </Field>
        <Field label="Second row name (optional)" hint="e.g. Portion. Leave empty for one row.">
          <input value={name2} onChange={(e) => setName2(e.target.value)} maxLength={30} placeholder="Portion" />
        </Field>
      </FieldRow>
      <div className="menu-row-head">
        <h3>{name1.trim() || 'First row'}: tap to pick</h3>
        <button type="button" className="menu-link-btn" onClick={onEditList}>
          Edit the list
        </button>
      </div>
      <ChoiceChips label={name1.trim() || 'First row'} listNames={list1} picked={picked1} onChange={setPicked1} />
      {name2.trim() && (
        <>
          <div className="menu-row-head">
            <h3>{name2.trim()}: tap to pick</h3>
          </div>
          <ChoiceChips label={name2.trim()} listNames={list2} picked={picked2} onChange={setPicked2} />
        </>
      )}
      {values1.length > 0 && (
        <table className="ui-table menu-option-grid" aria-label="Prices">
          <thead>
            <tr>
              <th>{name1}</th>
              {cols.map((b) => (
                <th key={b} className="num">
                  {b || 'Price'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {values1.map((a) => (
              <tr key={a}>
                <td className="strong">{a}</td>
                {cols.map((b) => (
                  <td key={b}>
                    <input
                      aria-label={`Price ${b ? `${a} ${b}` : a}`}
                      inputMode="decimal"
                      placeholder="Not sold"
                      value={cells.get(cellKey(a, b)) ?? ''}
                      onChange={(e) => setCells(new Map(cells).set(cellKey(a, b), e.target.value))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {values1.length === 0 && product.variants.length > 0 && <div className="ui-alert">Saving with no choices removes them: the item sells at its one price.</div>}
    </Drawer>
  );
}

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
  portions,
  samples,
  onClose,
  onAdd,
}: {
  open: boolean;
  categories: Category[];
  defaultCategory: string;
  pack: TaxPack;
  /** The restaurant's portion list, to pick from. */
  portions: string[];
  samples: SamplePhoto[];
  onClose: () => void;
  onAdd: (body: object, photo: Blob | null) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [portionPrices, setPortionPrices] = useState<Map<string, string>>(new Map());
  const [photo, setPhoto] = useState<Blob | null>(null);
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
    const variants: { name: string; priceMinor: number; option1: string; option2: null; sortOrder: number }[] = [];
    try {
      // With portions, each portion has its own full price; the item's own price is the lowest one.
      for (const [i, portion] of picked.entries()) {
        const raw = portionPrices.get(portion)?.trim();
        if (!raw) throw new Error(`Enter a price for ${portion}.`);
        variants.push({ name: portion, priceMinor: parseToMinor(raw, pack.currencyDecimals), option1: portion, option2: null, sortOrder: i });
      }
      priceMinor = variants.length > 0 ? Math.min(...variants.map((v) => v.priceMinor)) : parseToMinor(price, pack.currencyDecimals);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
      return;
    }
    const body: Record<string, unknown> = { name, categoryId: categoryId || categories[0]?.id, priceMinor, taxCategory, priceMode, unitCode };
    if (variants.length > 0) Object.assign(body, { option1Name: 'Portion', option2Name: null, variants });
    if (sku.trim()) body.sku = sku.trim();
    if (await onAdd(body, photo)) {
      setName('');
      setPrice('');
      setSku('');
      setPhoto(null);
      setPicked([]);
      setPortionPrices(new Map());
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
          <button type="button" className="btn btn-primary" disabled={!name.trim() || (picked.length === 0 && !price.trim())} onClick={() => void submit()}>
            Save item
          </button>
        </>
      }
    >
      {formError && <div className="ui-alert ui-alert-error">{formError}</div>}
      <PhotoPicker
        current={null}
        picked={photo}
        onPick={(p, error) => {
          setFormError(error ?? null);
          setPhoto(p);
        }}
      />
      <SamplePhotos
        samples={samples}
        onPick={(p, error) => {
          setFormError(error ?? null);
          if (p) setPhoto(p);
        }}
      />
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
      <div className="menu-row-head">
        <h3>Portions (optional)</h3>
      </div>
      <ChoiceChips label="Portions" listNames={portions} picked={picked} onChange={setPicked} />
      {picked.length > 0 && (
        <div className="menu-portion-prices">
          {picked.map((portion) => (
            <Field key={portion} label={`${portion} price`}>
              <input
                value={portionPrices.get(portion) ?? ''}
                onChange={(e) => setPortionPrices(new Map(portionPrices).set(portion, e.target.value))}
                placeholder="e.g. 1250.00"
                inputMode="decimal"
              />
            </Field>
          ))}
        </div>
      )}
      <FieldRow>
        {picked.length === 0 && (
          <Field label="Price">
            <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 1250.00" inputMode="decimal" />
          </Field>
        )}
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
  variantPrices,
  money,
  onClose,
  onSave,
  onSaveVariant,
}: {
  product: Product | null;
  branchName: string;
  current: number | null;
  defaultText: string;
  decimals: number;
  /** For an item with types, portions or sizes: each one's branch setting, if any. */
  variantPrices: { variant: Product['variants'][number]; current: BranchOverride | null }[];
  money: (minor: number) => string;
  onClose: () => void;
  onSave: (priceMinor: number | null) => Promise<boolean>;
  onSaveVariant: (variantId: string, priceMinor: number | null, available: boolean) => Promise<boolean>;
}) {
  const text = (minor: number | null | undefined) => (minor == null ? '' : formatMinor(minor, decimals).replace(/,/g, ''));
  const [price, setPrice] = useState(text(current));
  const [variantText, setVariantText] = useState(() => new Map(variantPrices.map(({ variant, current: c }) => [variant.id, text(c?.priceMinor)])));
  const [formError, setFormError] = useState<string | null>(null);

  const parse = (raw: string): number | null => (raw.trim() === '' ? null : parseToMinor(raw, decimals));
  const save = async () => {
    setFormError(null);
    try {
      if (variantPrices.length === 0) {
        if (await onSave(parse(price))) onClose();
        return;
      }
      // Only send the combinations whose price changed.
      for (const { variant, current: c } of variantPrices) {
        const minor = parse(variantText.get(variant.id) ?? '');
        if (minor === (c?.priceMinor ?? null)) continue;
        if (!(await onSaveVariant(variant.id, minor, c?.available ?? true))) return;
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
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
      {variantPrices.length === 0 ? (
        <Field label="Price at this branch" hint="Leave empty to use the default price.">
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Default" inputMode="decimal" autoFocus />
        </Field>
      ) : (
        <>
          <p className="muted">Leave a price empty to use the default.</p>
          {variantPrices.map(({ variant }) => (
            <Field key={variant.id} label={variant.name} hint={`Default ${money(variant.priceMinor)}`}>
              <input
                value={variantText.get(variant.id) ?? ''}
                onChange={(e) => setVariantText(new Map(variantText).set(variant.id, e.target.value))}
                placeholder="Default"
                inputMode="decimal"
              />
            </Field>
          ))}
        </>
      )}
    </Drawer>
  );
}
