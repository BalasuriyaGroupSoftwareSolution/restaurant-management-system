import { useCallback, useEffect, useState } from 'react';
import { LineChart, MapPin, Plus } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Bars, EmptyState, ErrorBanner, PageHeader, Panel, RowMenu, ShareBar, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { changePercent, GROUP_TEXT, pct, shortDate, WEEKDAYS, type Compare, type Forecast, type Hours, type ItemForecast, type MenuEngineering, type MenuGroup, type Products, type Regions, type StaffRow } from './insight-api';
import { LapsedPanel, PromotionsPanel, StockRunOutPanel, TablesPanel } from './OperationsPanels';
import './Insight.scss';

type Tab = 'compare' | 'products' | 'staff' | 'hours' | 'menu' | 'forecast' | 'regions' | 'promotions' | 'tables' | 'stock' | 'lapsed';
type Days = '7' | '28' | '90';
type Money = (minor: number) => string;
type PanelProps = { tenantId: string; branchId: string; money: Money; onError: (e: string) => void };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const query = (days: Days, branchId: string) => `from=${dayKey(Number(days) - 1)}&to=${dayKey()}${branchId ? `&branchId=${branchId}` : ''}`;

function useReport<T>(path: string | null, tenantId: string, onError: (e: string) => void) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    dfApi<T>('get', path, tenantId)
      .then((d) => live && setData(d))
      .catch((e: unknown) => onError(errText(e)));
    return () => {
      live = false;
    };
  }, [path, tenantId, onError]);
  return data;
}

const DaysTabs = ({ value, onChange }: { value: Days; onChange: (d: Days) => void }) => (
  <Tabs<Days>
    items={[
      { id: '7', label: '7 days' },
      { id: '28', label: '4 weeks' },
      { id: '90', label: '90 days' },
    ]}
    value={value}
    onChange={onChange}
  />
);

function ComparePanel({ tenantId, branchId, money, onError }: PanelProps) {
  const [days, setDays] = useState<Days>('7');
  const c = useReport<Compare>(`/analytics/compare?${query(days, branchId)}`, tenantId, onError);
  const vs = c ? `vs ${shortDate(c.previousFrom)} to ${shortDate(c.previousTo)}` : '';
  const max = Math.max(1, ...(c?.byDay ?? []).flatMap((d) => [d.salesMinor, d.previousSalesMinor]));
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <StatGrid>
        <StatCard label="Sales" value={money(c?.total.salesMinor ?? 0)} delta={c ? { percent: changePercent(c.total.change.salesBp), label: vs } : undefined} />
        <StatCard label="Orders" value={String(c?.total.orders ?? 0)} delta={c ? { percent: changePercent(c.total.change.ordersBp), label: vs } : undefined} />
        <StatCard label="Average order" value={money(c?.total.averageOrderMinor ?? 0)} delta={c ? { percent: changePercent(c.total.change.averageOrderBp), label: vs } : undefined} />
        <StatCard label="Discounts given" value={money(c?.total.discountMinor ?? 0)} hint={`${c?.total.voidedOrders ?? 0} orders voided`} />
      </StatGrid>
      <Panel title="Day by day" description="Each day against the same day of the period before.">
        <div className="insight-pairs">
          {c?.byDay.map((d) => (
            <div key={d.date} className="insight-pair" title={`${shortDate(d.date)}: ${money(d.salesMinor)}\n${shortDate(d.previousDate)}: ${money(d.previousSalesMinor)}`}>
              <div className="insight-pair-bars">
                <div className="was" style={{ height: `${(d.previousSalesMinor / max) * 100}%` }} />
                <div className="now" style={{ height: `${(d.salesMinor / max) * 100}%` }} />
              </div>
              <span>{c.byDay.length > 14 ? new Date(`${d.date}T00:00:00`).getDate() : shortDate(d.date)}</span>
            </div>
          ))}
        </div>
        <div className="insight-legend">
          <span className="now" /> This period <span className="was" /> The period before
        </div>
      </Panel>
      <Panel title="Branches" description="Which branch brings in what, and how it moved." flush>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Branch</th>
              <th className="num">Sales</th>
              <th>Share</th>
              <th className="num">Change</th>
              <th className="num">Orders</th>
              <th className="num">Average order</th>
              <th className="num">Voided</th>
            </tr>
          </thead>
          <tbody>
            {c?.byBranch.map((b) => (
              <tr key={b.branchId}>
                <td>
                  <strong>{b.name}</strong> <span className="muted">{b.code}</span>
                </td>
                <td className="num">{money(b.salesMinor)}</td>
                <td style={{ minWidth: 120 }}>
                  <ShareBar value={b.shareBp} max={10000} /> <span className="muted">{pct(b.shareBp)}</span>
                </td>
                <td className="num">
                  <Change bp={b.change.salesBp} />
                </td>
                <td className="num">{b.orders}</td>
                <td className="num">{money(b.averageOrderMinor)}</td>
                <td className="num">{b.voidedOrders}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {c && c.byRegion.length > 0 && (
        <Panel title="Regions" flush>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Region</th>
                <th className="num">Branches</th>
                <th className="num">Sales</th>
                <th className="num">Change</th>
                <th className="num">Orders</th>
              </tr>
            </thead>
            <tbody>
              {c.byRegion.map((r) => (
                <tr key={r.regionId}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  <td className="num">{r.branches}</td>
                  <td className="num">{money(r.salesMinor)}</td>
                  <td className="num">
                    <Change bp={r.change.salesBp} />
                  </td>
                  <td className="num">{r.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

function Change({ bp }: { bp: number | null }) {
  if (bp === null) return <span className="muted">new</span>;
  return <span className={bp > 0 ? 'insight-up' : bp < 0 ? 'insight-down' : 'muted'}>{`${bp > 0 ? '▲' : bp < 0 ? '▼' : ''} ${pct(Math.abs(bp))}`}</span>;
}

function ProductsPanel({ tenantId, branchId, money, onError }: PanelProps) {
  const [days, setDays] = useState<Days>('28');
  const p = useReport<Products>(`/analytics/products?${query(days, branchId)}`, tenantId, onError);
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <div className="insight-two">
        <Panel title="By category" flush>
          <table className="ui-table">
            <tbody>
              {p?.byCategory.map((c) => (
                <tr key={c.category}>
                  <td>{c.category}</td>
                  <td style={{ width: '40%' }}>
                    <ShareBar value={c.shareBp} max={10000} />
                  </td>
                  <td className="num">{pct(c.shareBp)}</td>
                  <td className="num">{money(c.salesMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Stopped selling" description="Sold in the period before, not at all in this one." flush>
          {p && p.stoppedSelling.length === 0 ? (
            <EmptyState title="Nothing stopped selling" />
          ) : (
            <table className="ui-table">
              <tbody>
                {p?.stoppedSelling.map((s) => (
                  <tr key={s.productId}>
                    <td>{s.name}</td>
                    <td className="num muted">{s.previousQuantity} sold before</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
      <Panel title="Items" description="Share of sales, how many orders had the item, and the change in how many were sold." flush>
        {p && p.products.length === 0 ? (
          <EmptyState title="No sales in this period" />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th className="num">Sold</th>
                <th className="num">Change</th>
                <th className="num">Sales</th>
                <th className="num">Share</th>
                <th className="num">In orders</th>
              </tr>
            </thead>
            <tbody>
              {p?.products.map((r) => (
                <tr key={r.productId}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  <td className="muted">{r.category}</td>
                  <td className="num">{r.quantity}</td>
                  <td className="num">
                    <Change bp={r.quantityChangeBp} />
                  </td>
                  <td className="num">{money(r.salesMinor)}</td>
                  <td className="num">{pct(r.shareBp)}</td>
                  <td className="num">{pct(r.attachBp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function StaffPanel({ tenantId, branchId, money, onError }: PanelProps) {
  const [days, setDays] = useState<Days>('28');
  const s = useReport<{ staff: StaffRow[] }>(`/analytics/staff?${query(days, branchId)}`, tenantId, onError);
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <Panel title="Staff" description="By the person who opened the order. High discounts or many voided items are worth a look, not proof of a problem." flush>
        {s && s.staff.length === 0 ? (
          <EmptyState title="No orders in this period" />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th className="num">Orders</th>
                <th className="num">Sales</th>
                <th className="num">Average order</th>
                <th className="num">Discounts</th>
                <th className="num">Voided orders</th>
                <th className="num">Voided items</th>
                <th className="num">Refunds</th>
              </tr>
            </thead>
            <tbody>
              {s?.staff.map((r) => (
                <tr key={r.staffMemberId}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  <td className="num">{r.orders}</td>
                  <td className="num">{money(r.salesMinor)}</td>
                  <td className="num">{money(r.averageOrderMinor)}</td>
                  <td className="num">
                    {money(r.discountMinor)} <span className="muted">{pct(r.discountBp)}</span>
                  </td>
                  <td className="num">{r.voidedOrders}</td>
                  <td className="num">
                    {r.voidedItems}
                    {r.voidedItems > 0 && <span className="muted"> ({money(r.voidedItemsMinor)})</span>}
                  </td>
                  <td className="num">{r.refunds}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function HoursPanel({ tenantId, branchId, money, onError }: PanelProps) {
  const [days, setDays] = useState<Days>('28');
  const h = useReport<Hours>(`/analytics/hours?${query(days, branchId)}`, tenantId, onError);
  const hours = h?.cells.length ? [...new Set(h.cells.map((c) => c.hour))].sort((a, b) => a - b) : [];
  const span = hours.length ? Array.from({ length: hours[hours.length - 1]! - hours[0]! + 1 }, (_, i) => hours[0]! + i) : [];
  const max = Math.max(1, ...(h?.cells ?? []).map((c) => c.averageSalesMinor));
  const cell = (wd: number, hr: number) => h?.cells.find((c) => c.weekday === wd && c.hour === hr);
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <Panel title="Busy hours" description="Average sales for each weekday and hour, in the branch's own time. Use it to plan rosters and prep.">
        {h && h.cells.length === 0 ? (
          <EmptyState title="No sales in this period" />
        ) : (
          <div className="insight-heat" style={{ gridTemplateColumns: `3rem repeat(${span.length}, minmax(1.8rem, 1fr))` }}>
            <span />
            {span.map((hr) => (
              <span key={hr} className="insight-heat-h">
                {String(hr).padStart(2, '0')}
              </span>
            ))}
            {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
              <div key={wd} className="insight-heat-row">
                <span className="insight-heat-d">{WEEKDAYS[wd]}</span>
                {span.map((hr) => {
                  const c = cell(wd, hr);
                  const a = c ? c.averageSalesMinor / max : 0;
                  return <span key={hr} className="insight-heat-c" style={{ background: a ? `rgba(196, 138, 44, ${0.12 + a * 0.88})` : undefined }} title={c ? `${WEEKDAYS[wd]} ${hr}:00 — ${money(c.averageSalesMinor)}, ${c.averageOrders} orders on average` : undefined} />;
                })}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

function MenuPanel({ tenantId, branchId, money, onError }: PanelProps) {
  const [days, setDays] = useState<Days>('28');
  const m = useReport<MenuEngineering>(`/analytics/menu-engineering?${query(days, branchId)}`, tenantId, onError);
  const count = (g: MenuGroup) => m?.items.filter((i) => i.group === g).length ?? 0;
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <div className="insight-quad">
        {(['PUZZLE', 'STAR', 'DOG', 'PLOWHORSE'] as MenuGroup[]).map((g) => (
          <div key={g} className={`insight-quad-cell q-${g.toLowerCase()}`}>
            <Badge tone={GROUP_TEXT[g].tone}>{GROUP_TEXT[g].label}</Badge>
            <strong>{count(g)}</strong>
            <span>{m?.items.find((i) => i.group === g)?.advice ?? ''}</span>
          </div>
        ))}
      </div>
      <Panel
        title="Dishes"
        description={m ? `Popular means at least ${m.popularityLineQuantity} sold; a good margin is at least ${money(m.marginLineMinor)} a portion. ${m.note}` : undefined}
        flush
      >
        {m && m.items.length === 0 ? (
          <EmptyState title="No dishes with a recipe sold in this period" text="Add recipes on the Food cost page to see margins here." />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Dish</th>
                <th>Group</th>
                <th className="num">Sold</th>
                <th className="num">Price (no tax)</th>
                <th className="num">Cost</th>
                <th className="num">Margin</th>
                <th className="num">Total margin</th>
              </tr>
            </thead>
            <tbody>
              {m?.items.map((i) => (
                <tr key={`${i.productId}|${i.variantId ?? ''}`}>
                  <td>
                    <strong>{i.name}</strong>
                    {i.missingCosts && <div className="muted">Some ingredients have no cost</div>}
                  </td>
                  <td>
                    <Badge tone={GROUP_TEXT[i.group].tone}>{GROUP_TEXT[i.group].label}</Badge>
                  </td>
                  <td className="num">{i.quantity}</td>
                  <td className="num">{money(i.averagePriceMinor)}</td>
                  <td className="num">{money(i.costMinor)}</td>
                  <td className="num">{money(i.marginMinor)}</td>
                  <td className="num">{money(i.totalMarginMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function ForecastPanel({ tenantId, branchId, money, onError }: PanelProps) {
  const b = branchId ? `branchId=${branchId}&` : '';
  const f = useReport<Forecast>(`/analytics/forecast/sales?${b}days=14`, tenantId, onError);
  const items = useReport<ItemForecast>(`/analytics/forecast/items?${b}days=7`, tenantId, onError);
  const max = Math.max(1, ...(f?.points ?? []).map((p) => Math.max(p.salesMinor, p.highMinor ?? 0)));
  return (
    <>
      {f && !f.reliable && <p className="insight-warn">Only {f.basedOnDays} trading days of sales so far. Forecasts get better after three weeks or more.</p>}
      <StatGrid>
        <StatCard label="Next 14 days (forecast)" value={money(f?.nextDaysTotalMinor ?? 0)} hint="An estimate, not a promise" />
        <StatCard label="Trend" value={f ? `${f.trendBp > 0 ? '+' : ''}${pct(f.trendBp)}` : '–'} hint="Last 4 weeks against the 4 before" />
        <StatCard label="Based on" value={`${f?.basedOnDays ?? 0} days`} hint="Days with sales in the last 8 weeks" />
      </StatGrid>
      <Panel title="Sales: actual and forecast" description={f?.method}>
        <div className="insight-forecast" data-testid="forecast-chart">
          {f?.points.map((p) => (
            <div key={p.date} className={`insight-fc ${p.kind === 'FORECAST' ? 'is-forecast' : 'is-actual'}`} title={`${p.kind === 'FORECAST' ? 'FORECAST' : 'ACTUAL'} ${shortDate(p.date)}: ${money(p.salesMinor)}${p.lowMinor !== undefined ? ` (likely ${money(p.lowMinor)} to ${money(p.highMinor ?? 0)})` : ''}`}>
              {p.kind === 'FORECAST' && p.highMinor !== undefined && <div className="range" style={{ bottom: `${((p.lowMinor ?? 0) / max) * 100}%`, height: `${((p.highMinor - (p.lowMinor ?? 0)) / max) * 100}%` }} />}
              <div className="bar" style={{ height: `${Math.max(1, (p.salesMinor / max) * 100)}%` }} />
              <span>{new Date(`${p.date}T00:00:00`).getDate()}</span>
            </div>
          ))}
        </div>
        <div className="insight-legend">
          <span className="now" /> ACTUAL <span className="fc" /> FORECAST <span className="rng" /> likely range
        </div>
      </Panel>
      <Panel title="Items to expect (forecast)" description={items ? `${shortDate(items.from)} to ${shortDate(items.to)}. ${items.method} Use it for prep and ordering stock.` : undefined}>
        {items && items.items.length === 0 ? (
          <EmptyState title="Not enough sales yet" />
        ) : (
          <Bars items={(items?.items ?? []).slice(0, 15).map((i) => ({ key: i.productId + i.name, label: i.name.length > 10 ? `${i.name.slice(0, 9)}…` : i.name, value: i.quantity, valueText: String(i.quantity), title: `FORECAST: ${i.name}, about ${i.quantity}` }))} />
        )}
      </Panel>
    </>
  );
}

function RegionsPanel({ tenantId, onError }: { tenantId: string; onError: (e: string) => void }) {
  const [data, setData] = useState<Regions | null>(null);
  const load = useCallback(() => {
    dfApi<Regions>('get', '/analytics/regions', tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  const run = (p: Promise<unknown>) =>
    p.then(load).catch((e: unknown) => onError(errText(e)));
  const add = () => {
    const name = window.prompt('Name of the region, for example Colombo or South');
    if (name?.trim()) run(dfApi('post', '/regions', tenantId, { name }));
  };
  return (
    <Panel
      title="Regions"
      description="Group branches to compare and add up their figures. Only the owner or an admin can change regions."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={add}>
          <Plus size={14} /> Region
        </button>
      }
      flush
    >
      {data && data.regions.length === 0 && <EmptyState icon={MapPin} title="No regions yet" text="Add a region, then put branches in it." />}
      {data && data.regions.length > 0 && (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Region</th>
              <th>Branches</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.regions.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.name}</strong>
                </td>
                <td>{data.branches.filter((b) => b.regionId === r.id).map((b) => b.name).join(', ') || <span className="muted">None yet</span>}</td>
                <td className="num">
                  <RowMenu
                    items={[
                      {
                        label: 'Rename',
                        onClick: () => {
                          const name = window.prompt('New name', r.name);
                          if (name?.trim()) run(dfApi('put', `/regions/${r.id}`, tenantId, { name }));
                        },
                      },
                      { label: 'Delete', danger: true, onClick: () => window.confirm(`Delete ${r.name}? Its branches will have no region.`) && run(dfApi('delete', `/regions/${r.id}`, tenantId)) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.regions.length > 0 && (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Branch</th>
              <th>Region</th>
            </tr>
          </thead>
          <tbody>
            {data.branches.map((b) => (
              <tr key={b.id}>
                <td>
                  {b.name} <span className="muted">{b.code}</span>
                </td>
                <td>
                  <select aria-label={`Region of ${b.name}`} value={b.regionId ?? ''} onChange={(e) => run(dfApi('put', `/regions/branches/${b.id}`, tenantId, { regionId: e.target.value || null }))}>
                    <option value="">No region</option>
                    {data.regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

const FEATURE: Record<Tab, { key: string; name: string }> = {
  compare: { key: 'analytics.advanced', name: 'Advanced analytics' },
  products: { key: 'analytics.advanced', name: 'Advanced analytics' },
  staff: { key: 'analytics.advanced', name: 'Advanced analytics' },
  hours: { key: 'analytics.advanced', name: 'Advanced analytics' },
  menu: { key: 'menu_engineering.basic', name: 'Menu engineering' },
  forecast: { key: 'analytics.forecasting', name: 'Forecasting' },
  regions: { key: 'multi_branch.regions', name: 'Regions' },
  promotions: { key: 'analytics.advanced', name: 'Advanced analytics' },
  tables: { key: 'analytics.advanced', name: 'Advanced analytics' },
  stock: { key: 'analytics.forecasting', name: 'Forecasting' },
  lapsed: { key: 'crm.advanced', name: 'Advanced CRM' },
};

/** Phase 6: compare, product mix, staff, busy hours, menu engineering, forecasts and regions. */
export const AnalyticsPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('compare');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const props = { tenantId: tenantId ?? '', branchId: branchId ?? '', money, onError };
  return (
    <div className="ui-page">
      <PageHeader title="Analytics" description="How sales are moving, what sells, who sells it, when it is busy, and what the next days may bring. Choose All branches in the top bar to compare branches." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'compare', label: 'Compare' },
          { id: 'products', label: 'Items' },
          { id: 'staff', label: 'Staff' },
          { id: 'hours', label: 'Busy hours' },
          { id: 'menu', label: 'Menu engineering' },
          { id: 'forecast', label: 'Forecast' },
          { id: 'promotions', label: 'Promotions' },
          { id: 'tables', label: 'Tables' },
          { id: 'stock', label: 'Stock run-out' },
          { id: 'lapsed', label: 'Lapsed customers' },
          { id: 'regions', label: 'Regions' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId ? (
        <FeatureGate key={tab} feature={FEATURE[tab].key} name={FEATURE[tab].name}>
          {tab === 'compare' && <ComparePanel {...props} />}
          {tab === 'products' && <ProductsPanel {...props} />}
          {tab === 'staff' && <StaffPanel {...props} />}
          {tab === 'hours' && <HoursPanel {...props} />}
          {tab === 'menu' && <MenuPanel {...props} />}
          {tab === 'forecast' && <ForecastPanel {...props} />}
          {tab === 'regions' && <RegionsPanel tenantId={props.tenantId} onError={onError} />}
          {tab === 'promotions' && <PromotionsPanel {...props} />}
          {tab === 'tables' && <TablesPanel {...props} />}
          {tab === 'stock' && <StockRunOutPanel {...props} />}
          {tab === 'lapsed' && <LapsedPanel {...props} />}
        </FeatureGate>
      ) : (
        <EmptyState icon={LineChart} title="Choose a restaurant" />
      )}
    </div>
  );
};
