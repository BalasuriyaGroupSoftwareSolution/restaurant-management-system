import { useEffect, useState } from 'react';
import type { BranchMenu, BranchMenuProduct } from '@dineflow/shared-types';
import { formatMinor } from '@dineflow/tax-core';
import type { InvoiceOutcome, PayResult, StaffTile } from '../../shared/ipc-contract';
import { PayDialog } from './PayDialog';
import type { Approval, NewOrderInput, OrderChannel, OrderResult, OrderSummary, PosOrder } from '../../shared/orders';

const CHANNEL_TEXT: Record<OrderChannel, string> = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' };
const btn = 'rounded-lg px-4 py-3 font-bold';

/** An action that may need a manager's PIN. It is retried with the approval once given. */
type Pending = { title: string; run: (approval?: Approval) => Promise<OrderResult> };

/**
 * Stage 6 order screen. Every change goes to the main process, which saves it
 * (with its outbox entry) before answering, so what is on screen is always what is on disk.
 */
export function OrderScreen({ menuVersion, online, cardProvider }: { menuVersion: string | null; online: boolean; cardProvider: boolean }) {
  const [menu, setMenu] = useState<BranchMenu | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [open, setOpen] = useState<OrderSummary[]>([]);
  const [order, setOrder] = useState<PosOrder | null>(null);
  const [newOrder, setNewOrder] = useState<NewOrderInput | null>(null);
  const [picking, setPicking] = useState<BranchMenuProduct | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState<Extract<PayResult, { ok: true }> | null>(null);
  const [showPaid, setShowPaid] = useState(false);
  const [recent, setRecent] = useState<OrderSummary[]>([]);

  useEffect(() => {
    let live = true;
    void window.dineflow.getMenu().then((m) => live && setMenu(m));
    return () => {
      live = false;
    };
  }, [menuVersion]);

  useEffect(() => {
    let live = true;
    void window.dineflow.orders.listOpen().then((rows) => live && setOpen(rows));
    void window.dineflow.payments.listRecent().then((rows) => live && setRecent(rows));
    return () => {
      live = false;
    };
  }, [tick]);

  if (!menu) return <p className="text-slate-600">The menu has not been downloaded yet.</p>;
  const money = (minor: number) => `${menu.currencyCode} ${formatMinor(minor, 2)}`;
  const current = categoryId ?? menu.categories[0]?.id ?? null;

  const apply = async (title: string, run: (approval?: Approval) => Promise<OrderResult>, approval?: Approval) => {
    const result = await run(approval);
    if (result.ok) {
      setOrder(result.order);
      setPending(null);
      setMessage(result.notice ?? null);
      setTick((t) => t + 1);
    } else if (result.needsApproval && !approval) {
      setPending({ title, run });
      setMessage(result.message);
    } else {
      setMessage(result.message);
    }
  };

  const addProduct = (p: BranchMenuProduct) => {
    if (!order) return setMessage('Start an order first.');
    if (p.variants.length > 0 || p.modifierGroupIds.length > 0) return setPicking(p);
    void apply('Add item', () => window.dineflow.orders.addLine(order.id, { productId: p.id, quantity: 1 }));
  };

  return (
    <section className="flex min-h-[36rem] flex-1 gap-4">
      {/* Open orders */}
      <aside className="flex w-56 flex-col gap-2 overflow-y-auto">
        {(['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const).map((c) => (
          <button key={c} type="button" className={`${btn} bg-emerald-700 text-white`} onClick={() => setNewOrder({ channel: c })}>
            New {CHANNEL_TEXT[c].toLowerCase()}
          </button>
        ))}
        <div className="mt-2 flex gap-1">
          <button type="button" className={`flex-1 rounded px-2 py-1 font-bold ${!showPaid ? 'bg-slate-900 text-white' : 'bg-white'}`} onClick={() => setShowPaid(false)}>
            Open ({open.length})
          </button>
          <button type="button" className={`flex-1 rounded px-2 py-1 font-bold ${showPaid ? 'bg-slate-900 text-white' : 'bg-white'}`} onClick={() => setShowPaid(true)}>
            Paid
          </button>
        </div>
        {(showPaid ? recent : open).map((o) => (
          <button
            key={o.id}
            type="button"
            data-testid="open-order"
            className={`rounded-lg p-3 text-left shadow ${order?.id === o.id ? 'bg-slate-900 text-white' : 'bg-white'}`}
            onClick={() => void window.dineflow.orders.get(o.id).then(setOrder)}
          >
            <div className="font-bold">{o.receiptNo}</div>
            <div className="text-sm">
              {CHANNEL_TEXT[o.channel]} {o.tableLabel ?? o.customerName ?? ''} · {money(o.totalMinor)}
            </div>
          </button>
        ))}
      </aside>

      {/* Menu */}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <nav className="flex flex-wrap gap-2">
          {menu.categories.map((c) => (
            <button key={c.id} type="button" onClick={() => setCategoryId(c.id)} className={`${btn} ${c.id === current ? 'bg-slate-900 text-white' : 'bg-white shadow'}`}>
              {c.name}
            </button>
          ))}
        </nav>
        <div className="grid auto-rows-min grid-cols-3 gap-3 overflow-y-auto">
          {menu.products
            .filter((p) => p.categoryId === current)
            .map((p) => (
              <button key={p.id} type="button" data-testid="menu-item" className="rounded-xl bg-white p-4 text-left shadow" onClick={() => addProduct(p)}>
                <div className="font-bold">{p.name}</div>
                {p.variants.length === 0 ? (
                  <div className="text-emerald-700">{money(p.priceMinor)}</div>
                ) : (
                  p.variants.map((v) => (
                    <div key={v.id} className="text-sm text-emerald-700">
                      {v.name}: {money(v.priceMinor)}
                    </div>
                  ))
                )}
              </button>
            ))}
        </div>
      </div>

      {/* Cart */}
      <aside className="flex w-96 flex-col gap-2 overflow-y-auto rounded-xl bg-white p-4 shadow">
        {!order ? (
          <p className="text-slate-600">Pick an open order or start a new one.</p>
        ) : (
          <Cart order={order} money={money} apply={apply} onPay={() => setPaying(true)} />
        )}
        {message && (
          <p role="alert" className="rounded bg-amber-50 p-2 text-amber-900">
            {message}
          </p>
        )}
      </aside>

      {newOrder && (
        <NewOrderDialog
          input={newOrder}
          onCancel={() => setNewOrder(null)}
          onSave={(input) => {
            setNewOrder(null);
            void apply('New order', () => window.dineflow.orders.create(input));
          }}
        />
      )}
      {picking && order && (
        <PickDialog
          product={picking}
          menu={menu}
          money={money}
          onCancel={() => setPicking(null)}
          onAdd={(variantId, modifierIds) => {
            setPicking(null);
            void apply('Add item', () => window.dineflow.orders.addLine(order.id, { productId: picking.id, variantId, modifierIds, quantity: 1 }));
          }}
        />
      )}
      {paying && order && (
        <PayDialog
          order={order}
          online={online}
          cardProvider={cardProvider}
          money={money}
          onClose={() => {
            setPaying(false);
            void window.dineflow.orders.get(order.id).then(setOrder);
            setTick((t) => t + 1);
          }}
          onDone={(result) => {
            setPaying(false);
            setTick((t) => t + 1);
            if (result.order.status === 'PAID') {
              setPaid(result);
              setOrder(null);
            } else setOrder(result.order);
          }}
        />
      )}
      {paid && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/40" role="dialog" aria-label="Paid">
          <div className="flex w-[26rem] flex-col gap-3 rounded-xl bg-white p-6 text-center">
            <h2 className="text-2xl font-bold">Paid {paid.order.receiptNo}</h2>
            {paid.order.payments.some((p) => p.changeMinor > 0) && (
              <p className="text-3xl font-bold" data-testid="change">
                Change {money(paid.order.payments.reduce((s, p) => s + p.changeMinor, 0))}
              </p>
            )}
            {paid.invoice && <InvoiceStatus invoice={paid.invoice} />}
            {!paid.printed && <p className="rounded bg-amber-50 p-2 text-amber-900">Not printed: {paid.printMessage}</p>}
            {paid.invoice?.documents
              .filter((d) => d.type !== 'CREDIT_NOTE')
              .map((d) => (
                <button key={d.id} type="button" className={`${btn} bg-slate-100`} onClick={() => void window.dineflow.payments.printDocument(d.id).then((r) => !r.ok && setMessage(r.message))}>
                  Print {d.documentNumber} again
                </button>
              ))}
            <button type="button" className={`${btn} bg-slate-100`} onClick={() => void window.dineflow.payments.printReceipt(paid.order.id).then((r) => !r.ok && setMessage(r.message))}>
              Print receipt again
            </button>
            <button type="button" className={`${btn} bg-emerald-700 text-white`} onClick={() => setPaid(null)}>
              Next order
            </button>
          </div>
        </div>
      )}
      {pending && (
        <ApprovalDialog
          title={pending.title}
          onCancel={() => setPending(null)}
          onApprove={(approval) => void apply(pending.title, pending.run, approval)}
        />
      )}
    </section>
  );
}

function Cart({
  order,
  money,
  apply,
  onPay,
}: {
  order: PosOrder;
  money: (n: number) => string;
  apply: (title: string, run: (a?: Approval) => Promise<OrderResult>) => Promise<void>;
  onPay: () => void;
}) {
  const [discount, setDiscount] = useState('');
  const [reason, setReason] = useState('');
  const o = window.dineflow.orders;
  const editable = order.status === 'OPEN' || order.status === 'SENT_TO_KITCHEN';
  return (
    <>
      <div className="flex items-baseline justify-between">
        <h2 className="text-xl font-bold" data-testid="cart-receipt">
          {order.receiptNo}
        </h2>
        <span className="text-sm">
          {CHANNEL_TEXT[order.channel]} {order.tableLabel ? `· Table ${order.tableLabel}` : ''} {order.customerName ?? ''} · {order.status.replaceAll('_', ' ').toLowerCase()}
        </span>
      </div>
      <ul className="flex-1 divide-y overflow-y-auto" data-testid="cart-lines">
        {order.lines.map((l) => (
          <li key={l.id} className={`py-2 ${l.voidedAt ? 'text-slate-400 line-through' : ''}`}>
            <div className="flex justify-between gap-2">
              <span>
                {l.quantity} × {l.name}
                {l.variantName ? ` (${l.variantName})` : ''}
              </span>
              <span>{money(l.totalMinor)}</span>
            </div>
            {l.modifiers.length > 0 && <div className="text-sm text-slate-600">+ {l.modifiers.map((m) => m.name).join(', ')}</div>}
            {l.note && <div className="text-sm italic text-slate-600">{l.note}</div>}
            {!l.voidedAt && editable && (
              <div className="mt-1 flex gap-1 text-sm">
                {!l.sentAt && (
                  <>
                    <button type="button" className="rounded bg-slate-100 px-3 py-1" aria-label={`Less ${l.name}`} disabled={l.quantity <= 1} onClick={() => void apply('Change quantity', () => o.updateLine(order.id, l.id, { quantity: l.quantity - 1 }))}>
                      −
                    </button>
                    <button type="button" className="rounded bg-slate-100 px-3 py-1" aria-label={`More ${l.name}`} onClick={() => void apply('Change quantity', () => o.updateLine(order.id, l.id, { quantity: l.quantity + 1 }))}>
                      +
                    </button>
                  </>
                )}
                <button type="button" className="ml-auto rounded bg-red-50 px-3 py-1 text-red-700" onClick={() => void apply('Void item', (a) => o.voidLine(order.id, l.id, reason || 'Removed', a))}>
                  Void
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-1 border-t pt-2">
        {order.discountMinor > 0 && (
          <>
            <dt>Discount</dt>
            <dd className="text-right">−{money(order.discountMinor)}</dd>
          </>
        )}
        <dt className="text-lg font-bold">Total</dt>
        <dd className="text-right text-lg font-bold" data-testid="cart-total">
          {money(order.totalMinor)}
        </dd>
        <dt className="text-sm text-slate-500">Includes tax</dt>
        <dd className="text-right text-sm text-slate-500">{money(order.taxMinor)}</dd>
      </dl>
      {order.payments.length > 0 && (
        <ul className="text-sm" data-testid="payments">
          {order.payments.map((p) => (
            <li key={p.id} className="flex justify-between">
              <span>
                {p.method === 'CASH' ? 'Cash' : p.method === 'CARD_TERMINAL' ? 'Card machine' : 'Card'} {p.status !== 'APPROVED' ? `(${p.status.toLowerCase()})` : ''}
              </span>
              <span>{money(p.amountMinor)}</span>
            </li>
          ))}
        </ul>
      )}
      {order.payments.some((p) => p.status === 'PENDING') && (
        <button type="button" className={`${btn} bg-amber-100`} onClick={() => void apply('Check card payment', () => window.dineflow.payments.checkCard(order.id))}>
          Card payment waiting: check again
        </button>
      )}
      {(order.status === 'PAID' || order.status === 'REFUNDED') && (
        <div className="flex gap-2">
          <button type="button" className={`${btn} flex-1 bg-slate-100`} onClick={() => void window.dineflow.payments.printReceipt(order.id)}>
            Reprint receipt
          </button>
          {order.status === 'PAID' && (
            <button type="button" className={`${btn} bg-red-50 text-red-700`} onClick={() => void apply('Refund', (a) => window.dineflow.payments.refund(order.id, reason || 'Refund', a))}>
              Refund
            </button>
          )}
        </div>
      )}
      {(order.status === 'PAID' || order.status === 'REFUNDED') && (
        <input aria-label="Reason" className="rounded border p-2" placeholder="Reason for refund" value={reason} onChange={(e) => setReason(e.target.value)} />
      )}
      {editable && (
        <>
          <button type="button" className={`${btn} bg-emerald-700 text-white`} disabled={order.lines.every((l) => l.voidedAt)} onClick={onPay}>
            Pay
          </button>
          <div className="flex gap-2">
            <input aria-label="Discount percent" className="w-24 rounded border p-2" inputMode="decimal" placeholder="%" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            <button
              type="button"
              className="rounded bg-slate-100 px-3"
              onClick={() => {
                const pct = Number(discount);
                const d = discount.trim() === '' || pct === 0 ? null : ({ type: 'PERCENT', basisPoints: Math.round(pct * 100) } as const);
                void apply('Discount', (a) => o.setOrderDiscount(order.id, d, a));
              }}
            >
              Apply discount
            </button>
          </div>
          <input aria-label="Reason" className="rounded border p-2" placeholder="Reason for void" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className={`${btn} flex-1 bg-slate-900 text-white`} onClick={() => void apply('Send to kitchen', () => o.sendToKitchen(order.id))}>
              Send to kitchen
            </button>
            <button type="button" className={`${btn} bg-red-50 text-red-700`} onClick={() => void apply('Void order', (a) => o.voidOrder(order.id, reason || 'Cancelled', a))}>
              Void order
            </button>
          </div>
        </>
      )}
    </>
  );
}

function Dialog({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/40" role="dialog" aria-label={title}>
      <div className="flex w-[28rem] flex-col gap-3 rounded-xl bg-white p-6">
        <h2 className="text-xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function NewOrderDialog({ input, onSave, onCancel }: { input: NewOrderInput; onSave: (i: NewOrderInput) => void; onCancel: () => void }) {
  const [v, setV] = useState(input);
  const field = (key: keyof NewOrderInput, label: string) => (
    <label className="flex flex-col text-sm">
      {label}
      <input className="rounded border p-2 text-base" value={(v[key] as string | null | undefined) ?? ''} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  return (
    <Dialog title={`New ${CHANNEL_TEXT[v.channel].toLowerCase()} order`}>
      {v.channel === 'DINE_IN' && (
        <>
          {field('tableLabel', 'Table')}
          <label className="flex flex-col text-sm">
            Guests
            <input className="rounded border p-2 text-base" inputMode="numeric" value={v.guests ?? ''} onChange={(e) => setV({ ...v, guests: e.target.value ? Number(e.target.value) : null })} />
          </label>
        </>
      )}
      {v.channel !== 'DINE_IN' && field('customerName', 'Customer name')}
      {v.channel === 'DELIVERY' && (
        <>
          {field('customerPhone', 'Phone')}
          {field('deliveryAddress', 'Delivery address')}
        </>
      )}
      {field('note', 'Note')}
      <div className="flex gap-2">
        <button type="button" className={`${btn} flex-1 bg-emerald-700 text-white`} onClick={() => onSave(v)}>
          Start order
        </button>
        <button type="button" className={`${btn} bg-slate-100`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function PickDialog({
  product,
  menu,
  money,
  onAdd,
  onCancel,
}: {
  product: BranchMenuProduct;
  menu: BranchMenu;
  money: (n: number) => string;
  onAdd: (variantId: string | null, modifierIds: string[]) => void;
  onCancel: () => void;
}) {
  const [variantId, setVariantId] = useState<string | null>(product.variants[0]?.id ?? null);
  const [chosen, setChosen] = useState<string[]>([]);
  const groups = menu.modifierGroups.filter((g) => product.modifierGroupIds.includes(g.id));
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <Dialog title={product.name}>
      {product.variants.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {product.variants.map((v) => (
            <button key={v.id} type="button" className={`${btn} ${v.id === variantId ? 'bg-slate-900 text-white' : 'bg-slate-100'}`} onClick={() => setVariantId(v.id)}>
              {v.name} {money(v.priceMinor)}
            </button>
          ))}
        </div>
      )}
      {groups.map((g) => (
        <fieldset key={g.id}>
          <legend className="font-bold">
            {g.name} <span className="text-sm font-normal text-slate-500">(choose {g.minSelect}–{g.maxSelect})</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {g.modifiers.map((m) => (
              <button key={m.id} type="button" className={`rounded px-3 py-2 ${chosen.includes(m.id) ? 'bg-emerald-700 text-white' : 'bg-slate-100'}`} onClick={() => toggle(m.id)}>
                {m.name} {m.priceMinor ? `+${money(m.priceMinor)}` : ''}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex gap-2">
        <button type="button" className={`${btn} flex-1 bg-emerald-700 text-white`} onClick={() => onAdd(variantId, chosen)}>
          Add
        </button>
        <button type="button" className={`${btn} bg-slate-100`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/** A manager (or anyone allowed) enters their PIN; the cashier stays signed in. */
function ApprovalDialog({ title, onApprove, onCancel }: { title: string; onApprove: (a: Approval) => void; onCancel: () => void }) {
  const [staff, setStaff] = useState<StaffTile[]>([]);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  useEffect(() => {
    let live = true;
    void window.dineflow.listStaff().then((s) => live && setStaff(s));
    return () => {
      live = false;
    };
  }, []);
  return (
    <Dialog title={`Approval needed: ${title}`}>
      <div className="flex flex-wrap gap-2">
        {staff.map((s) => (
          <button key={s.id} type="button" className={`rounded px-3 py-2 ${s.id === staffId ? 'bg-slate-900 text-white' : 'bg-slate-100'}`} onClick={() => setStaffId(s.id)}>
            {s.displayName} ({s.role.toLowerCase()})
          </button>
        ))}
      </div>
      <input aria-label="Approver PIN" type="password" inputMode="numeric" className="rounded border p-2" value={pin} onChange={(e) => setPin(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" disabled={!staffId || pin.length < 4} className={`${btn} flex-1 bg-slate-900 text-white disabled:opacity-40`} onClick={() => staffId && onApprove({ staffId, pin })}>
          Approve
        </button>
        <button type="button" className={`${btn} bg-slate-100`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/** What happened to the customer's invoice request when the sale was paid (Stage 10). */
function InvoiceStatus({ invoice }: { invoice: InvoiceOutcome }) {
  const doc = invoice.documents.find((d) => d.type !== 'CREDIT_NOTE');
  if (doc) {
    return (
      <p className="rounded bg-emerald-50 p-2 text-emerald-900" data-testid="invoice-status">
        {doc.type === 'TAX_INVOICE' ? 'Tax invoice' : 'Invoice'} {doc.documentNumber} issued by DineFlow Cloud
      </p>
    );
  }
  const text =
    invoice.status === 'BLOCKED'
      ? `Invoice not issued: ${invoice.problem}. A manager can fix it in the dashboard.`
      : invoice.status === 'CANCELLED'
        ? 'Invoice request cancelled.'
        : 'Tax invoice to follow: DineFlow Cloud issues it when this sale reaches it. The receipt says so.';
  return (
    <p className="rounded bg-amber-50 p-2 text-amber-900" data-testid="invoice-status">
      {text}
    </p>
  );
}
