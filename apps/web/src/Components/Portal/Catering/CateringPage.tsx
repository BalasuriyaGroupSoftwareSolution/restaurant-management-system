import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Toolbar } from '../UI/ui';
import { useHasFeature } from '../Modules/features';
import { CostingDrawer, PackagesPanel, type Dish, type Package } from './CateringExtras';

type Status = 'QUOTE' | 'CONFIRMED' | 'PREPARING' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED';
interface Line {
  description: string;
  quantity: number;
  unitPriceMinor: number;
  productId?: string | null;
  packageId?: string | null;
}
interface Order {
  id: string;
  number: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  eventDate: string;
  eventTime: string | null;
  guests: number;
  venue: string | null;
  lines: Line[];
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  payments: { at: string; amountMinor: number; method: string; reference: string | null }[];
  status: Status;
  next: Status[];
  notes: string | null;
  cancelReason: string | null;
}
interface List {
  orders: Order[];
  summary: { quotes: number; confirmed: number; guests: number; valueMinor: number; balanceMinor: number };
}
type Form = { id: string | null; status: Status; customerName: string; customerPhone: string; customerEmail: string; eventDate: string; eventTime: string; guests: string; venue: string; notes: string; lines: { description: string; quantity: string; price: string; productId: string; packageId: string }[] };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const STATUS: Record<Status, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' | 'info'; action: string }> = {
  QUOTE: { label: 'Quote', tone: 'warning', action: '' },
  CONFIRMED: { label: 'Confirmed', tone: 'info', action: 'Confirm' },
  PREPARING: { label: 'Preparing', tone: 'info', action: 'Start preparing' },
  DELIVERED: { label: 'Delivered', tone: 'success', action: 'Mark delivered' },
  COMPLETED: { label: 'Completed', tone: 'neutral', action: 'Complete' },
  CANCELLED: { label: 'Cancelled', tone: 'danger', action: 'Cancel' },
};

/** Phase 7: catering quotes and event orders with deposits. */
export const CateringPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const [from, setFrom] = useState(dayKey());
  const [to, setTo] = useState(addDays(dayKey(), 60));
  const [data, setData] = useState<List | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [packages, setPackages] = useState<Package[] | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [costing, setCosting] = useState<string | null>(null);
  const enabled = useHasFeature('catering.basic');
  const loadPackages = useCallback(() => {
    if (!tenantId || !enabled) return;
    dfApi<Package[]>('get', '/catering-packages', tenantId)
      .then(setPackages)
      .catch(() => setPackages([]));
    dfApi<Dish[]>('get', '/menu/products', tenantId)
      .then(setDishes)
      .catch(() => setDishes([]));
  }, [tenantId, enabled]);
  useEffect(loadPackages, [loadPackages]);

  const load = useCallback(() => {
    if (!tenantId || !branchId || !from || !to || from > to) return;
    dfApi<List>('get', `/branches/${branchId}/catering?from=${from}&to=${to}`, tenantId)
      .then(setData)
      .catch((e: unknown) => setError(errText(e)));
  }, [tenantId, branchId, from, to]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) setNotice(done);
      load();
      return true;
    } catch (e) {
      setError(errText(e));
      return false;
    }
  };
  const total = (f: Form) => f.lines.reduce((s, l) => s + Math.round(Number(l.quantity || 0) * Math.round(Number(l.price || 0) * 100)), 0);
  const save = async () => {
    if (!form || !tenantId || !branchId) return;
    const body = {
      customerName: form.customerName,
      customerPhone: form.customerPhone,
      customerEmail: form.customerEmail || null,
      eventDate: form.eventDate,
      eventTime: form.eventTime || null,
      guests: Number(form.guests),
      venue: form.venue || null,
      notes: form.notes || null,
      lines: form.lines.filter((l) => l.description.trim()).map((l) => ({ description: l.description, quantity: Number(l.quantity), unitPriceMinor: Math.round(Number(l.price || 0) * 100), productId: l.productId || null, packageId: l.packageId || null })),
    };
    if (await act(() => (form.id ? dfApi('put', `/catering/${form.id}`, tenantId, body) : dfApi('post', `/branches/${branchId}/catering`, tenantId, body)))) setForm(null);
  };
  const move = (o: Order, status: Status) => {
    let reason: string | null = null;
    if (status === 'CANCELLED') {
      reason = window.prompt(`Cancel ${o.number} for ${o.customerName}? Say why.`);
      if (!reason?.trim()) return;
    }
    void act(() => dfApi('post', `/catering/${o.id}/status`, tenantId!, { status, reason }), `${o.number} is now ${STATUS[status].label.toLowerCase()}.`);
  };
  const pay = (o: Order) => {
    const v = window.prompt(`Payment from ${o.customerName}. Still to pay: ${money(o.balanceMinor)}. Amount in ${currency}:`, String(o.balanceMinor / 100));
    if (!v) return;
    const method = window.prompt('Paid by CASH, CARD or BANK?', 'BANK')?.trim().toUpperCase();
    if (!method || !['CASH', 'CARD', 'BANK'].includes(method)) return;
    const reference = method === 'CASH' ? null : window.prompt('Reference (optional)') || null;
    void act(() => dfApi('post', `/catering/${o.id}/payments`, tenantId!, { amountMinor: Math.round(Number(v) * 100), method, reference }), 'Payment recorded.');
  };
  const edit = (o: Order) =>
    setForm({ id: o.id, status: o.status, customerName: o.customerName, customerPhone: o.customerPhone, customerEmail: o.customerEmail ?? '', eventDate: o.eventDate, eventTime: o.eventTime ?? '', guests: String(o.guests), venue: o.venue ?? '', notes: o.notes ?? '', lines: o.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), price: String(l.unitPriceMinor / 100), productId: l.productId ?? '', packageId: l.packageId ?? '' })) });
  const fixed = !!form?.id && form.status !== 'QUOTE';

  return (
    <div className="ui-page">
      <PageHeader
        title="Catering"
        description="Quotes and event orders. Lines can change until the customer confirms; deposits and payments are added as they come in."
        actions={
          <button type="button" className="btn btn-primary" disabled={!branchId} onClick={() => setForm({ id: null, status: 'QUOTE', customerName: '', customerPhone: '', customerEmail: '', eventDate: addDays(dayKey(), 7), eventTime: '', guests: '50', venue: '', notes: '', lines: [{ description: '', quantity: '50', price: '', productId: '', packageId: '' }] })}>
            <Plus size={16} /> New quote
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      <FeatureGate feature="catering.basic" name="Catering">
        {!branchId ? (
          <Notice>Choose a branch at the top. Catering orders belong to the branch that cooks them.</Notice>
        ) : (
          <>
            <StatGrid>
              <StatCard label="Open quotes" value={String(data?.summary.quotes ?? 0)} />
              <StatCard label="Confirmed events" value={String(data?.summary.confirmed ?? 0)} hint={`${data?.summary.guests ?? 0} guests`} />
              <StatCard label="Confirmed value" value={money(data?.summary.valueMinor ?? 0)} />
              <StatCard label="Still to collect" value={money(data?.summary.balanceMinor ?? 0)} />
            </StatGrid>
            <Panel title="Events" flush>
              <Toolbar>
                <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
                <input type="date" aria-label="To" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
              </Toolbar>
              {data && data.orders.length === 0 ? (
                <EmptyState title="No catering in these dates" />
              ) : (
                <table className="ui-table" data-testid="catering-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Customer</th>
                      <th className="num">Guests</th>
                      <th className="num">Total</th>
                      <th className="num">To pay</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data?.orders.map((o) => {
                      const forward = o.next.filter((s) => s !== 'CANCELLED');
                      return (
                        <tr key={o.id} className={o.status === 'CANCELLED' ? 'muted' : undefined}>
                          <td>
                            <strong>
                              {new Date(`${o.eventDate}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} {o.eventTime ?? ''}
                            </strong>
                            <div className="muted">
                              {o.number}
                              {o.venue ? ` · ${o.venue}` : ' · Collection'}
                            </div>
                          </td>
                          <td>
                            {o.customerName}
                            <div className="muted">{o.customerPhone}</div>
                          </td>
                          <td className="num">{o.guests}</td>
                          <td className="num">{money(o.totalMinor)}</td>
                          <td className="num">{o.balanceMinor ? money(o.balanceMinor) : <span className="muted">Paid</span>}</td>
                          <td>
                            <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
                            {o.cancelReason && <div className="muted">{o.cancelReason}</div>}
                          </td>
                          <td className="num">
                            {forward[0] && (
                              <button type="button" className="btn btn-success btn-sm" onClick={() => move(o, forward[0]!)}>
                                {STATUS[forward[0]].action}
                              </button>
                            )}{' '}
                            {o.status !== 'CANCELLED' && o.status !== 'COMPLETED' && (
                              <RowMenu
                                items={[
                                  { label: o.status === 'QUOTE' ? 'Edit quote' : 'Edit details', onClick: () => edit(o) },
                                  { label: 'Cost and ingredients', onClick: () => setCosting(o.id) },
                                  ...(o.balanceMinor > 0 ? [{ label: 'Record a payment', onClick: () => pay(o) }] : []),
                                  ...(o.next.includes('CANCELLED') ? [{ label: 'Cancel', danger: true, onClick: () => move(o, 'CANCELLED') }] : []),
                                ]}
                              />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Panel>
            {tenantId && <PackagesPanel tenantId={tenantId} dishes={dishes} packages={packages} reload={loadPackages} money={money} currency={currency} onError={setError} />}
          </>
        )}
      </FeatureGate>
      {tenantId && <CostingDrawer tenantId={tenantId} orderId={costing} onClose={() => setCosting(null)} money={money} />}

      <Drawer
        open={!!form}
        wide
        title={form?.id ? (fixed ? 'Event details' : 'Edit quote') : 'New quote'}
        description={fixed ? 'The items and prices are fixed now that the customer has confirmed. Date, time, guests, venue and notes can still change.' : 'Saved as a quote. Confirm it from the list when the customer agrees.'}
        onClose={() => setForm(null)}
        footer={
          form && (
            <>
              <strong style={{ marginRight: 'auto' }}>Total {money(total(form))}</strong>
              <button type="button" className="btn btn-primary" disabled={!form.customerName.trim() || form.customerPhone.replace(/\D/g, '').length < 7 || !form.eventDate || !(Number(form.guests) > 0) || !form.lines.some((l) => l.description.trim())} onClick={() => void save()}>
                Save
              </button>
            </>
          )
        }
      >
        {form && (
          <>
            <FieldRow>
              <Field label="Customer or company">
                <input maxLength={120} value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input maxLength={30} inputMode="tel" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
              </Field>
              <Field label="Email">
                <input type="email" maxLength={254} value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Event date">
                <input type="date" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} />
              </Field>
              <Field label="Time">
                <input type="time" value={form.eventTime} onChange={(e) => setForm({ ...form, eventTime: e.target.value })} />
              </Field>
              <Field label="Guests">
                <input type="number" min={1} value={form.guests} onChange={(e) => setForm({ ...form, guests: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Deliver to" hint="Leave empty if the customer collects">
              <input maxLength={400} value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
            </Field>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th style={{ width: 90 }}>Qty</th>
                  <th style={{ width: 130 }}>Price each</th>
                  <th className="num">Line</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.lines.map((l, i) => {
                  const set = (patch: Partial<typeof l>) => setForm({ ...form, lines: form.lines.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <tr key={i}>
                      <td>
                        <input aria-label="Item" disabled={fixed} maxLength={200} value={l.description} onChange={(e) => set({ description: e.target.value })} style={{ width: '100%' }} placeholder="Rice and curry buffet" />
                        {l.packageId ? (
                          <div className="muted">Package</div>
                        ) : (
                          <select aria-label="Menu dish" disabled={fixed} value={l.productId} onChange={(e) => set({ productId: e.target.value })}>
                            <option value="">Not a menu dish (not costed)</option>
                            {dishes.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <input aria-label="Quantity" disabled={fixed} type="number" min={0} step="any" value={l.quantity} onChange={(e) => set({ quantity: e.target.value })} style={{ width: '100%' }} />
                      </td>
                      <td>
                        <input aria-label="Price each" disabled={fixed} type="number" min={0} step="0.01" value={l.price} onChange={(e) => set({ price: e.target.value })} style={{ width: '100%' }} />
                      </td>
                      <td className="num">{money(Math.round(Number(l.quantity || 0) * Math.round(Number(l.price || 0) * 100)))}</td>
                      <td>
                        {!fixed && form.lines.length > 1 && (
                          <button type="button" className="btn btn-ghost btn-sm" aria-label="Remove line" onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!fixed && (
              <Toolbar>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ ...form, lines: [...form.lines, { description: '', quantity: '1', price: '', productId: '', packageId: '' }] })}>
                  <Plus size={14} /> Add line
                </button>
                {!!packages?.some((p) => p.active) && (
                  <select
                    aria-label="Add a package"
                    value=""
                    onChange={(e) => {
                      const p = packages.find((x) => x.id === e.target.value);
                      if (p) setForm({ ...form, lines: [...form.lines.filter((l) => l.description.trim()), { description: `${p.name} (per guest)`, quantity: form.guests || String(p.minGuests), price: String(p.pricePerGuestMinor / 100), productId: '', packageId: p.id }] });
                    }}
                  >
                    <option value="">Add a package…</option>
                    {packages
                      .filter((p) => p.active)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}: {money(p.pricePerGuestMinor)} a guest, from {p.minGuests}
                        </option>
                      ))}
                  </select>
                )}
              </Toolbar>
            )}
            <Field label="Notes for the kitchen and the team">
              <textarea rows={3} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
};
