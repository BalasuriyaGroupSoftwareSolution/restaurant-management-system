import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, StatCard, StatGrid } from '../UI/ui';

interface Competitor {
  id: string;
  name: string;
  area: string | null;
  cuisine: string | null;
  notes: string | null;
  active: boolean;
  prices: number;
  lastSeen: string | null;
}
interface Price {
  id: string;
  competitor: string | null;
  itemName: string;
  productName: string | null;
  priceMinor: number;
  observedOn: string;
  source: string;
  sourceNote: string | null;
}
interface Comparison {
  note: string;
  staleAfterDays: number;
  competitors: number;
  unlinkedPrices: number;
  summary: { compared: number; above: number; inLine: number; below: number };
  items: {
    productId: string;
    name: string;
    ourPriceMinor: number;
    fromSizes: boolean;
    lowMinor: number;
    medianMinor: number;
    highMinor: number;
    diffBp: number;
    position: 'ABOVE' | 'IN_LINE' | 'BELOW';
    allStale: boolean;
    competitors: { competitor: string; itemName: string; priceMinor: number; observedOn: string; source: string; stale: boolean }[];
  }[];
}
const SOURCES: Record<string, string> = { MENU: 'Printed menu', WEBSITE: 'Their website', DELIVERY_APP: 'Delivery app', VISIT: 'Visit', ADVERT: 'Advert', OTHER: 'Other' };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const today = () => new Date().toISOString().slice(0, 10);
const pct = (bp: number) => `${bp > 0 ? '+' : ''}${(bp / 100).toFixed(1)}%`;

/** E8: how the menu's prices sit against other restaurants' public prices, as the owner records them. */
export const MarketPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const money = (m: number) => `${currency} ${formatMinor(m, 2)}`;
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [comp, setComp] = useState<{ id?: string; name: string; area: string; cuisine: string; notes: string; active: boolean } | null>(null);
  const [price, setPrice] = useState<{ competitorId: string; itemName: string; productId: string; amount: string; observedOn: string; source: string; sourceNote: string } | null>(null);

  const load = useCallback(() => {
    if (!tenantId) return;
    const fail = (e: unknown) => setError(errText(e));
    dfApi<Comparison>('get', '/market/comparison', tenantId).then(setCmp).catch(fail);
    dfApi<Competitor[]>('get', '/market/competitors', tenantId).then(setCompetitors).catch(fail);
    dfApi<Price[]>('get', '/market/prices', tenantId).then(setPrices).catch(fail);
  }, [tenantId]);
  useEffect(() => {
    if (!tenantId) return;
    const first = setTimeout(load, 0);
    dfApi<{ id: string; name: string }[]>('get', '/menu/products', tenantId)
      .then((p) => setProducts(p.map(({ id, name }) => ({ id, name }))))
      .catch(() => undefined);
    return () => clearTimeout(first);
  }, [tenantId, load]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      setNotice(done);
      load();
      return true;
    } catch (e) {
      setError(errText(e));
      return false;
    }
  };
  const saveComp = async () => {
    if (!comp || !tenantId) return;
    const body = { name: comp.name, area: comp.area || null, cuisine: comp.cuisine || null, notes: comp.notes || null, active: comp.active };
    if (await act(() => (comp.id ? dfApi('put', `/market/competitors/${comp.id}`, tenantId, body) : dfApi('post', '/market/competitors', tenantId, body)), 'Saved.')) setComp(null);
  };
  const amount = price ? Math.round(Number(price.amount) * 100) : 0;
  const savePrice = async () => {
    if (!price || !tenantId) return;
    const body = { competitorId: price.competitorId, itemName: price.itemName, productId: price.productId || null, priceMinor: amount, observedOn: price.observedOn, source: price.source, sourceNote: price.sourceNote || null };
    if (await act(() => dfApi('post', '/market/prices', tenantId, body), 'Price recorded.')) setPrice({ ...price, itemName: '', productId: '', amount: '' });
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Market insights"
        description="See how your prices sit against other restaurants. You record their public prices (menus, websites, delivery apps, visits); DineFlow compares them with your menu."
        actions={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setComp({ name: '', area: '', cuisine: '', notes: '', active: true })}>
              <Plus size={14} /> Restaurant
            </button>{' '}
            <button type="button" className="btn btn-primary btn-sm" disabled={!competitors.some((c) => c.active)} onClick={() => setPrice({ competitorId: competitors.find((c) => c.active)?.id ?? '', itemName: '', productId: '', amount: '', observedOn: today(), source: 'MENU', sourceNote: '' })}>
              <Plus size={14} /> Record a price
            </button>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      <FeatureGate feature="market_insights.basic" name="Market insights">
        {cmp && <Notice tone="info">{cmp.note}</Notice>}
        <StatGrid>
          <StatCard label="Dishes compared" value={String(cmp?.summary.compared ?? 0)} hint={`${cmp?.competitors ?? 0} restaurants`} />
          <StatCard label="Priced above others" value={String(cmp?.summary.above ?? 0)} hint="More than 5% over the middle price" />
          <StatCard label="In line" value={String(cmp?.summary.inLine ?? 0)} hint="Within 5%" />
          <StatCard label="Priced below others" value={String(cmp?.summary.below ?? 0)} hint="More than 5% under" />
        </StatGrid>

        <Panel title="Your prices against theirs" description={`Each dish uses the latest price you recorded from each restaurant. Prices older than ${cmp?.staleAfterDays ?? 90} days are marked; record them again to keep this useful.`} flush>
          {!cmp || cmp.items.length === 0 ? (
            <EmptyState title="Nothing to compare yet" text="Record a restaurant's price and link it to the matching dish on your menu." />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Dish</th>
                  <th className="num">Yours</th>
                  <th className="num">Lowest</th>
                  <th className="num">Middle</th>
                  <th className="num">Highest</th>
                  <th className="num">You vs middle</th>
                  <th>Seen at</th>
                </tr>
              </thead>
              <tbody>
                {cmp.items.map((i) => (
                  <tr key={i.productId}>
                    <td>
                      {i.name}
                      {i.allStale && (
                        <>
                          {' '}
                          <Badge tone="warning">Old prices</Badge>
                        </>
                      )}
                    </td>
                    <td className="num">
                      {i.fromSizes ? 'from ' : ''}
                      {money(i.ourPriceMinor)}
                    </td>
                    <td className="num">{money(i.lowMinor)}</td>
                    <td className="num">{money(i.medianMinor)}</td>
                    <td className="num">{money(i.highMinor)}</td>
                    <td className="num">
                      <Badge tone={i.position === 'IN_LINE' ? 'success' : i.position === 'ABOVE' ? 'warning' : 'info'}>{pct(i.diffBp)}</Badge>
                    </td>
                    <td className="muted">{i.competitors.map((c) => `${c.competitor} ${money(c.priceMinor)} (${SOURCES[c.source] ?? c.source}, ${c.observedOn}${c.stale ? ', old' : ''})`).join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {cmp && cmp.unlinkedPrices > 0 && <p className="ui-muted" style={{ padding: '0.75rem 1rem' }}>{cmp.unlinkedPrices} recorded prices are not linked to a dish of yours, so they are not compared.</p>}
        </Panel>

        <Panel title="Restaurants you follow" flush>
          {competitors.length === 0 ? (
            <EmptyState title="No restaurants yet" text="Add the places your guests compare you with." />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th>Area</th>
                  <th>Cuisine</th>
                  <th className="num">Prices</th>
                  <th>Last seen</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {competitors.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name} {!c.active && <Badge>Not followed</Badge>}
                    </td>
                    <td>{c.area}</td>
                    <td>{c.cuisine}</td>
                    <td className="num">{c.prices}</td>
                    <td>{c.lastSeen}</td>
                    <td className="num">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setComp({ id: c.id, name: c.name, area: c.area ?? '', cuisine: c.cuisine ?? '', notes: c.notes ?? '', active: c.active })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Recorded prices" description="Remove one you typed in wrongly." flush>
          {prices.length === 0 ? (
            <EmptyState title="No prices recorded yet" />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Seen on</th>
                  <th>Restaurant</th>
                  <th>Their dish</th>
                  <th>Your dish</th>
                  <th className="num">Price</th>
                  <th>Where</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {prices.map((p) => (
                  <tr key={p.id}>
                    <td>{p.observedOn}</td>
                    <td>{p.competitor}</td>
                    <td>{p.itemName}</td>
                    <td>{p.productName ?? <span className="muted">Not linked</span>}</td>
                    <td className="num">{money(p.priceMinor)}</td>
                    <td>
                      {SOURCES[p.source] ?? p.source}
                      {p.sourceNote ? `: ${p.sourceNote}` : ''}
                    </td>
                    <td className="num">
                      <button type="button" className="btn btn-outline btn-sm" aria-label="Remove" onClick={() => window.confirm(`Remove ${p.itemName} at ${p.competitor}?`) && void act(() => dfApi('delete', `/market/prices/${p.id}`, tenantId!), 'Removed.')}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </FeatureGate>

      <Drawer
        open={!!comp}
        title={comp?.id ? 'Edit restaurant' : 'Add a restaurant'}
        description="Only public information: name, area, what they serve."
        onClose={() => setComp(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!comp?.name.trim()} onClick={() => void saveComp()}>
            Save
          </button>
        }
      >
        {comp && (
          <>
            <Field label="Name">
              <input maxLength={120} value={comp.name} onChange={(e) => setComp({ ...comp, name: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Area">
                <input maxLength={120} value={comp.area} onChange={(e) => setComp({ ...comp, area: e.target.value })} />
              </Field>
              <Field label="Cuisine">
                <input maxLength={80} value={comp.cuisine} onChange={(e) => setComp({ ...comp, cuisine: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Notes">
              <input maxLength={300} value={comp.notes} onChange={(e) => setComp({ ...comp, notes: e.target.value })} />
            </Field>
            {comp.id && (
              <Field label="Following">
                <select value={comp.active ? 'yes' : 'no'} onChange={(e) => setComp({ ...comp, active: e.target.value === 'yes' })}>
                  <option value="yes">Yes, include in comparisons</option>
                  <option value="no">No, leave out</option>
                </select>
              </Field>
            )}
          </>
        )}
      </Drawer>

      <Drawer
        open={!!price}
        title="Record a price"
        description="A price you saw publicly. Say where, so the comparison can show it."
        onClose={() => setPrice(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!price?.competitorId || !price.itemName.trim() || !(amount > 0) || !price.observedOn} onClick={() => void savePrice()}>
            Save
          </button>
        }
      >
        {price && (
          <>
            <Field label="Restaurant">
              <select value={price.competitorId} onChange={(e) => setPrice({ ...price, competitorId: e.target.value })}>
                {competitors
                  .filter((c) => c.active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </Field>
            <FieldRow>
              <Field label="Their dish">
                <input maxLength={120} value={price.itemName} onChange={(e) => setPrice({ ...price, itemName: e.target.value })} />
              </Field>
              <Field label="Compare with your dish">
                <select value={price.productId} onChange={(e) => setPrice({ ...price, productId: e.target.value })}>
                  <option value="">Not on my menu</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={`Price (${currency})`}>
                <input inputMode="decimal" value={price.amount} onChange={(e) => setPrice({ ...price, amount: e.target.value })} />
              </Field>
              <Field label="Seen on">
                <input type="date" max={today()} value={price.observedOn} onChange={(e) => setPrice({ ...price, observedOn: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Where">
                <select value={price.source} onChange={(e) => setPrice({ ...price, source: e.target.value })}>
                  {Object.entries(SOURCES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Details (optional)" hint="A web address or the app's name.">
                <input maxLength={300} value={price.sourceNote} onChange={(e) => setPrice({ ...price, sourceNote: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </div>
  );
};
