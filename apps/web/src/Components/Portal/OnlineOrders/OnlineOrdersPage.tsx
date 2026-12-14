import { useCallback, useEffect, useState } from 'react';
import { Copy, Globe, Monitor, Plus, ShoppingBag, Smartphone } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { WEBSITE_URL } from '../../../constants';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { useHasFeature } from '../Modules/features';

interface Settings {
  onlineEnabled: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  minOrderMinor: number;
  prepMinutes: number;
  customerNote: string | null;
  scheduledEnabled?: boolean;
  maxDaysAhead?: number;
  storePath: string;
}
interface Device {
  id: string;
  kind: 'KIOSK' | 'WAITER';
  name: string;
  lastSeenAt: string | null;
  createdAt: string;
}
interface Incoming {
  id: string;
  number: string;
  source: 'ONLINE' | 'KIOSK' | 'WAITER';
  channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  status: 'NEW' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  tableLabel: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  deliveryFeeMinor: number;
  lines: { name: string; variantName: string | null; modifiers: string[]; quantity: number }[];
  totalMinor: number;
  rejectReason: string | null;
  receiptNo: string | null;
  placedAt: string;
  missed: boolean;
}

type Tab = 'orders' | 'store' | 'devices';
type Money = (minor: number) => string;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const site = () => WEBSITE_URL.replace(/\/$/, '');
const SOURCE: Record<Incoming['source'], string> = { ONLINE: 'Online store', KIOSK: 'Kiosk', WAITER: 'Waiter phone' };
const CHANNEL: Record<Incoming['channel'], string> = { DINE_IN: 'Eat in', TAKEAWAY: 'Pickup', DELIVERY: 'Delivery' };
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function StatusBadge({ o }: { o: Incoming }) {
  if (o.status === 'ACCEPTED') return <Badge tone="success">Taken{o.receiptNo ? ` · ${o.receiptNo}` : ''}</Badge>;
  if (o.status === 'REJECTED' || o.status === 'CANCELLED') return <Badge tone="danger">Declined</Badge>;
  return o.missed ? <Badge tone="danger">Not taken by a till</Badge> : <Badge tone="warning">Waiting for a till</Badge>;
}

function OrdersPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: Money; onError: (e: string) => void }) {
  const [date, setDate] = useState(dayKey());
  const [rows, setRows] = useState<Incoming[] | null>(null);
  const load = useCallback(() => {
    dfApi<Incoming[]>('get', `/branches/${branchId}/incoming-orders?date=${date}`, tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, date, onError]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);
  const taken = rows?.filter((r) => r.status === 'ACCEPTED') ?? [];
  const waiting = rows?.filter((r) => r.status === 'NEW') ?? [];
  return (
    <>
      <StatGrid>
        <StatCard label="Orders" value={String(rows?.length ?? 0)} hint="Online, kiosk and waiter" />
        <StatCard label="Taken by a till" value={String(taken.length)} hint={money(taken.reduce((s, r) => s + r.totalMinor, 0))} />
        <StatCard label="Waiting now" value={String(waiting.length)} hint={waiting.some((w) => w.missed) ? 'Some are late: check the tills' : 'Tills see these in their inbox'} />
      </StatGrid>
      <Panel title="Orders that came in" description="Tills take these from their inbox, which makes the till order and sends it to the kitchen. Payment is taken on the till as usual." flush>
        <Toolbar>
          <input type="date" aria-label="Day" value={date} max={dayKey()} onChange={(e) => setDate(e.target.value)} />
        </Toolbar>
        {rows && rows.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No orders this day" />
        ) : (
          <table className="ui-table" data-testid="incoming-orders">
            <thead>
              <tr>
                <th>Time</th>
                <th>Order</th>
                <th>From</th>
                <th>Items</th>
                <th className="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((o) => (
                <tr key={o.id}>
                  <td>{time(o.placedAt)}</td>
                  <td>
                    <strong>{o.number}</strong> · {CHANNEL[o.channel]}
                    {o.tableLabel && ` · table ${o.tableLabel}`}
                    {(o.customerName || o.customerPhone) && (
                      <div className="muted">
                        {o.customerName} {o.customerPhone}
                      </div>
                    )}
                    {o.deliveryAddress && <div className="muted">{o.deliveryAddress}</div>}
                  </td>
                  <td>{SOURCE[o.source]}</td>
                  <td>{o.lines.map((l) => `${l.quantity} × ${l.name}${l.variantName ? ` (${l.variantName})` : ''}`).join(', ')}</td>
                  <td className="num">
                    {money(o.totalMinor)}
                    {o.deliveryFeeMinor > 0 && <div className="muted">+{money(o.deliveryFeeMinor)} delivery</div>}
                  </td>
                  <td>
                    <StatusBadge o={o} />
                    {o.rejectReason && <div className="muted">{o.rejectReason}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function StorePanel({ tenantId, branchId, currency, onError }: { tenantId: string; branchId: string; currency: string; onError: (e: string) => void }) {
  const hasDelivery = useHasFeature('delivery.basic');
  const [s, setS] = useState<Settings | null>(null);
  const [form, setForm] = useState({ minOrder: '0', prep: '20' });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    dfApi<Settings>('get', `/branches/${branchId}/ordering-settings`, tenantId)
      .then((r) => {
        setS(r);
        setForm({ minOrder: formatMinor(r.minOrderMinor, 2).replace(/,/g, ''), prep: String(r.prepMinutes) });
      })
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  if (!s) return null;
  const url = `${site()}/${s.storePath}`;
  const minOrder = Math.round(Number(form.minOrder) * 100);
  const prep = Number(form.prep);
  const valid = Number.isFinite(minOrder) && minOrder >= 0 && Number.isInteger(prep) && prep >= 0 && prep <= 240;
  const save = async () => {
    setSaved(false);
    try {
      await dfApi('put', `/branches/${branchId}/ordering-settings`, tenantId, {
        onlineEnabled: s.onlineEnabled,
        pickupEnabled: s.pickupEnabled,
        deliveryEnabled: s.deliveryEnabled,
        minOrderMinor: minOrder,
        prepMinutes: prep,
        customerNote: s.customerNote?.trim() || null,
        scheduledEnabled: !!s.scheduledEnabled,
        maxDaysAhead: s.maxDaysAhead ?? 7,
      });
      setSaved(true);
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel
      title="Online store"
      description="Customers order from this branch's own page, for pickup or delivery, and pay when they collect or on delivery."
      actions={
        <button type="button" className="btn btn-primary btn-sm" disabled={!valid} onClick={() => void save()}>
          Save
        </button>
      }
    >
      {saved && (
        <Notice tone="success" onClose={() => setSaved(false)}>
          Saved.
        </Notice>
      )}
      <p style={{ marginBottom: '1rem' }}>
        Store link:{' '}
        <a href={url} target="_blank" rel="noreferrer">
          {url}
        </a>{' '}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void navigator.clipboard?.writeText(url)}>
          <Copy size={14} /> Copy
        </button>
      </p>
      <FieldRow>
        <Field label="Taking online orders">
          <select value={s.onlineEnabled ? 'yes' : 'no'} onChange={(e) => setS({ ...s, onlineEnabled: e.target.value === 'yes' })}>
            <option value="yes">Yes, the store is open</option>
            <option value="no">No, the store shows as closed</option>
          </select>
        </Field>
        <Field label="Pickup">
          <select value={s.pickupEnabled ? 'yes' : 'no'} onChange={(e) => setS({ ...s, pickupEnabled: e.target.value === 'yes' })}>
            <option value="yes">Allowed</option>
            <option value="no">Not offered</option>
          </select>
        </Field>
        <Field label="Delivery" hint={hasDelivery ? 'Set the areas and fees on the Delivery page.' : 'Needs the Delivery module.'}>
          <select value={s.deliveryEnabled ? 'yes' : 'no'} disabled={!hasDelivery} onChange={(e) => setS({ ...s, deliveryEnabled: e.target.value === 'yes' })}>
            <option value="yes">Allowed</option>
            <option value="no">Not offered</option>
          </select>
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label={`Smallest order (${currency})`}>
          <input inputMode="decimal" value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: e.target.value })} />
        </Field>
        <Field label="Ready in about (minutes)" hint="Shown to customers.">
          <input inputMode="numeric" value={form.prep} onChange={(e) => setForm({ ...form, prep: e.target.value })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Orders for later" hint="Customers pick a time; the order reaches the till shortly before it needs making.">
          <select value={s.scheduledEnabled ? 'yes' : 'no'} onChange={(e) => setS({ ...s, scheduledEnabled: e.target.value === 'yes' })}>
            <option value="yes">Allowed</option>
            <option value="no">Not offered</option>
          </select>
        </Field>
        <Field label="Up to how many days ahead">
          <select value={String(s.maxDaysAhead ?? 7)} disabled={!s.scheduledEnabled} onChange={(e) => setS({ ...s, maxDaysAhead: Number(e.target.value) })}>
            {[1, 2, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d === 1 ? '1 day' : `${d} days`}
              </option>
            ))}
          </select>
        </Field>
      </FieldRow>
      <Field label="Message on the store page" wide hint="For example opening hours, or that delivery is cash only.">
        <input maxLength={300} value={s.customerNote ?? ''} onChange={(e) => setS({ ...s, customerNote: e.target.value })} />
      </Field>
    </Panel>
  );
}

function DevicesPanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const hasKiosk = useHasFeature('kiosk.basic');
  const hasWaiter = useHasFeature('waiter.basic');
  const [rows, setRows] = useState<Device[] | null>(null);
  const [name, setName] = useState('');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const load = useCallback(() => {
    dfApi<Device[]>('get', `/branches/${branchId}/ordering-devices`, tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);
  const add = async (kind: Device['kind']) => {
    try {
      const r = await dfApi<{ name: string; token: string }>('post', `/branches/${branchId}/ordering-devices`, tenantId, { kind, name: name.trim() || undefined });
      setLink({ name: r.name, url: `${site()}/${kind === 'KIOSK' ? 'kiosk' : 'waiter'}#t=${r.token}` });
      setName('');
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const revoke = async (d: Device) => {
    if (!window.confirm(`Disconnect ${d.name}? It stops working at once.`)) return;
    try {
      await dfApi('delete', `/ordering-devices/${d.id}`, tenantId);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel title="Kiosks and waiter phones" description="Each one is connected once with a link that is shown only when you add it. Waiters sign in with their till PIN." flush>
      <Toolbar>
        <input aria-label="Device name" placeholder="Name, e.g. Front kiosk" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="btn btn-primary btn-sm" disabled={!hasKiosk} title={hasKiosk ? undefined : 'Needs the Kiosk module'} onClick={() => void add('KIOSK')}>
          <Monitor size={16} /> Add kiosk
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!hasWaiter} title={hasWaiter ? undefined : 'Needs the Waiter app module'} onClick={() => void add('WAITER')}>
          <Smartphone size={16} /> Add waiter phone
        </button>
      </Toolbar>
      {link && (
        <Notice tone="success" onClose={() => setLink(null)}>
          <span data-testid="device-link">
            Open this link once on {link.name}. It is shown only now, and works until you disconnect it. <code style={{ wordBreak: 'break-all' }}>{link.url}</code>{' '}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void navigator.clipboard?.writeText(link.url)}>
              <Copy size={14} /> Copy
            </button>
          </span>
        </Notice>
      )}
      {rows && rows.length === 0 ? (
        <EmptyState icon={Plus} title="Nothing connected yet" />
      ) : (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Last used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows?.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.name}</strong>
                </td>
                <td>{d.kind === 'KIOSK' ? 'Kiosk' : 'Waiter phone'}</td>
                <td>{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'Not yet'}</td>
                <td className="num">
                  <RowMenu items={[{ label: 'Disconnect', danger: true, onClick: () => void revoke(d) }]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/** Phase 6: the online store, kiosks and waiter phones, and the orders they send to the tills. */
export const OnlineOrdersPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('orders');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const hasOnline = useHasFeature('online_ordering.basic');
  const hasKiosk = useHasFeature('kiosk.basic');
  const hasWaiter = useHasFeature('waiter.basic');
  const any = hasOnline || hasKiosk || hasWaiter;
  return (
    <div className="ui-page">
      <PageHeader title="Online orders" description="Your own online store, self-service kiosks and waiter phones. Their orders go to the tills, which send them to the kitchen." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'orders', label: 'Orders' },
          { id: 'store', label: 'Online store' },
          { id: 'devices', label: 'Kiosks and waiter phones' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId &&
        (!branchId ? (
          <EmptyState icon={Globe} title="Choose a branch" text="Each branch has its own store and devices: pick one in the top bar." />
        ) : tab === 'store' ? (
          <FeatureGate feature="online_ordering.basic" name="Online ordering">
            <StorePanel tenantId={tenantId} branchId={branchId} currency={currency} onError={onError} />
          </FeatureGate>
        ) : any === false ? (
          <FeatureGate feature="online_ordering.basic" name="Online ordering">
            {null}
          </FeatureGate>
        ) : tab === 'orders' ? (
          <OrdersPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />
        ) : (
          <DevicesPanel tenantId={tenantId} branchId={branchId} onError={onError} />
        ))}
    </div>
  );
};
