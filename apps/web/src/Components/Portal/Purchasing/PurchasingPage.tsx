import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, PackageCheck, Pencil, Plus, ShoppingCart, Trash2, Truck, Wallet } from 'lucide-react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar, type Tone } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';

interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxNumber: string | null;
  paymentTermsDays: number;
  note: string | null;
  receivedMinor: number;
  paidMinor: number;
  owedMinor: number;
}
interface StockItem {
  id: string;
  name: string;
  unitCode: string;
  unitCostMinor: number | null;
  archivedAt?: string | null;
}
interface OrderLine {
  id: string;
  stockItemId: string;
  name: string;
  unitCode: string;
  quantity: number;
  received: number;
  unitCostMinor: number;
  lineTotalMinor: number;
}
interface PurchaseOrder {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  status: 'DRAFT' | 'SENT' | 'PARTLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  expectedOn: string | null;
  note: string | null;
  createdAt: string;
  totalMinor: number;
  receivedValueMinor: number;
  lines: OrderLine[];
}
interface Suggestion {
  stockItemId: string;
  name: string;
  unitCode: string;
  level: number;
  reorderLevel: number;
  onOrder: number;
  suggested: number;
  lastSupplierId: string | null;
  unitCostMinor: number | null;
}
interface PurchasesReport {
  totalMinor: number;
  bySupplier: { supplierId: string; name: string; orders: number; receivedMinor: number }[];
}

const STATUS: Record<PurchaseOrder['status'], { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  SENT: { label: 'Sent', tone: 'info' },
  PARTLY_RECEIVED: { label: 'Part received', tone: 'warning' },
  RECEIVED: { label: 'Received', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Typed money to minor units; NaN when it does not parse. */
const toMinor = (text: string) => {
  try {
    return text.trim() ? parseToMinor(text, 2) : NaN;
  } catch {
    return NaN;
  }
};
/** Minor units back to text an input can hold. */
const asInput = (minor: number | null) => (minor == null ? '' : formatMinor(minor, 2).replace(/,/g, ''));

type DraftLine = { stockItemId: string; quantity: string; price: string };
type OrderForm = { id: string | null; supplierId: string; expectedOn: string; note: string; lines: DraftLine[] };

/** Create or edit a draft purchase order. */
function OrderDrawer({
  form,
  setForm,
  suppliers,
  items,
  busy,
  problem,
  onSave,
  onClose,
}: {
  form: OrderForm | null;
  setForm: (f: OrderForm) => void;
  suppliers: Supplier[];
  items: StockItem[];
  busy: boolean;
  problem: string | null;
  onSave: () => void;
  onClose: () => void;
}) {
  const setLine = (i: number, patch: Partial<DraftLine>) => form && setForm({ ...form, lines: form.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const total = form?.lines.reduce((s, l) => s + Math.round((Number(l.quantity) || 0) * (toMinor(l.price) || 0)), 0) ?? 0;
  const valid = !!form && !!form.supplierId && form.lines.length > 0 && form.lines.every((l) => l.stockItemId && Number(l.quantity) > 0 && toMinor(l.price) >= 0);
  return (
    <Drawer
      open={!!form}
      title={form?.id ? 'Edit purchase order' : 'New purchase order'}
      onClose={onClose}
      footer={
        <>
          <span className="muted">Total {formatMinor(total, 2)}</span>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={onSave}>
            Save draft
          </button>
        </>
      }
    >
      {form && (
        <>
          <ErrorBanner error={problem} />
          <FieldRow>
            <Field label="Supplier">
              <select aria-label="Supplier" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                <option value="">Choose…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Expected on">
              <input type="date" aria-label="Expected on" value={form.expectedOn} onChange={(e) => setForm({ ...form, expectedOn: e.target.value })} />
            </Field>
          </FieldRow>
          <Field label="Items" hint="Price is per stock unit." wide>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Quantity</th>
                  <th className="num">Price</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.lines.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <select
                        aria-label={`Item ${i + 1}`}
                        value={l.stockItemId}
                        onChange={(e) => {
                          const it = items.find((x) => x.id === e.target.value);
                          setLine(i, { stockItemId: e.target.value, price: l.price || asInput(it?.unitCostMinor ?? null) });
                        }}
                      >
                        <option value="">Choose…</option>
                        {items.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({it.unitCode})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">
                      <input aria-label={`Quantity ${i + 1}`} inputMode="decimal" size={6} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                    </td>
                    <td className="num">
                      <input aria-label={`Price ${i + 1}`} inputMode="decimal" size={8} value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />
                    </td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" aria-label="Remove line" onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ ...form, lines: [...form.lines, { stockItemId: '', quantity: '', price: '' }] })}>
              <Plus size={14} /> Add item
            </button>
          </Field>
          <Field label="Note" wide>
            <textarea aria-label="Note" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
        </>
      )}
    </Drawer>
  );
}

type Receiving = { order: PurchaseOrder; lines: Record<string, { quantity: string; price: string }>; note: string };

/** Purchase orders for the branch, with receiving. */
function OrdersPanel({
  tenantId,
  branchId,
  suppliers,
  items,
  money,
  initialForm,
  onError,
  onChanged,
}: {
  tenantId: string;
  branchId: string;
  suppliers: Supplier[];
  items: StockItem[];
  money: (m: number) => string;
  initialForm: OrderForm | null;
  onError: (e: string) => void;
  onChanged: () => void;
}) {
  const [orders, setOrders] = useState<PurchaseOrder[] | null>(null);
  const [form, setForm] = useState<OrderForm | null>(initialForm);
  const [receiving, setReceiving] = useState<Receiving | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    dfApi<PurchaseOrder[]>('get', `/branches/${branchId}/purchase-orders`, tenantId)
      .then(setOrders)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      after?.();
      load();
      onChanged();
    } catch (e) {
      setProblem(errText(e));
      onError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!form) return;
    const body = {
      supplierId: form.supplierId,
      expectedOn: form.expectedOn || null,
      note: form.note || null,
      lines: form.lines.map((l) => ({ stockItemId: l.stockItemId, quantity: Number(l.quantity), unitCostMinor: toMinor(l.price) })),
    };
    void run(() => (form.id ? dfApi('patch', `/purchase-orders/${form.id}`, tenantId, body) : dfApi('post', `/branches/${branchId}/purchase-orders`, tenantId, body)), () => setForm(null));
  };
  const receive = () => {
    if (!receiving) return;
    const lines = Object.entries(receiving.lines)
      .filter(([, v]) => Number(v.quantity) > 0)
      .map(([lineId, v]) => ({ lineId, quantity: Number(v.quantity), ...(v.price.trim() ? { unitCostMinor: toMinor(v.price) } : {}) }));
    void run(() => dfApi('post', `/purchase-orders/${receiving.order.id}/receive`, tenantId, { lines, note: receiving.note || null }), () => setReceiving(null));
  };
  const setReceiveLine = (r: Receiving, id: string, patch: Partial<{ quantity: string; price: string }>) =>
    setReceiving({ ...r, lines: { ...r.lines, [id]: { ...(r.lines[id] ?? { quantity: '', price: '' }), ...patch } } });
  const startReceive = (o: PurchaseOrder) =>
    setReceiving({ order: o, note: '', lines: Object.fromEntries(o.lines.map((l) => [l.id, { quantity: String(Math.max(0, +(l.quantity - l.received).toFixed(3))), price: '' }])) });
  const editForm = (o: PurchaseOrder): OrderForm => ({
    id: o.id,
    supplierId: o.supplierId,
    expectedOn: o.expectedOn ?? '',
    note: o.note ?? '',
    lines: o.lines.map((l) => ({ stockItemId: l.stockItemId, quantity: String(l.quantity), price: asInput(l.unitCostMinor) })),
  });

  return (
    <Panel
      title="Purchase orders"
      description="Draft an order, mark it sent when it goes to the supplier, then receive the goods: they go into this branch's stock and the item cost moves to the average price paid."
      actions={
        <button type="button" className="btn btn-primary btn-sm" disabled={!suppliers.length} onClick={() => setForm({ id: null, supplierId: '', expectedOn: '', note: '', lines: [{ stockItemId: '', quantity: '', price: '' }] })}>
          <Plus size={16} /> New order
        </button>
      }
      flush
    >
      {orders === null ? null : orders.length === 0 ? (
        <EmptyState icon={ShoppingCart} title="No purchase orders yet" text={suppliers.length ? 'Start one here, or from the Reorder tab.' : 'Add a supplier first.'} />
      ) : (
        <table className="ui-table" data-testid="purchase-orders">
          <thead>
            <tr>
              <th>Order</th>
              <th>Supplier</th>
              <th>Status</th>
              <th>Expected</th>
              <th className="num">Total</th>
              <th className="num">Received</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>
                  <strong>{o.number}</strong>
                  <div className="muted">{o.lines.length} items</div>
                </td>
                <td>{o.supplierName}</td>
                <td>
                  <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
                </td>
                <td>{o.expectedOn ?? '–'}</td>
                <td className="num">{money(o.totalMinor)}</td>
                <td className="num">{o.receivedValueMinor ? money(o.receivedValueMinor) : '–'}</td>
                <td className="num">
                  <RowMenu
                    items={[
                      ...(o.status === 'DRAFT'
                        ? [
                            { label: 'Edit', icon: Pencil, onClick: () => setForm(editForm(o)) },
                            { label: 'Mark as sent', icon: Truck, onClick: () => void run(() => dfApi('post', `/purchase-orders/${o.id}/send`, tenantId)) },
                          ]
                        : []),
                      ...(o.status === 'SENT' || o.status === 'PARTLY_RECEIVED' ? [{ label: 'Receive goods', icon: PackageCheck, onClick: () => startReceive(o) }] : []),
                      ...(o.status === 'PARTLY_RECEIVED'
                        ? [{ label: 'Close (rest not coming)', onClick: () => window.confirm(`Close ${o.number}? The rest will not be received.`) && void run(() => dfApi('post', `/purchase-orders/${o.id}/close`, tenantId, {})) }]
                        : []),
                      ...(o.status === 'DRAFT' || o.status === 'SENT'
                        ? [{ label: 'Cancel order', danger: true, onClick: () => window.confirm(`Cancel ${o.number}?`) && void run(() => dfApi('post', `/purchase-orders/${o.id}/cancel`, tenantId, {})) }]
                        : []),
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <OrderDrawer form={form} setForm={setForm} suppliers={suppliers} items={items} busy={busy} problem={problem} onSave={save} onClose={() => setForm(null)} />
      <Drawer
        open={!!receiving}
        title={receiving ? `Receive ${receiving.order.number}` : ''}
        onClose={() => setReceiving(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setReceiving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !receiving || !Object.values(receiving.lines).some((v) => Number(v.quantity) > 0)} onClick={receive}>
              Receive into stock
            </button>
          </>
        }
      >
        {receiving && (
          <>
            <ErrorBanner error={problem} />
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Still due</th>
                  <th className="num">Arrived</th>
                  <th className="num">Price if different</th>
                </tr>
              </thead>
              <tbody>
                {receiving.order.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.name}</td>
                    <td className="num">
                      {+(l.quantity - l.received).toFixed(3)} {l.unitCode}
                    </td>
                    <td className="num">
                      <input aria-label={`Arrived ${l.name}`} inputMode="decimal" size={6} value={receiving.lines[l.id]?.quantity ?? ''} onChange={(e) => setReceiveLine(receiving, l.id, { quantity: e.target.value })} />
                    </td>
                    <td className="num">
                      <input aria-label={`Price ${l.name}`} inputMode="decimal" size={8} placeholder={formatMinor(l.unitCostMinor, 2)} value={receiving.lines[l.id]?.price ?? ''} onChange={(e) => setReceiveLine(receiving, l.id, { price: e.target.value })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Field label="Delivery note or invoice number" wide>
              <input aria-label="Delivery note" maxLength={200} value={receiving.note} onChange={(e) => setReceiving({ ...receiving, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

type SupplierForm = { id: string | null; name: string; contactName: string; phone: string; email: string; address: string; taxNumber: string; terms: string; note: string };
type Paying = { supplier: Supplier; amount: string; paidOn: string; method: string; reference: string };

/** Suppliers with what is owed, and payments to them. */
function SuppliersPanel({ tenantId, suppliers, money, reload, onError }: { tenantId: string; suppliers: Supplier[]; money: (m: number) => string; reload: () => void; onError: (e: string) => void }) {
  const [form, setForm] = useState<SupplierForm | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      after();
      reload();
    } catch (e) {
      setProblem(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!form) return;
    const body = {
      name: form.name,
      contactName: form.contactName || null,
      phone: form.phone || null,
      email: form.email || null,
      address: form.address || null,
      taxNumber: form.taxNumber || null,
      paymentTermsDays: Number(form.terms) || 0,
      note: form.note || null,
    };
    void run(() => (form.id ? dfApi('patch', `/suppliers/${form.id}`, tenantId, body) : dfApi('post', '/suppliers', tenantId, body)), () => setForm(null));
  };
  const pay = () => {
    if (!paying) return;
    void run(
      () => dfApi('post', `/suppliers/${paying.supplier.id}/payments`, tenantId, { amountMinor: toMinor(paying.amount), paidOn: paying.paidOn, method: paying.method, reference: paying.reference || null }),
      () => setPaying(null),
    );
  };
  const remove = async (s: Supplier) => {
    if (!window.confirm(`Remove ${s.name}? Past orders and payments are kept.`)) return;
    try {
      await dfApi('delete', `/suppliers/${s.id}`, tenantId);
      reload();
    } catch (e) {
      onError(errText(e));
    }
  };
  const text = (f: SupplierForm, k: Exclude<keyof SupplierForm, 'id'>, label: string, max: number) => (
    <Field label={label}>
      <input aria-label={label} maxLength={max} value={f[k]} onChange={(e) => setForm({ ...f, [k]: e.target.value })} />
    </Field>
  );
  const owed = suppliers.reduce((s, x) => s + x.owedMinor, 0);
  const payAmount = paying ? toMinor(paying.amount) : NaN;

  return (
    <>
      <StatGrid>
        <StatCard label="Suppliers" value={suppliers.length} icon={Truck} />
        <StatCard label="Owed to suppliers" value={money(owed)} hint="Goods received less payments" icon={Wallet} tone={owed > 0 ? 'warning' : 'success'} />
      </StatGrid>
      <Panel
        title="Suppliers"
        actions={
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ id: null, name: '', contactName: '', phone: '', email: '', address: '', taxNumber: '', terms: '30', note: '' })}>
            <Plus size={16} /> Add supplier
          </button>
        }
        flush
      >
        {suppliers.length === 0 ? (
          <EmptyState icon={Truck} title="No suppliers yet" text="Add the people you buy ingredients and supplies from." />
        ) : (
          <table className="ui-table" data-testid="suppliers">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Contact</th>
                <th className="num">Terms</th>
                <th className="num">Received</th>
                <th className="num">Paid</th>
                <th className="num">Owed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.name}</strong>
                    {s.taxNumber && <div className="muted">Tax no. {s.taxNumber}</div>}
                  </td>
                  <td>{[s.contactName, s.phone, s.email].filter(Boolean).join(' · ') || '–'}</td>
                  <td className="num">{s.paymentTermsDays} days</td>
                  <td className="num">{money(s.receivedMinor)}</td>
                  <td className="num">{money(s.paidMinor)}</td>
                  <td className="num">
                    <strong>{money(s.owedMinor)}</strong>
                  </td>
                  <td className="num">
                    <RowMenu
                      items={[
                        { label: 'Record payment', icon: Wallet, onClick: () => setPaying({ supplier: s, amount: '', paidOn: dayKey(), method: 'BANK', reference: '' }) },
                        {
                          label: 'Edit',
                          icon: Pencil,
                          onClick: () =>
                            setForm({ id: s.id, name: s.name, contactName: s.contactName ?? '', phone: s.phone ?? '', email: s.email ?? '', address: s.address ?? '', taxNumber: s.taxNumber ?? '', terms: String(s.paymentTermsDays), note: s.note ?? '' }),
                        },
                        { label: 'Remove', danger: true, onClick: () => void remove(s) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Drawer
        open={!!form}
        title={form?.id ? 'Edit supplier' : 'New supplier'}
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !form?.name.trim()} onClick={save}>
              Save supplier
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            {text(form, 'name', 'Name', 120)}
            <FieldRow>
              {text(form, 'contactName', 'Contact person', 120)}
              {text(form, 'phone', 'Phone', 30)}
            </FieldRow>
            <FieldRow>
              {text(form, 'email', 'Email', 254)}
              {text(form, 'taxNumber', 'Tax number', 40)}
            </FieldRow>
            {text(form, 'address', 'Address', 300)}
            <Field label="Payment terms (days)">
              <input aria-label="Payment terms" inputMode="numeric" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value.replace(/\D/g, '') })} />
            </Field>
            {text(form, 'note', 'Note', 500)}
          </>
        )}
      </Drawer>
      <Drawer
        open={!!paying}
        title={paying ? `Payment to ${paying.supplier.name}` : ''}
        onClose={() => setPaying(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setPaying(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !Number.isFinite(payAmount) || payAmount === 0} onClick={pay}>
              Record payment
            </button>
          </>
        }
      >
        {paying && (
          <>
            <ErrorBanner error={problem} />
            <p className="muted">Owed now: {money(paying.supplier.owedMinor)}. Payments cannot be edited; to fix a mistake, record a minus amount.</p>
            <FieldRow>
              <Field label="Amount">
                <input aria-label="Amount" inputMode="decimal" value={paying.amount} onChange={(e) => setPaying({ ...paying, amount: e.target.value })} />
              </Field>
              <Field label="Paid on">
                <input type="date" aria-label="Paid on" value={paying.paidOn} onChange={(e) => setPaying({ ...paying, paidOn: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Method">
                <select aria-label="Method" value={paying.method} onChange={(e) => setPaying({ ...paying, method: e.target.value })}>
                  <option value="BANK">Bank transfer</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CARD">Card</option>
                  <option value="OTHER">Other</option>
                </select>
              </Field>
              <Field label="Reference">
                <input aria-label="Reference" maxLength={80} value={paying.reference} onChange={(e) => setPaying({ ...paying, reference: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </>
  );
}

/** Items under their reorder level, grouped by last supplier, each group one click from a draft order. */
function ReorderPanel({ tenantId, branchId, suppliers, onOrder, onError }: { tenantId: string; branchId: string; suppliers: Supplier[]; onOrder: (f: OrderForm) => void; onError: (e: string) => void }) {
  const [rows, setRows] = useState<Suggestion[] | null>(null);
  useEffect(() => {
    let live = true;
    dfApi<Suggestion[]>('get', `/branches/${branchId}/reorder-suggestions`, tenantId)
      .then((r) => live && setRows(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, onError]);
  const draft = (supplierId: string, list: Suggestion[]) =>
    onOrder({ id: null, supplierId, expectedOn: '', note: '', lines: list.map((s) => ({ stockItemId: s.stockItemId, quantity: String(s.suggested), price: asInput(s.unitCostMinor) })) });
  const groups = new Map<string, Suggestion[]>();
  for (const r of rows ?? []) groups.set(r.lastSupplierId ?? '', [...(groups.get(r.lastSupplierId ?? '') ?? []), r]);
  return (
    <Panel title="Running low" description="Items under their reorder level at this branch, counting what is already on order. The suggestion brings stock back to twice the reorder level." flush>
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Nothing to reorder" text="Set reorder levels on stock items to get suggestions here." />
      ) : (
        [...groups.entries()].map(([supplierId, list]) => (
          <div key={supplierId || 'none'}>
            <Toolbar>
              <strong>{suppliers.find((s) => s.id === supplierId)?.name ?? 'No supplier yet'}</strong>
              <button type="button" className="btn btn-outline btn-sm" disabled={!suppliers.length} onClick={() => draft(supplierId, list)}>
                <ShoppingCart size={14} /> Draft an order
              </button>
            </Toolbar>
            <table className="ui-table" data-testid="reorder">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">In stock</th>
                  <th className="num">Reorder at</th>
                  <th className="num">On order</th>
                  <th className="num">Suggested</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.stockItemId}>
                    <td>{s.name}</td>
                    <td className="num">
                      {s.level} {s.unitCode}
                    </td>
                    <td className="num">{s.reorderLevel}</td>
                    <td className="num">{s.onOrder || '–'}</td>
                    <td className="num">
                      <strong>{s.suggested}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))
      )}
    </Panel>
  );
}

function ReportPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: (m: number) => string; onError: (e: string) => void }) {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [report, setReport] = useState<PurchasesReport | null>(null);
  useEffect(() => {
    let live = true;
    dfApi<PurchasesReport>('get', `/reports/purchases?from=${dayKey(Number(days) - 1)}&to=${dayKey()}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => live && setReport(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, days, onError]);
  return (
    <Panel
      title="Purchases"
      description="Goods received, at the prices charged, by supplier."
      actions={
        <Tabs<'7' | '30' | '90'>
          items={[
            { id: '7', label: '7 days' },
            { id: '30', label: '30 days' },
            { id: '90', label: '90 days' },
          ]}
          value={days}
          onChange={setDays}
        />
      }
      flush
    >
      {report &&
        (report.bySupplier.length === 0 ? (
          <EmptyState icon={PackageCheck} title="Nothing received in this period" />
        ) : (
          <table className="ui-table" data-testid="purchases-report">
            <thead>
              <tr>
                <th>Supplier</th>
                <th className="num">Orders</th>
                <th className="num">Received</th>
              </tr>
            </thead>
            <tbody>
              {report.bySupplier.map((r) => (
                <tr key={r.supplierId}>
                  <td>{r.name}</td>
                  <td className="num">{r.orders}</td>
                  <td className="num">{money(r.receivedMinor)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>Total</strong>
                </td>
                <td />
                <td className="num">
                  <strong>{money(report.totalMinor)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        ))}
    </Panel>
  );
}

type Tab = 'orders' | 'reorder' | 'suppliers' | 'report';

/** Phase 3: suppliers, purchase orders, goods received and supplier balances. */
export const PurchasingPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('orders');
  const [error, setError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  /** A draft started from the Reorder tab; the orders panel opens with it. */
  const [seed, setSeed] = useState<{ n: number; form: OrderForm } | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);

  const loadSuppliers = useCallback(() => {
    if (!tenantId) return;
    dfApi<Supplier[]>('get', '/suppliers', tenantId)
      .then(setSuppliers)
      .catch(() => setSuppliers([]));
  }, [tenantId]);
  useEffect(loadSuppliers, [loadSuppliers]);
  useEffect(() => {
    if (!tenantId) return;
    dfApi<StockItem[]>('get', '/stock-items', tenantId)
      .then((r) => setItems(r.filter((i) => !i.archivedAt)))
      .catch(() => setItems([]));
  }, [tenantId]);

  return (
    <div className="ui-page">
      <PageHeader title="Purchasing" description="Suppliers, purchase orders and deliveries. Goods received go straight into stock." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'orders', label: 'Orders' },
          { id: 'reorder', label: 'Reorder' },
          { id: 'suppliers', label: 'Suppliers' },
          { id: 'report', label: 'Report' },
        ]}
        value={tab}
        onChange={(t) => {
          setSeed(null);
          setTab(t);
        }}
      />
      {tenantId && (
        <FeatureGate feature="purchasing.basic" name="Suppliers and purchasing">
          {(tab === 'orders' || tab === 'reorder') && !branchId && <EmptyState icon={ShoppingCart} title="Choose a branch" text="Purchase orders belong to a branch: pick one in the top bar." />}
          {tab === 'orders' && branchId && (
            <OrdersPanel
              key={seed?.n ?? 0}
              tenantId={tenantId}
              branchId={branchId}
              suppliers={suppliers}
              items={items}
              money={money}
              initialForm={seed?.form ?? null}
              onError={onError}
              onChanged={loadSuppliers}
            />
          )}
          {tab === 'reorder' && branchId && (
            <ReorderPanel
              tenantId={tenantId}
              branchId={branchId}
              suppliers={suppliers}
              onError={onError}
              onOrder={(form) => {
                setSeed((s) => ({ n: (s?.n ?? 0) + 1, form }));
                setTab('orders');
              }}
            />
          )}
          {tab === 'suppliers' && <SuppliersPanel tenantId={tenantId} suppliers={suppliers} money={money} reload={loadSuppliers} onError={onError} />}
          {tab === 'report' && <ReportPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
        </FeatureGate>
      )}
    </div>
  );
};
