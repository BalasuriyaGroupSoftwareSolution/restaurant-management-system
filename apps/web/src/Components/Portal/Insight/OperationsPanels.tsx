import { useEffect, useState } from 'react';
import { Armchair, Boxes, Tag, UserX } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, EmptyState, Notice, Panel, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { pct, shortDate } from './insight-api';

type Money = (minor: number) => string;
type Props = { tenantId: string; branchId: string; money: Money; onError: (e: string) => void };
type Days = '7' | '28' | '90';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const range = (days: Days, branchId: string) => `from=${dayKey(Number(days) - 1)}&to=${dayKey()}${branchId ? `&branchId=${branchId}` : ''}`;

function useGet<T>(path: string | null, tenantId: string, onError: (e: string) => void) {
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
const Change = ({ bp }: { bp: number | null }) => (bp === null ? <span className="muted">new</span> : <Badge tone={bp >= 0 ? 'success' : 'danger'}>{`${bp >= 0 ? '+' : ''}${pct(bp)}`}</Badge>);

interface Promotions {
  averageOrderWithoutPromotionMinor: number;
  promotions: { promotionId: string; name: string; type: string; orders: number; freeUnits: number; discountMinor: number; averageOrderMinor: number; costBp: number; liftBp: number | null; previousOrders: number; ordersChangeBp: number | null }[];
  stopped: { promotionId: string; name: string; previousOrders: number }[];
}

export function PromotionsPanel({ tenantId, branchId, money, onError }: Props) {
  const [days, setDays] = useState<Days>('28');
  const r = useGet<Promotions>(`/analytics/promotions?${range(days, branchId)}`, tenantId, onError);
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      <Panel title="Promotion performance" description={r ? `Bills with no promotion averaged ${money(r.averageOrderWithoutPromotionMinor)}. Compared with the period just before.` : undefined} flush>
        {r && r.promotions.length === 0 ? (
          <EmptyState icon={Tag} title="No promotions used in this period" />
        ) : (
          <table className="ui-table" data-testid="promotion-performance">
            <thead>
              <tr>
                <th>Promotion</th>
                <th className="num">Bills</th>
                <th className="num">Given away</th>
                <th className="num">Average bill</th>
                <th className="num">Against no promotion</th>
                <th className="num">Bills vs before</th>
              </tr>
            </thead>
            <tbody>
              {r?.promotions.map((p) => (
                <tr key={p.promotionId}>
                  <td>
                    <strong>{p.name}</strong>
                    <div className="muted">{p.freeUnits > 0 ? `${p.freeUnits} free items` : `${pct(p.costBp)} of the bill`}</div>
                  </td>
                  <td className="num">{p.orders}</td>
                  <td className="num">{money(p.discountMinor)}</td>
                  <td className="num">{money(p.averageOrderMinor)}</td>
                  <td className="num">
                    <Change bp={p.liftBp} />
                  </td>
                  <td className="num">
                    <Change bp={p.ordersChangeBp} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      {r && r.stopped.length > 0 && <Notice tone="warning">Used before but not in this period: {r.stopped.map((s) => `${s.name} (${s.previousOrders} bills before)`).join(', ')}.</Notice>}
    </>
  );
}

interface Tables {
  orders: number;
  guests: number;
  turnsPerTablePerDay: number;
  medianMinutes: number | null;
  tables: { branchId: string; branch: string; label: string; seats: number | null; orders: number; guests: number; salesMinor: number; turnsPerDay: number; medianMinutes: number | null; salesPerSeatMinor: number | null }[];
}

export function TablesPanel({ tenantId, branchId, money, onError }: Props) {
  const [days, setDays] = useState<Days>('28');
  const r = useGet<Tables>(`/analytics/tables?${range(days, branchId)}`, tenantId, onError);
  return (
    <>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      {r && (
        <StatGrid>
          <StatCard label="Dine-in bills" value={String(r.orders)} hint={`${r.guests} guests`} icon={Armchair} />
          <StatCard label="Turns per table a day" value={r.turnsPerTablePerDay.toFixed(2)} icon={Armchair} tone="info" />
          <StatCard label="Typical time at the table" value={r.medianMinutes === null ? '–' : `${r.medianMinutes} min`} hint="From opening the bill to paying" icon={Armchair} />
        </StatGrid>
      )}
      <Panel title="Table turnover" description="Each table's bills, guests and time from opening the bill to paying it." flush>
        {r && r.tables.length === 0 ? (
          <EmptyState icon={Armchair} title="No dine-in bills or tables" />
        ) : (
          <table className="ui-table" data-testid="table-turnover">
            <thead>
              <tr>
                <th>Table</th>
                <th className="num">Seats</th>
                <th className="num">Bills</th>
                <th className="num">Guests</th>
                <th className="num">Turns a day</th>
                <th className="num">Typical minutes</th>
                <th className="num">Sales</th>
                <th className="num">Per seat</th>
              </tr>
            </thead>
            <tbody>
              {r?.tables.map((t) => (
                <tr key={`${t.branchId}|${t.label}`}>
                  <td>
                    <strong>{t.label}</strong>
                    {!branchId && <div className="muted">{t.branch}</div>}
                  </td>
                  <td className="num">{t.seats ?? '–'}</td>
                  <td className="num">{t.orders}</td>
                  <td className="num">{t.guests}</td>
                  <td className="num">{t.turnsPerDay.toFixed(2)}</td>
                  <td className="num">{t.medianMinutes ?? '–'}</td>
                  <td className="num">{money(t.salesMinor)}</td>
                  <td className="num">{t.salesPerSeatMinor === null ? '–' : money(t.salesPerSeatMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

interface RunOut {
  method: string;
  items: { stockItemId: string; name: string; unitCode: string; onHand: number; usePerDay: number; daysLeft: number | null; runsOutOn: string | null; belowReorder: boolean; suggestedOrder: number }[];
}

export function StockRunOutPanel({ tenantId, branchId, onError }: Props) {
  const r = useGet<RunOut>(branchId ? `/analytics/forecast/stock?branchId=${branchId}` : null, tenantId, onError);
  if (!branchId) return <EmptyState icon={Boxes} title="Choose a branch" text="Stock is counted per branch. Choose one in the top bar." />;
  return (
    <Panel title="When stock runs out" description={<><Badge tone="info">Estimate</Badge> {r?.method}</>} flush>
      {r && r.items.length === 0 ? (
        <EmptyState icon={Boxes} title="Nothing used yet" text="Estimates start once sales use stock from recipes." />
      ) : (
        <table className="ui-table" data-testid="stock-run-out">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">On hand</th>
              <th className="num">Used a day</th>
              <th className="num">Days left</th>
              <th>Runs out about</th>
              <th className="num">Order for 2 weeks</th>
            </tr>
          </thead>
          <tbody>
            {r?.items.map((i) => (
              <tr key={i.stockItemId}>
                <td>
                  <strong>{i.name}</strong>
                  {i.belowReorder && (
                    <div>
                      <Badge tone="warning">Below reorder level</Badge>
                    </div>
                  )}
                </td>
                <td className="num">
                  {i.onHand} {i.unitCode}
                </td>
                <td className="num">{i.usePerDay}</td>
                <td className="num">{i.daysLeft === null ? '–' : <Badge tone={i.daysLeft <= 3 ? 'danger' : i.daysLeft <= 7 ? 'warning' : 'success'}>{String(i.daysLeft)}</Badge>}</td>
                <td>{i.runsOutOn ? shortDate(i.runsOutOn) : '–'}</td>
                <td className="num">{i.suggestedOrder > 0 ? `${i.suggestedOrder} ${i.unitCode}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

interface Lapsed {
  customers: { customerId: string; name: string; phoneEnd: string | null; canMarket: boolean; orders: number; totalSpendMinor: number; daysSince: number; usualGapDays: number | null }[];
}

export function LapsedPanel({ tenantId, money, onError }: Props) {
  const [days, setDays] = useState<'30' | '45' | '90'>('45');
  const r = useGet<Lapsed>(`/analytics/lapsed-customers?days=${days}`, tenantId, onError);
  return (
    <>
      <Toolbar>
        <Tabs<'30' | '45' | '90'>
          items={[
            { id: '30', label: 'No visit for 30 days' },
            { id: '45', label: '45 days' },
            { id: '90', label: '90 days' },
          ]}
          value={days}
          onChange={setDays}
        />
      </Toolbar>
      <Panel title="Customers who stopped coming" description="Regulars (2 or more bills) with no purchase for a while but within the last year, biggest spenders first. Only those who agreed can get marketing." flush>
        {r && r.customers.length === 0 ? (
          <EmptyState icon={UserX} title="No regulars have gone quiet" />
        ) : (
          <table className="ui-table" data-testid="lapsed-customers">
            <thead>
              <tr>
                <th>Customer</th>
                <th className="num">Bills</th>
                <th className="num">Spent</th>
                <th className="num">Days since</th>
                <th className="num">Usually every</th>
                <th>Marketing</th>
              </tr>
            </thead>
            <tbody>
              {r?.customers.map((c) => (
                <tr key={c.customerId}>
                  <td>
                    <strong>{c.name}</strong>
                    {c.phoneEnd && <div className="muted">Phone ending {c.phoneEnd}</div>}
                  </td>
                  <td className="num">{c.orders}</td>
                  <td className="num">{money(c.totalSpendMinor)}</td>
                  <td className="num">{c.daysSince}</td>
                  <td className="num">{c.usualGapDays === null ? '–' : `${c.usualGapDays} days`}</td>
                  <td>{c.canMarket ? <Badge tone="success">Agreed</Badge> : <span className="muted">No</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
