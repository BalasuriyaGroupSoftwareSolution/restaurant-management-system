import { useEffect, useState, type ComponentType } from 'react';
import { Armchair, Bike, ChefHat, CreditCard, Minus, Plus, Printer, ReceiptText, Search, ShoppingBag, Trash2, UtensilsCrossed } from 'lucide-react';
import type { BranchMenu, BranchMenuProduct } from '@dineflow/shared-types';
import { formatMinor } from '@dineflow/tax-core';
import type { InvoiceOutcome, PayResult, StaffTile } from '../../shared/ipc-contract';
import { PayDialog } from './PayDialog';
import { Dialog, Notice, cn } from '../ui';
import type { Approval, NewOrderInput, OrderChannel, OrderResult, OrderSummary, PosOrder } from '../../shared/orders';

const CHANNEL_TEXT: Record<OrderChannel, string> = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' };
const CHANNEL_ICON: Record<OrderChannel, ComponentType<{ size?: number }>> = { DINE_IN: Armchair, TAKEAWAY: ShoppingBag, DELIVERY: Bike };
const btn = 'df-btn';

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
  const [search, setSearch] = useState('');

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

  if (!menu) return <p className="text-gray-600">The menu has not been downloaded yet.</p>;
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

  const query = search.trim().toLowerCase();
  const products = menu.products.filter((p) => (query ? p.name.toLowerCase().includes(query) : p.categoryId === current));
  const list = showPaid ? recent : open;

  return (
    <section className="flex min-h-[36rem] flex-1 gap-4">
      {/* Categories */}
      <nav className="df-card flex w-28 shrink-0 flex-col gap-2 overflow-y-auto p-2 xl:w-44 xl:p-3">
        <div className="px-2 pb-1 text-[11px] font-bold text-gray-400 uppercase">Categories</div>
        {menu.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategoryId(c.id);
              setSearch('');
            }}
            className={cn(
              'flex flex-col items-center gap-1 rounded-2xl px-2 py-3.5 text-center text-xs font-semibold transition',
              c.id === current && !query ? 'bg-ink text-white shadow-lg' : 'bg-gray-50 text-gray-600 hover:bg-gray-100',
            )}
          >
            <UtensilsCrossed size={22} />
            {c.name}
          </button>
        ))}
      </nav>

      {/* New order, open orders, menu */}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const).map((c) => {
            const Icon = CHANNEL_ICON[c];
            return (
              <button key={c} type="button" className="df-btn df-btn-dark" onClick={() => setNewOrder({ channel: c })}>
                <Icon size={18} />
                New {CHANNEL_TEXT[c].toLowerCase()}
              </button>
            );
          })}
          <div className="relative ml-auto min-w-48 flex-1">
            <Search size={18} className="absolute top-3 left-3 text-gray-400" />
            <input aria-label="Search menu" className="df-input pl-10" placeholder="Search food items…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        <div className="df-card flex flex-col gap-2 p-2 xl:flex-row xl:items-center">
          <div className="flex shrink-0 gap-1 self-start rounded-xl bg-gray-100 p-1">
            <button type="button" className={cn('h-9 rounded-lg px-3 text-sm font-semibold', !showPaid ? 'bg-white text-ink shadow' : 'text-gray-500')} onClick={() => setShowPaid(false)}>
              Open ({open.length})
            </button>
            <button type="button" className={cn('h-9 rounded-lg px-3 text-sm font-semibold', showPaid ? 'bg-white text-ink shadow' : 'text-gray-500')} onClick={() => setShowPaid(true)}>
              Paid
            </button>
          </div>
          <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
            {list.length === 0 && <span className="px-2 text-sm text-gray-400">{showPaid ? 'No paid orders yet.' : 'No open orders. Start one with the buttons above.'}</span>}
            {list.map((o) => (
              <button
                key={o.id}
                type="button"
                data-testid="open-order"
                className={cn('shrink-0 rounded-xl border px-3 py-1.5 text-left', order?.id === o.id ? 'border-ink bg-ink text-white' : 'border-gray-200 bg-white hover:bg-gray-50')}
                onClick={() => void window.dineflow.orders.get(o.id).then(setOrder)}
              >
                <div className="text-sm font-bold">{o.receiptNo}</div>
                <div className="text-xs opacity-75">
                  {CHANNEL_TEXT[o.channel]} {o.tableLabel ?? o.customerName ?? ''} · {money(o.totalMinor)}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid min-h-0 flex-1 auto-rows-max content-start gap-4 overflow-y-auto pb-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))' }}>
          {products.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid="menu-item"
              className="overflow-hidden rounded-2xl border border-gray-200/70 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg active:scale-95"
              onClick={() => addProduct(p)}
            >
              <div className="grid h-20 place-items-center bg-gradient-to-br from-amber-50 to-orange-100 text-4xl font-black text-gold/70">{p.name.slice(0, 1).toUpperCase()}</div>
              <div className="p-3">
                <div className="text-sm leading-tight font-semibold">{p.name}</div>
                {p.variants.length === 0 ? (
                  <div className="mt-1 font-bold text-gold">{money(p.priceMinor)}</div>
                ) : (
                  p.variants.map((v) => (
                    <div key={v.id} className="mt-0.5 text-xs font-semibold text-gold">
                      {v.name}: {money(v.priceMinor)}
                    </div>
                  ))
                )}
              </div>
            </button>
          ))}
          {products.length === 0 && <p className="text-gray-400">{query ? 'Nothing matches that search.' : 'No items in this category.'}</p>}
        </div>
      </div>

      {/* Current order */}
      <aside className="df-card flex w-[320px] shrink-0 flex-col overflow-hidden xl:w-[390px]">
        {!order ? (
          <div className="grid flex-1 place-items-center p-6 text-center text-gray-400">
            <div>
              <ReceiptText size={44} className="mx-auto mb-2" />
              Pick an open order or start a new one.
            </div>
          </div>
        ) : (
          <Cart order={order} money={money} apply={apply} onPay={() => setPaying(true)} />
        )}
        {message && (
          <div className="p-3 pt-0">
            <Notice tone="amber" alert>
              {message}
            </Notice>
          </div>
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
        <div className="df-dialog-backdrop" role="dialog" aria-label="Paid">
          <div className="df-dialog w-[26rem] text-center">
            <h2 className="text-2xl font-bold">Paid {paid.order.receiptNo}</h2>
            {paid.order.payments.some((p) => p.changeMinor > 0) && (
              <p className="text-3xl font-bold" data-testid="change">
                Change {money(paid.order.payments.reduce((s, p) => s + p.changeMinor, 0))}
              </p>
            )}
            {paid.invoice && <InvoiceStatus invoice={paid.invoice} />}
            {!paid.printed && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Not printed: {paid.printMessage}</p>}
            {paid.invoice?.documents
              .filter((d) => d.type !== 'CREDIT_NOTE')
              .map((d) => (
                <button key={d.id} type="button" className={`${btn} df-btn-light`} onClick={() => void window.dineflow.payments.printDocument(d.id).then((r) => !r.ok && setMessage(r.message))}>
                  Print {d.documentNumber} again
                </button>
              ))}
            <button type="button" className={`${btn} df-btn-light`} onClick={() => void window.dineflow.payments.printReceipt(paid.order.id).then((r) => !r.ok && setMessage(r.message))}>
              Print receipt again
            </button>
            <button type="button" className={`${btn} df-btn-primary`} onClick={() => setPaid(null)}>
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
      <div className="space-y-1 border-b p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold" data-testid="cart-receipt">
            {order.receiptNo}
          </h2>
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600">{order.status.replaceAll('_', ' ').toLowerCase()}</span>
        </div>
        <div className="text-sm text-gray-500">
          {CHANNEL_TEXT[order.channel]} {order.tableLabel ? `· Table ${order.tableLabel}` : ''} {order.customerName ?? ''}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto px-4" data-testid="cart-lines">
        {order.lines.map((l) => (
          <li key={l.id} className={cn('border-b border-gray-100 py-3', l.voidedAt && 'text-gray-400 line-through')}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-semibold">
                {l.quantity} × {l.name}
                {l.variantName ? ` (${l.variantName})` : ''}
                {l.sentAt && !l.voidedAt && <span className="ml-1 text-[10px] font-bold text-emerald-600">✓ SENT</span>}
              </span>
              <span className="text-sm font-bold">{money(l.totalMinor)}</span>
            </div>
            {l.modifiers.length > 0 && <div className="text-xs text-gray-500">+ {l.modifiers.map((m) => m.name).join(', ')}</div>}
            {l.note && <div className="text-xs text-gray-500 italic">{l.note}</div>}
            {!l.voidedAt && editable && (
              <div className="mt-1.5 flex items-center gap-1.5">
                {!l.sentAt && (
                  <>
                    <button type="button" className="grid h-8 w-8 place-items-center rounded-lg bg-gray-100 active:scale-90 disabled:opacity-40" aria-label={`Less ${l.name}`} disabled={l.quantity <= 1} onClick={() => void apply('Change quantity', () => o.updateLine(order.id, l.id, { quantity: l.quantity - 1 }))}>
                      <Minus size={14} />
                    </button>
                    <span className="w-6 text-center font-bold">{l.quantity}</span>
                    <button type="button" className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white active:scale-90" aria-label={`More ${l.name}`} onClick={() => void apply('Change quantity', () => o.updateLine(order.id, l.id, { quantity: l.quantity + 1 }))}>
                      <Plus size={14} />
                    </button>
                  </>
                )}
                <button type="button" className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50" onClick={() => void apply('Void item', (a) => o.voidLine(order.id, l.id, reason || 'Removed', a))}>
                  <Trash2 size={14} />
                  Void
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="space-y-2 border-t bg-gray-50 p-4 text-sm">
        <dl className="grid grid-cols-2 gap-1">
          {order.discountMinor > 0 && (
            <>
              <dt className="text-gray-500">Discount</dt>
              <dd className="text-right text-red-600">−{money(order.discountMinor)}</dd>
            </>
          )}
          <dt className="text-xl font-bold">Total</dt>
          <dd className="text-right text-xl font-bold" data-testid="cart-total">
            {money(order.totalMinor)}
          </dd>
          <dt className="text-xs text-gray-500">Includes tax</dt>
          <dd className="text-right text-xs text-gray-500">{money(order.taxMinor)}</dd>
        </dl>
        {order.payments.length > 0 && (
          <ul className="rounded-xl bg-white p-2" data-testid="payments">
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
          <button type="button" className={`${btn} w-full bg-amber-100 text-amber-900`} onClick={() => void apply('Check card payment', () => window.dineflow.payments.checkCard(order.id))}>
            Card payment waiting: check again
          </button>
        )}
        {(order.status === 'PAID' || order.status === 'REFUNDED') && (
          <>
            <div className="flex gap-2">
              <button type="button" className={`${btn} df-btn-light flex-1`} onClick={() => void window.dineflow.payments.printReceipt(order.id)}>
                <Printer size={18} />
                Reprint receipt
              </button>
              {order.status === 'PAID' && (
                <button type="button" className={`${btn} df-btn-danger`} onClick={() => void apply('Refund', (a) => window.dineflow.payments.refund(order.id, reason || 'Refund', a))}>
                  Refund
                </button>
              )}
            </div>
            <input aria-label="Reason" className="df-input" placeholder="Reason for refund" value={reason} onChange={(e) => setReason(e.target.value)} />
          </>
        )}
        {editable && (
          <>
            <div className="flex gap-2">
              <input aria-label="Discount percent" className="df-input w-24" inputMode="decimal" placeholder="%" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              <button
                type="button"
                className={`${btn} df-btn-light h-11 flex-1`}
                onClick={() => {
                  const pct = Number(discount);
                  const d = discount.trim() === '' || pct === 0 ? null : ({ type: 'PERCENT', basisPoints: Math.round(pct * 100) } as const);
                  void apply('Discount', (a) => o.setOrderDiscount(order.id, d, a));
                }}
              >
                Apply discount
              </button>
            </div>
            <input aria-label="Reason" className="df-input" placeholder="Reason for void" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`${btn} bg-orange-500 text-white hover:bg-orange-600`} onClick={() => void apply('Send to kitchen', () => o.sendToKitchen(order.id))}>
                <ChefHat size={18} />
                Send to kitchen
              </button>
              <button type="button" className={`${btn} df-btn-danger`} onClick={() => void apply('Void order', (a) => o.voidOrder(order.id, reason || 'Cancelled', a))}>
                Void order
              </button>
            </div>
            <button type="button" className={`${btn} df-btn-primary h-14 w-full text-base`} disabled={order.lines.every((l) => l.voidedAt)} onClick={onPay}>
              <CreditCard size={20} />
              Pay
            </button>
          </>
        )}
      </div>
    </>
  );
}

function NewOrderDialog({ input, onSave, onCancel }: { input: NewOrderInput; onSave: (i: NewOrderInput) => void; onCancel: () => void }) {
  const [v, setV] = useState(input);
  const field = (key: keyof NewOrderInput, label: string) => (
    <label className="df-label">
      {label}
      <input className="df-input" value={(v[key] as string | null | undefined) ?? ''} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  return (
    <Dialog title={`New ${CHANNEL_TEXT[v.channel].toLowerCase()} order`}>
      {v.channel === 'DINE_IN' && (
        <>
          {field('tableLabel', 'Table')}
          <label className="df-label">
            Guests
            <input className="df-input" inputMode="numeric" value={v.guests ?? ''} onChange={(e) => setV({ ...v, guests: e.target.value ? Number(e.target.value) : null })} />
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
        <button type="button" className={`${btn} flex-1 df-btn-primary`} onClick={() => onSave(v)}>
          Start order
        </button>
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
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
            <button key={v.id} type="button" className={`${btn} ${v.id === variantId ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setVariantId(v.id)}>
              {v.name} {money(v.priceMinor)}
            </button>
          ))}
        </div>
      )}
      {groups.map((g) => (
        <fieldset key={g.id}>
          <legend className="font-bold">
            {g.name} <span className="text-sm font-normal text-gray-500">(choose {g.minSelect}–{g.maxSelect})</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {g.modifiers.map((m) => (
              <button key={m.id} type="button" className={`df-btn h-10 ${chosen.includes(m.id) ? 'df-btn-primary' : 'df-btn-light'}`} onClick={() => toggle(m.id)}>
                {m.name} {m.priceMinor ? `+${money(m.priceMinor)}` : ''}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex gap-2">
        <button type="button" className={`${btn} flex-1 df-btn-primary`} onClick={() => onAdd(variantId, chosen)}>
          Add
        </button>
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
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
          <button key={s.id} type="button" className={`df-btn h-10 ${s.id === staffId ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setStaffId(s.id)}>
            {s.displayName} ({s.role.toLowerCase()})
          </button>
        ))}
      </div>
      <input aria-label="Approver PIN" type="password" inputMode="numeric" className="df-input" value={pin} onChange={(e) => setPin(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" disabled={!staffId || pin.length < 4} className={`${btn} flex-1 df-btn-dark disabled:opacity-40`} onClick={() => staffId && onApprove({ staffId, pin })}>
          Approve
        </button>
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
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
      <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="invoice-status">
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
    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="invoice-status">
      {text}
    </p>
  );
}
