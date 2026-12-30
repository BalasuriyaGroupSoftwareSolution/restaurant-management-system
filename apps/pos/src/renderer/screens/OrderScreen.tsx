import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Armchair, Bike, ChefHat, CreditCard, Gift, LayoutGrid, Minus, Pencil, Plus, Printer, ReceiptText, Search, ShoppingBag, Split, Merge, Trash2, UserRound, X } from 'lucide-react';
import { PromotionsPanel } from './PromotionsPanel';
import { LoyaltyPanel } from './LoyaltyPanel';
import { findVariant, type BranchMenu, type BranchMenuProduct, type BranchMenuVariant, type CustomerRecord, type TillFloorPlan, type TillReservation } from '@dineflow/shared-types';
import { TablesView } from './TablesView';
import { formatMinor } from '@dineflow/tax-core';
import type { InvoiceOutcome, PayResult, StaffTile } from '../../shared/ipc-contract';
import { PayDialog } from './PayDialog';
import { CustomerDialog } from './CustomerDialog';
import { JoinBillDialog, SplitBillDialog } from './BillDialogs';
import { Dialog, Notice, cn } from '../ui';
import { matchProducts, parseQuickEntry } from '../quick-entry';
import { popularProducts, recordSale } from '../popularity';
import { ALL_ITEMS, CategoryRail, POPULAR, ProductTile, categoryColours } from './MenuTiles';
import type { Approval, NewOrderInput, OrderChannel, OrderResult, OrderSummary, PosOrder } from '../../shared/orders';

const CHANNEL_TEXT: Record<OrderChannel, string> = {
  DINE_IN: 'Dine in',
  TAKEAWAY: 'Takeaway',
  DELIVERY: 'Delivery',
};
const CHANNEL_ICON: Record<OrderChannel, ComponentType<{ size?: number }>> = {
  DINE_IN: Armchair,
  TAKEAWAY: ShoppingBag,
  DELIVERY: Bike,
};
const btn = 'df-btn';
/** Shown for an order with no customer name or table: most sales are walk-ins. */
const WALK_IN = 'Walk-in';
/** The till remembers the last order type it was set to (Takeaway, Dine in or Delivery). */
const MODE_KEY = 'dineflow.till.mode';

/** An action that may need a manager's PIN. It is retried with the approval once given. */
type Pending = {
  title: string;
  run: (approval?: Approval) => Promise<OrderResult>;
};
/** The details dialog, either for the order on screen or for a new delivery order (orderId null). */
type Details = {
  input: NewOrderInput;
  orderId: string | null;
  then?: (order: PosOrder) => void;
};

const isEditable = (o: PosOrder | null): o is PosOrder => !!o && (o.status === 'OPEN' || o.status === 'SENT_TO_KITCHEN');
const detailsOf = (o: PosOrder): NewOrderInput => ({
  channel: o.channel,
  tableLabel: o.tableLabel,
  guests: o.guests,
  customerName: o.customerName,
  customerPhone: o.customerPhone,
  customerId: o.customerId ?? null,
  deliveryAddress: o.deliveryAddress,
  note: o.note,
});
/** "Table 4", the customer's name, or "Walk-in". */
export const orderWho = (o: { tableLabel: string | null; customerName: string | null }) => [o.tableLabel ? `Table ${o.tableLabel}` : null, o.customerName].filter(Boolean).join(' · ') || WALK_IN;

/**
 * The till's selling screen. Built for continuous selling: there is no
 * "start order" step. Tapping an item (or typing it in the quick entry box)
 * starts a walk-in order of the chosen type if none is on screen. After Pay
 * or Send to kitchen the screen clears for the next customer, and unpaid
 * orders wait in the queue strip until someone taps them.
 *
 * Every change goes to the main process, which saves it (with its outbox
 * entry) before answering, so what is on screen is always what is on disk.
 */
export function OrderScreen({ menuVersion, online, cardProvider, ordersTaken = 0 }: {
  menuVersion: string | null;
  online: boolean;
  cardProvider: boolean;
  /** Goes up when an online, kiosk or waiter order is taken, so the open orders list shows it at once. */
  ordersTaken?: number;
}) {
  const [menu, setMenu] = useState<BranchMenu | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [open, setOpen] = useState<OrderSummary[]>([]);
  const [order, setOrder] = useState<PosOrder | null>(null);
  const [mode, setMode] = useState<OrderChannel>(() => (localStorage.getItem(MODE_KEY) as OrderChannel | null) ?? 'TAKEAWAY');
  const [details, setDetails] = useState<Details | null>(null);
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const [loadedCustomer, setLoadedCustomer] = useState<CustomerRecord | null>(null);
  const [picking, setPicking] = useState<{
    product: BranchMenuProduct;
    quantity: number;
  } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState<Extract<PayResult, { ok: true }> | null>(null);
  const [showPaid, setShowPaid] = useState(false);
  const [recent, setRecent] = useState<OrderSummary[]>([]);
  const [search, setSearch] = useState('');
  const [plans, setPlans] = useState<TillFloorPlan[]>([]);
  const [bookings, setBookings] = useState<TillReservation[]>([]);
  const [showTables, setShowTables] = useState(false);
  const entry = useRef<HTMLInputElement>(null);
  const [billDialog, setBillDialog] = useState<'SPLIT' | 'JOIN' | null>(null);
  const dialogOpen = !!(billDialog || details || picking || pending || paying || paid);

  useEffect(() => {
    let live = true;
    void window.dineflow.getMenu().then((m) => live && setMenu(m));
    void window.dineflow.orders.floorPlans().then((p) => live && setPlans(p));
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
  }, [tick, ordersTaken]);

  // The order being started, until it is on screen: a quick second tap must go on it, not start another bill.
  const starting = useRef<Promise<PosOrder | null> | null>(null);
  useEffect(() => {
    starting.current = null;
  }, [order]);

  // A waiter's order can add to the bill on this screen.
  const orderId = order?.id ?? null;
  useEffect(() => {
    if (!ordersTaken || !orderId) return;
    let live = true;
    void window.dineflow.orders.get(orderId).then((o) => live && o && setOrder((now) => (now?.id === o.id && now.version < o.version ? o : now)));
    return () => {
      live = false;
    };
  }, [ordersTaken, orderId]);

  // Typing anywhere on the screen (or a barcode scanner) goes into the quick entry box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (dialogOpen || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      entry.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen]);

  // The customer's screen follows the order here; it goes back to "Welcome" between orders and when this page closes.
  const shownOrder = paid?.order ?? order;
  const shownId = shownOrder?.id ?? null;
  const shownVersion = shownOrder?.version ?? 0;
  const stage = paid ? 'PAID' : paying ? 'PAYING' : 'ORDER';
  useEffect(() => {
    void window.dineflow.customerDisplay.show(shownId, stage);
  }, [shownId, shownVersion, stage]);
  useEffect(() => () => void window.dineflow.customerDisplay.show(null, 'ORDER'), []);

  // The saved customer on the order on screen, for the cart chip and the customer dialog.
  const customerId = order?.customerId ?? null;
  useEffect(() => {
    let live = true;
    if (customerId) void window.dineflow.customers.get(customerId).then((c) => live && setLoadedCustomer(c));
    return () => {
      live = false;
    };
  }, [customerId]);
  const customer = customerId && loadedCustomer?.id === customerId ? loadedCustomer : null;

  if (!menu) return <p className="text-gray-600">The menu has not been downloaded yet.</p>;
  const money = (minor: number) => `${menu.currencyCode} ${formatMinor(minor, 2)}`;
  const current = categoryId ?? menu.categories[0]?.id ?? null;
  const focusEntry = () => setTimeout(() => entry.current?.focus(), 0);

  /** Runs an order action; true when it was saved. */
  const apply = async (title: string, run: (approval?: Approval) => Promise<OrderResult>, approval?: Approval): Promise<boolean> => {
    const result = await run(approval);
    if (result.ok) {
      setOrder(result.order);
      setPending(null);
      setMessage(result.notice ?? null);
      setTick((t) => t + 1);
      return true;
    }
    if (result.needsApproval && !approval) {
      setPending({ title, run });
      setMessage(result.message);
    } else {
      setMessage(result.message);
    }
    return false;
  };

  /** Puts a saved customer on the order on screen, or starts an order for them. */
  const chooseCustomer = (c: CustomerRecord) => {
    setChoosingCustomer(false);
    focusEntry();
    if (isEditable(order)) {
      void apply('Customer', () => window.dineflow.orders.updateDetails(order.id, { ...detailsOf(order), customerId: c.id }));
      return;
    }
    const input: NewOrderInput = { channel: mode, customerId: c.id, customerName: c.name, customerPhone: c.phone, deliveryAddress: c.deliveryAddress };
    // A delivery order needs an address, so it opens the details dialog with the customer filled in.
    if (mode === 'DELIVERY') return setDetails({ input, orderId: null });
    void startOrder(input);
  };

  const startOrder = (input: NewOrderInput): Promise<PosOrder | null> => {
    const start = async () => {
      const result = await window.dineflow.orders.create(input);
      if (!result.ok) {
        starting.current = null;
        setMessage(result.message);
        return null;
      }
      setOrder(result.order);
      setTick((t) => t + 1);
      return result.order;
    };
    return (starting.current = start());
  };

  /**
   * Runs `then` with the order on screen, or first starts a walk-in order of
   * the chosen type. A delivery order needs a phone and an address, so for
   * that one the details dialog opens first.
   */
  const withOrder = async (then: (o: PosOrder) => void) => {
    // Not awaited when nothing is starting, or two taps would both get past this line.
    const coming = starting.current && (await starting.current);
    if (coming) return then(coming);
    if (isEditable(order)) return then(order);
    if (mode === 'DELIVERY')
      return setDetails({
        input: { channel: 'DELIVERY' },
        orderId: null,
        then,
      });
    const started = await startOrder({ channel: mode });
    if (started) then(started);
  };

  const addLine = (productId: string, quantity: number, variantId: string | null = null, modifierIds: string[] = []) =>
    void withOrder((o) => {
      recordSale(productId, quantity);
      void apply('Add item', () =>
        window.dineflow.orders.addLine(o.id, {
          productId,
          variantId,
          modifierIds,
          quantity,
        }),
      );
      focusEntry();
    });

  /** Plain items go straight in; items with types, portions, sizes or extras open the picker. */
  const addProduct = (p: BranchMenuProduct, quantity = 1) => {
    if (p.variants.length > 0 || p.modifierGroupIds.length > 0) return setPicking({ product: p, quantity });
    addLine(p.id, quantity);
  };

  /** Switching type changes the order being built too (not orders already in the queue). */
  const chooseMode = (c: OrderChannel) => {
    setMode(c);
    localStorage.setItem(MODE_KEY, c);
    if (!isEditable(order) || order.channel === c) return;
    if (c === 'DELIVERY')
      return setDetails({
        input: { ...detailsOf(order), channel: c },
        orderId: order.id,
      });
    void apply('Change order type', () =>
      window.dineflow.orders.updateDetails(order.id, {
        ...detailsOf(order),
        channel: c,
      }),
    );
  };

  /** Parks the order on screen in the queue and clears the screen for the next customer. */
  const nextOrder = () => {
    setOrder(null);
    setMessage(null);
    setShowPaid(false);
    focusEntry();
  };

  const { quantity, text } = parseQuickEntry(search);
  const matches = text ? matchProducts(menu.products, text) : [];
  const colours = categoryColours(menu);
  const popular = popularProducts(menu.products);
  const popularIds = new Set(popular.slice(0, 6).map((p) => p.id));
  const products = text
    ? matches
    : current === ALL_ITEMS
      ? menu.products
      : current === POPULAR
        ? popular
        : menu.products.filter((p) => p.categoryId === current);
  /** The tile's price tag: the price, or the lowest one for an item with types or sizes. */
  const tilePrice = (p: BranchMenuProduct) => (p.variants.length === 0 ? money(p.priceMinor) : `from ${money(Math.min(...p.variants.map((v) => v.priceMinor)))}`);
  const list = showPaid ? recent : open;
  const shownMode = isEditable(order) ? order.channel : mode;

  return (
    <section className="flex min-h-0 flex-1 gap-3">
      {/* Categories, each with its colour */}
      <CategoryRail
        menu={menu}
        current={text ? null : current}
        colours={colours}
        hasPopular={popular.length > 0}
        onPick={(id) => {
          setCategoryId(id);
          setSearch('');
        }}
      />

      {/* Order type, quick entry, queue, menu */}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {/* On a small till (1024x768) the quick entry box drops to its own full-width row. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex shrink-0 gap-1 rounded-xl bg-gray-100 p-1" role="group" aria-label="Order type">
            {(['TAKEAWAY', 'DINE_IN', 'DELIVERY'] as const).map((c) => {
              const Icon = CHANNEL_ICON[c];
              return (
                <button key={c} type="button" aria-pressed={shownMode === c} className={cn('flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', shownMode === c ? 'bg-ink text-white shadow' : 'text-gray-600')} onClick={() => chooseMode(c)}>
                  <span className="hidden xl:inline">
                    <Icon size={16} />
                  </span>
                  {CHANNEL_TEXT[c]}
                </button>
              );
            })}
          </div>
          <button type="button" className="df-btn df-btn-dark h-12 shrink-0 px-3" onClick={nextOrder}>
            <Plus size={16} />
            New
          </button>
          <div className="relative min-w-0 grow basis-64">
            <Search size={18} className="absolute top-3 left-3 text-gray-400" />
            <input
              ref={entry}
              aria-label="Quick entry"
              className="df-input pl-10"
              placeholder="Item name or code"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearch('');
                if (e.key !== 'Enter') return;
                const best = matches[0];
                if (!best) return setMessage(text ? `Nothing matches "${text}".` : null);
                setSearch('');
                addProduct(best, quantity);
              }}
            />
          </div>
        </div>

        {/* The queue: open orders to switch between, or today's paid ones. */}
        <div className="df-card flex items-center gap-2 p-1.5">
          {plans.length > 0 && (
            <button type="button" className="df-btn h-10 shrink-0 bg-ink px-3 text-white" onClick={() => {
              void window.dineflow.orders.bookings().then(setBookings);
              setShowTables(true);
            }}>
              <LayoutGrid size={16} />
              Tables
            </button>
          )}
          <div className="flex shrink-0 gap-1 rounded-xl bg-gray-100 p-1">
            <button type="button" className={cn('h-8 rounded-lg px-2.5 text-sm font-semibold', !showPaid ? 'bg-white text-ink shadow' : 'text-gray-500')} onClick={() => setShowPaid(false)}>
              Open ({open.length})
            </button>
            <button type="button" className={cn('h-8 rounded-lg px-2.5 text-sm font-semibold', showPaid ? 'bg-white text-ink shadow' : 'text-gray-500')} onClick={() => setShowPaid(true)}>
              Paid
            </button>
          </div>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
            {list.length === 0 && <span className="px-2 text-sm text-gray-400">{showPaid ? 'No paid orders yet.' : 'No open orders. Tap an item to start one.'}</span>}
            {list.map((o) => (
              <button key={o.id} type="button" data-testid="open-order" className={cn('shrink-0 rounded-xl border px-2.5 py-1 text-left', order?.id === o.id ? 'border-ink bg-ink text-white' : 'border-gray-200 bg-white hover:bg-gray-50')} onClick={() => void window.dineflow.orders.get(o.id).then(setOrder)}>
                <div className="text-sm font-bold">{o.receiptNo}</div>
                <div className="text-xs whitespace-nowrap opacity-75">
                  {CHANNEL_TEXT[o.channel]} · {orderWho(o)} · {money(o.totalMinor)}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Photo tiles. While typing, the best match (what Enter adds) is outlined in gold. */}
        <div
          className="grid min-h-0 flex-1 auto-rows-max content-start gap-2.5 overflow-y-auto pb-2"
          style={{
            gridTemplateColumns: 'repeat(auto-fill, minmax(124px, 1fr))',
          }}
        >
          {products.map((p, i) => (
            <ProductTile
              key={p.id}
              product={p}
              colour={colours.get(p.categoryId) ?? '#C8913A'}
              price={tilePrice(p)}
              highlight={!!text && i === 0}
              popular={popularIds.has(p.id)}
              onPick={() => addProduct(p, text ? quantity : 1)}
            />
          ))}
          {products.length === 0 && <p className="text-gray-400">{text ? 'Nothing matches that.' : 'No items in this category.'}</p>}
        </div>
      </div>

      {/* Current order */}
      <aside className="df-card flex w-[300px] shrink-0 flex-col overflow-hidden xl:w-[380px]">
        {!order ? (
          <div className="grid flex-1 place-items-center p-6 text-center text-gray-400">
            <div>
              <ReceiptText size={44} className="mx-auto mb-2" />
              <div className="font-semibold text-gray-500">Ready for the next order</div>
              <div className="text-sm">Tap an item to start a {CHANNEL_TEXT[mode].toLowerCase()} order.</div>
              <button type="button" className={`${btn} df-btn-light mt-4 inline-flex items-center gap-2`} onClick={() => setChoosingCustomer(true)}>
                <UserRound size={18} />
                Customer
              </button>
            </div>
          </div>
        ) : (
          <Cart
            order={order}
            money={money}
            apply={apply}
            onPay={() => setPaying(true)}
            customer={customer}
            onSplit={order.lines.reduce((n, l) => n + (l.voidedAt || l.rewardOf ? 0 : l.quantity), 0) > 1 ? () => setBillDialog('SPLIT') : null}
            onJoin={open.some((x) => x.id !== order.id && x.channel === order.channel && x.lineCount > 0) ? () => setBillDialog('JOIN') : null}
            onDetails={() => setDetails({ input: detailsOf(order), orderId: order.id })}
            onCustomer={() => setChoosingCustomer(true)}
            onRemoveCustomer={() => void apply('Remove customer', () => window.dineflow.orders.updateDetails(order.id, { ...detailsOf(order), customerId: null, customerName: null, customerPhone: null }))}
            onSent={(sent, notice) => {
              // The kitchen has it; clear the screen for the next customer. It waits in the queue until paid.
              nextOrder();
              setMessage(`${sent.receiptNo} sent to kitchen. ${notice ?? 'Ready for the next order.'}`);
            }}
          />
        )}
        {message && (
          <div className="p-3 pt-0">
            <Notice tone="amber" alert>
              {message}
            </Notice>
          </div>
        )}
      </aside>

      {showTables && (
        <TablesView
          plans={plans}
          open={open}
          bookings={bookings}
          money={money}
          onClose={() => setShowTables(false)}
          onOpen={(id) => {
            setShowTables(false);
            setShowPaid(false);
            void window.dineflow.orders.get(id).then(setOrder);
          }}
          onStart={(tableLabel, guests) => {
            setShowTables(false);
            setShowPaid(false);
            setMode('DINE_IN');
            localStorage.setItem(MODE_KEY, 'DINE_IN');
            void startOrder({ channel: 'DINE_IN', tableLabel, guests });
            focusEntry();
          }}
        />
      )}
      {choosingCustomer && (
        <CustomerDialog
          current={isEditable(order) ? customer : null}
          money={money}
          onSelect={chooseCustomer}
          onRemove={
            isEditable(order) && customer
              ? () => {
                  setChoosingCustomer(false);
                  void apply('Remove customer', () => window.dineflow.orders.updateDetails(order.id, { ...detailsOf(order), customerId: null, customerName: null, customerPhone: null }));
                }
              : null
          }
          onClose={() => {
            setChoosingCustomer(false);
            focusEntry();
          }}
        />
      )}

      {details && (
        <DetailsDialog
          input={details.input}
          isNew={details.orderId === null}
          onCancel={() => {
            setDetails(null);
            focusEntry();
          }}
          onSave={(input) => {
            const { orderId, then } = details;
            setDetails(null);
            focusEntry();
            if (orderId) void apply('Order details', () => window.dineflow.orders.updateDetails(orderId, input));
            else void startOrder(input).then((o) => o && then?.(o));
          }}
        />
      )}
      {picking && (
        <PickDialog
          product={picking.product}
          quantity={picking.quantity}
          menu={menu}
          money={money}
          onCancel={() => {
            setPicking(null);
            focusEntry();
          }}
          onAdd={(variantId, modifierIds, qty) => {
            setPicking(null);
            addLine(picking.product.id, qty, variantId, modifierIds);
          }}
        />
      )}
      {billDialog === 'SPLIT' && isEditable(order) && (
        <SplitBillDialog
          order={order}
          money={money}
          onCancel={() => setBillDialog(null)}
          onSplit={(items) => {
            setBillDialog(null);
            void apply('Split bill', () => window.dineflow.orders.splitBill(order.id, items));
          }}
        />
      )}
      {billDialog === 'JOIN' && isEditable(order) && (
        <JoinBillDialog
          order={order}
          bills={open.filter((x) => x.id !== order.id && x.channel === order.channel && x.lineCount > 0)}
          money={money}
          who={orderWho}
          onCancel={() => setBillDialog(null)}
          onJoin={(otherId) => {
            setBillDialog(null);
            void apply('Join bills', () => window.dineflow.orders.joinBill(order.id, otherId));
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
            {/* Focused, so Enter (or a tap) goes straight on to the next customer. */}
            <button
              type="button"
              autoFocus
              className={`${btn} df-btn-primary h-14 text-base`}
              onClick={() => {
                setPaid(null);
                nextOrder();
              }}
            >
              Next order
            </button>
          </div>
        </div>
      )}
      {pending && <ApprovalDialog title={pending.title} onCancel={() => setPending(null)} onApprove={(approval) => void apply(pending.title, pending.run, approval)} />}
    </section>
  );
}

function Cart({
  order,
  customer,
  money,
  apply,
  onPay,
  onSplit,
  onJoin,
  onDetails,
  onCustomer,
  onRemoveCustomer,
  onSent,
}: {
  order: PosOrder;
  customer: CustomerRecord | null;
  money: (n: number) => string;
  apply: (title: string, run: (a?: Approval) => Promise<OrderResult>) => Promise<boolean>;
  onPay: () => void;
  /** Null when there is nothing to split off, or no other bill to join. */
  onSplit: (() => void) | null;
  onJoin: (() => void) | null;
  onDetails: () => void;
  onCustomer: () => void;
  onRemoveCustomer: () => void;
  /** `notice`: sent, but something needs a look (its ticket did not print). */
  onSent: (order: PosOrder, notice: string | null) => void;
}) {
  const [discount, setDiscount] = useState('');
  const [reason, setReason] = useState('');
  const o = window.dineflow.orders;
  const editable = order.status === 'OPEN' || order.status === 'SENT_TO_KITCHEN';
  const send = async () => {
    let notice: string | null = null;
    const sent = await apply('Send to kitchen', async () => {
      const result = await o.sendToKitchen(order.id);
      if (result.ok) notice = result.notice ?? null;
      return result;
    });
    if (sent) onSent(order, notice);
  };
  return (
    <>
      <div className="space-y-1 border-b p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold" data-testid="cart-receipt">
            {order.receiptNo}
          </h2>
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600">{order.status.replaceAll('_', ' ').toLowerCase()}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-sm text-gray-500">
          <span data-testid="cart-who">
            {CHANNEL_TEXT[order.channel]} · {orderWho(order)}
          </span>
          {editable && (
            <button type="button" className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-ink hover:bg-gray-100" onClick={onDetails}>
              <Pencil size={13} />
              Details
            </button>
          )}
        </div>
        {editable && (onSplit || onJoin) && (
          <div className="flex gap-1">
            {onSplit && (
              <button type="button" className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-semibold text-ink hover:bg-gray-100" onClick={onSplit}>
                <Split size={14} />
                Split bill
              </button>
            )}
            {onJoin && (
              <button type="button" className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-semibold text-ink hover:bg-gray-100" onClick={onJoin}>
                <Merge size={14} />
                Join bills
              </button>
            )}
          </div>
        )}
        {customer ? (
          <div className="flex items-center gap-1 rounded-xl bg-amber-50 py-1 pr-1 pl-2" data-testid="cart-customer">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={onCustomer}>
              <UserRound size={16} className="shrink-0 text-amber-800" />
              <span className="truncate text-sm font-semibold">{customer.name}</span>
              <span className="shrink-0 text-xs text-gray-500">{customer.code ?? customer.phone}</span>
            </button>
            {editable && (
              <button type="button" aria-label="Remove customer from order" className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-amber-100" onClick={onRemoveCustomer}>
                <X size={16} />
              </button>
            )}
          </div>
        ) : (
          editable && (
            <button type="button" className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-semibold text-ink hover:bg-gray-100" onClick={onCustomer} data-testid="cart-add-customer">
              <UserRound size={14} />
              Add customer
            </button>
          )
        )}
      </div>
      <ul className="flex-1 overflow-y-auto px-4" data-testid="cart-lines">
        {order.lines.map((l) => (
          <li key={l.id} className={cn('border-b border-gray-100 py-3', l.voidedAt && 'text-gray-400 line-through')}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-semibold">
                {l.quantity} × {l.name}
                {l.sentAt && !l.voidedAt && <span className="ml-1 text-[10px] font-bold text-emerald-600">✓ SENT</span>}
                {l.rewardOf && !l.voidedAt && (
                  <span className="ml-1 inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1 text-[10px] font-bold text-emerald-700" data-testid="line-free">
                    <Gift size={11} /> FREE
                  </span>
                )}
              </span>
              <span className="text-sm font-bold">{money(l.totalMinor)}</span>
            </div>
            {l.variantName && (
              <div className="mt-0.5 flex flex-wrap gap-1" data-testid="line-portion">
                {l.variantName.split(' · ').map((part) => (
                  <span key={part} className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-600">
                    {part}
                  </span>
                ))}
              </div>
            )}
            {l.modifiers.length > 0 && <div className="text-xs text-gray-500">+ {l.modifiers.map((m) => m.name).join(', ')}</div>}
            {l.note && <div className="text-xs text-gray-500 italic">{l.note}</div>}
            {!l.voidedAt && !l.rewardOf && (l.promoDiscountMinor ?? 0) > 0 && <div className="text-xs font-semibold text-emerald-700">Promotion −{money(l.promoDiscountMinor ?? 0)}</div>}
            {!l.voidedAt && editable && !l.rewardOf && (
              <div className="mt-1.5 flex items-center gap-1.5">
                {!l.sentAt && (
                  <>
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-lg bg-gray-100 active:scale-90 disabled:opacity-40"
                      aria-label={`Less ${l.name}`}
                      disabled={l.quantity <= 1}
                      onClick={() =>
                        void apply('Change quantity', () =>
                          o.updateLine(order.id, l.id, {
                            quantity: l.quantity - 1,
                          }),
                        )
                      }
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-6 text-center font-bold">{l.quantity}</span>
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white active:scale-90"
                      aria-label={`More ${l.name}`}
                      onClick={() =>
                        void apply('Change quantity', () =>
                          o.updateLine(order.id, l.id, {
                            quantity: l.quantity + 1,
                          }),
                        )
                      }
                    >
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
        <PromotionsPanel order={order} money={money} editable={editable} apply={apply} />
        <LoyaltyPanel order={order} money={money} editable={editable} apply={apply} />
      </ul>
      <div className="space-y-2 border-t bg-gray-50 p-4 text-sm">
        <dl className="grid grid-cols-2 gap-1">
          {(order.promotions?.totalDiscountMinor ?? 0) > 0 && (
            <>
              <dt className="text-emerald-700" data-testid="cart-promo-total">
                Promotions
              </dt>
              <dd className="text-right text-emerald-700">−{money(order.promotions!.totalDiscountMinor)}</dd>
            </>
          )}
          {(order.loyalty?.amountMinor ?? 0) > 0 && (
            <>
              <dt className="text-emerald-700" data-testid="cart-points-total">
                Points
              </dt>
              <dd className="text-right text-emerald-700">−{money(order.loyalty!.amountMinor)}</dd>
            </>
          )}
          {order.discountMinor - (order.promotions?.totalDiscountMinor ?? 0) - (order.loyalty?.amountMinor ?? 0) > 0 && (
            <>
              <dt className="text-gray-500">Discount</dt>
              <dd className="text-right text-red-600">−{money(order.discountMinor - (order.promotions?.totalDiscountMinor ?? 0) - (order.loyalty?.amountMinor ?? 0))}</dd>
            </>
          )}
          {order.promotions?.paused === 'STALE' && <dd className="col-span-2 text-xs text-amber-800">Promotions paused: no contact with the cloud for 24 hours</dd>}
          {order.serviceCharge && order.serviceCharge.totalMinor > 0 && (
            <>
              <dt className="text-gray-500">Service charge {order.serviceCharge.basisPoints / 100}%</dt>
              <dd className="text-right" data-testid="cart-service-charge">
                {money(order.serviceCharge.totalMinor)}
              </dd>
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
                  {p.method === 'CASH' ? 'Cash' : p.method === 'CARD_TERMINAL' ? 'Card machine' : p.method === 'VOUCHER' ? 'Voucher' : 'Card'} {p.status !== 'APPROVED' ? `(${p.status.toLowerCase()})` : ''}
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
                  const d =
                    discount.trim() === '' || pct === 0
                      ? null
                      : ({
                          type: 'PERCENT',
                          basisPoints: Math.round(pct * 100),
                        } as const);
                  void apply('Discount', (a) => o.setOrderDiscount(order.id, d, a));
                }}
              >
                Apply discount
              </button>
            </div>
            <input aria-label="Reason" className="df-input" placeholder="Reason for void" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`${btn} bg-orange-500 text-white hover:bg-orange-600`} onClick={() => void send()}>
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

/** Optional order details: table, customer, phone, address, note. Delivery needs a phone and an address. */
function DetailsDialog({ input, isNew, onSave, onCancel }: { input: NewOrderInput; isNew: boolean; onSave: (i: NewOrderInput) => void; onCancel: () => void }) {
  const [v, setV] = useState(input);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [customerMessage, setCustomerMessage] = useState<string | null>(null);
  const [savingCustomer, setSavingCustomer] = useState(false);

  useEffect(() => {
    let active = true;
    const phone = v.customerPhone?.trim() ?? '';
    const timer = window.setTimeout(
      () => {
        if (phone.replace(/\D/g, '').length < 3) {
          setCustomers([]);
          return;
        }
        void window.dineflow.customers
          .search(phone)
          .then((rows) => {
            if (active) setCustomers(rows);
          })
          .catch(() => {
            if (active) setCustomers([]);
          });
      },
      phone.replace(/\D/g, '').length < 3 ? 0 : 120,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [v.customerPhone]);

  const field = (key: keyof NewOrderInput, label: string, placeholder = '') => (
    <label className="df-label">
      {label}
      <input className="df-input" placeholder={placeholder} value={(v[key] as string | null | undefined) ?? ''}
        onChange={(e) =>
          // Typing a different name or phone means this is no longer the saved customer.
          setV({ ...v, [key]: e.target.value, ...(key === 'customerName' || key === 'customerPhone' ? { customerId: null } : {}) })
        }
      />
    </label>
  );
  return (
    <Dialog title={isNew ? `New ${CHANNEL_TEXT[v.channel].toLowerCase()} order` : 'Order details'}>
      {v.channel === 'DINE_IN' && (
        <div className="grid grid-cols-2 gap-2">
          {field('tableLabel', 'Table', 'Optional')}
          <label className="df-label">
            Guests
            <input
              className="df-input"
              inputMode="numeric"
              placeholder="Optional"
              value={v.guests ?? ''}
              onChange={(e) =>
                setV({
                  ...v,
                  guests: e.target.value ? Number(e.target.value) : null,
                })
              }
            />
          </label>
        </div>
      )}
      {field('customerName', 'Customer name', WALK_IN)}
      {field('customerPhone', 'Phone (optional)', 'Enter phone to find a customer')}
      {customers.length > 0 && (
        <div className="max-h-40 overflow-y-auto rounded-xl border border-gray-200 bg-white" role="listbox" aria-label="Saved customers">
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              role="option"
              aria-selected="false"
              className="flex w-full flex-col items-start border-b border-gray-100 px-3 py-2 text-left last:border-0 hover:bg-gray-50"
              onClick={() => {
                setV({
                  ...v,
                  customerId: customer.id,
                  customerName: customer.name,
                  customerPhone: customer.phone,
                  deliveryAddress: customer.deliveryAddress ?? v.deliveryAddress,
                });
                setCustomers([]);
                setCustomerMessage(`${customer.name} selected.`);
              }}
            >
              <span className="font-semibold">{customer.name}</span>
              <span className="text-xs text-gray-500">
                {customer.phone}
                {customer.deliveryAddress ? ` · ${customer.deliveryAddress}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {v.customerName?.trim() && v.customerPhone?.trim() && (
        <button
          type="button"
          className={`${btn} df-btn-light w-full`}
          disabled={savingCustomer}
          onClick={() => {
            setSavingCustomer(true);
            setCustomerMessage(null);
            void window.dineflow.customers
              .save({
                name: v.customerName!.trim(),
                phone: v.customerPhone!.trim(),
                deliveryAddress: v.deliveryAddress,
              })
              .then((result) => {
                setSavingCustomer(false);
                if (!result.ok) return setCustomerMessage(result.message);
                setV({
                  ...v,
                  customerId: result.customer.id,
                  customerName: result.customer.name,
                  customerPhone: result.customer.phone,
                  deliveryAddress: result.customer.deliveryAddress,
                });
                setCustomerMessage(result.synced ? 'Customer saved and shared with this restaurant’s tills.' : 'Saved on this till; will sync when online.');
              });
          }}
        >
          {savingCustomer ? 'Saving customer…' : 'Register / update customer'}
        </button>
      )}
      {customerMessage && (
        <p className="text-xs text-gray-600" role="status">
          {customerMessage}
        </p>
      )}
      {v.channel === 'DELIVERY' && field('deliveryAddress', 'Delivery address')}
      {field('note', 'Note', 'Optional')}
      <p className="text-xs text-gray-500">For a VAT tax invoice, the buyer's details are asked for at Pay.</p>
      <div className="flex gap-2">
        <button type="button" className={`${btn} flex-1 df-btn-primary`} onClick={() => onSave(v)}>
          {isNew ? 'Start order' : 'Save details'}
        </button>
        <button type="button" className={`${btn} df-btn-light`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/**
 * Picks what to sell for an item with choices, with big touch buttons:
 * - option rows (e.g. Type: Chicken / Egg / Mix, then Portion: Normal / Full / 4 portions),
 *   where each combination is a variant with its own full price;
 * - or plain sizes (variants with no option rows);
 * - plus any extras (modifier groups).
 * When a single tap settles everything (one option row or plain sizes, no extras), it adds at once.
 */
function PickDialog({ product, quantity, menu, money, onAdd, onCancel }: { product: BranchMenuProduct; quantity: number; menu: BranchMenu; money: (n: number) => string; onAdd: (variantId: string | null, modifierIds: string[], quantity: number) => void; onCancel: () => void }) {
  const rows = product.options;
  const groups = menu.modifierGroups.filter((g) => product.modifierGroupIds.includes(g.id));
  const [picked, setPicked] = useState<(string | null)[]>(() => rows.map((r) => (r.values.length === 1 ? r.values[0]! : null)));
  const [sizeId, setSizeId] = useState<string | null>(product.variants.length === 1 ? product.variants[0]!.id : null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [qty, setQty] = useState(quantity);

  const variant: BranchMenuVariant | null = rows.length > 0 ? findVariant(product, picked) : (product.variants.find((v) => v.id === sizeId) ?? null);
  const extras = groups.flatMap((g) => g.modifiers).filter((m) => chosen.includes(m.id));
  const unit = (variant?.priceMinor ?? product.priceMinor) + extras.reduce((s, m) => s + m.priceMinor, 0);
  const groupProblem = groups.find((g) => {
    const n = g.modifiers.filter((m) => chosen.includes(m.id)).length;
    return n < g.minSelect || n > g.maxSelect;
  });
  const ready = (product.variants.length === 0 || !!variant) && !groupProblem;
  const oneTap = groups.length === 0 && rows.length <= 1;

  /** The variant this value would give, with the other rows as picked (null if not sold). */
  const wouldBe = (row: number, value: string) =>
    findVariant(
      product,
      picked.map((x, i) => (i === row ? value : x)),
    );
  const pickValue = (row: number, value: string) => {
    const next = picked.map((x, i) => (i === row ? value : x));
    setPicked(next);
    const v = findVariant(product, next);
    if (oneTap && v) onAdd(v.id, [], qty);
  };
  const pickSize = (id: string) => {
    setSizeId(id);
    if (oneTap) onAdd(id, [], qty);
  };
  const toggle = (groupId: string, id: string, max: number) =>
    setChosen((c) => {
      if (c.includes(id)) return c.filter((x) => x !== id);
      // A pick-one group swaps the choice instead of refusing the tap.
      const group = groups.find((g) => g.id === groupId)!;
      const without = max === 1 ? c.filter((x) => !group.modifiers.some((m) => m.id === x)) : c;
      return [...without, id];
    });
  const big = (on: boolean, disabled = false) => cn('flex min-h-16 min-w-28 flex-1 flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 text-base font-bold transition active:scale-95', on ? 'border-ink bg-ink text-white' : 'border-gray-200 bg-white', disabled && 'opacity-30');

  return (
    <Dialog title={product.name} width="w-[44rem] max-w-[96vw]">
      {rows.map((r, i) => (
        <fieldset key={r.name}>
          <legend className="mb-1 text-sm font-bold text-gray-500 uppercase">{r.name}</legend>
          <div className="flex flex-wrap gap-2">
            {r.values.map((value) => {
              // Show the price once it is settled by this tap: on the last row, or on a row whose others are picked.
              const v = wouldBe(i, value);
              const othersPicked = picked.every((x, j) => j === i || x !== null);
              return (
                <button key={value} type="button" className={big(picked[i] === value, othersPicked && !v)} disabled={othersPicked && !v} onClick={() => pickValue(i, value)}>
                  {value}
                  {othersPicked && v && <span className={cn('text-sm font-semibold', picked[i] === value ? 'text-gold' : 'text-gray-500')}>{money(v.priceMinor)}</span>}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {rows.length === 0 && product.variants.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {product.variants.map((v) => (
            <button key={v.id} type="button" className={big(v.id === sizeId)} onClick={() => pickSize(v.id)}>
              {v.name}
              <span className={cn('text-sm font-semibold', v.id === sizeId ? 'text-gold' : 'text-gray-500')}>{money(v.priceMinor)}</span>
            </button>
          ))}
        </div>
      )}
      {groups.map((g) => (
        <fieldset key={g.id}>
          <legend className="mb-1 text-sm font-bold text-gray-500 uppercase">
            {g.name} <span className="font-normal normal-case">({g.minSelect === g.maxSelect ? `choose ${g.maxSelect}` : `choose ${g.minSelect} to ${g.maxSelect}`})</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {g.modifiers.map((m) => (
              <button key={m.id} type="button" className={`df-btn h-12 ${chosen.includes(m.id) ? 'df-btn-primary' : 'df-btn-light'}`} onClick={() => toggle(g.id, m.id, g.maxSelect)}>
                {m.name} {m.priceMinor ? `+${money(m.priceMinor)}` : ''}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 rounded-2xl bg-gray-100 p-1">
          <button type="button" aria-label="Less" className="grid h-12 w-12 place-items-center rounded-xl bg-white disabled:opacity-40" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>
            <Minus size={18} />
          </button>
          <span className="w-8 text-center text-lg font-bold" data-testid="pick-quantity">
            {qty}
          </span>
          <button type="button" aria-label="More" className="grid h-12 w-12 place-items-center rounded-xl bg-white" onClick={() => setQty(qty + 1)}>
            <Plus size={18} />
          </button>
        </div>
        <button type="button" className={`${btn} df-btn-primary h-14 flex-1 text-base disabled:opacity-40`} disabled={!ready} onClick={() => onAdd(variant?.id ?? null, chosen, qty)}>
          {ready ? `Add ${variant ? variant.name : ''} ${money(unit * qty)}` : groupProblem ? `Choose ${groupProblem.name}` : `Choose ${rows.find((_, i) => !picked[i])?.name ?? 'a size'}`}
        </button>
        <button type="button" className={`${btn} df-btn-light h-14`} onClick={onCancel}>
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
  const text = invoice.status === 'BLOCKED' ? `Invoice not issued: ${invoice.problem}. A manager can fix it in the dashboard.` : invoice.status === 'CANCELLED' ? 'Invoice request cancelled.' : 'Tax invoice to follow: DineFlow Cloud issues it when this sale reaches it. The receipt says so.';
  return (
    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="invoice-status">
      {text}
    </p>
  );
}
