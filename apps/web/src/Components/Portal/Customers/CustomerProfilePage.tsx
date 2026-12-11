import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Pencil, Receipt, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, DetailList, EmptyState, ErrorBanner, Loading, Notice, PageHeader, Panel, ShareBar, StatCard, StatGrid } from '../UI/ui';
import { LoyaltyCard } from './LoyaltyCard';
import { day, dayTime, money } from '../UI/format';
import { CHANNEL_TEXT } from '../BackOffice/reports.types';
import { statusText, ORDER_TONE } from '../Orders/orders.types';
import { CustomerForm } from './CustomerForm';
import { CHANNELS, STATUS_TEXT, STATUS_TONE, WEEKDAYS, hourText, type Customer, type CustomerOrder, type CustomerStats, type Page, type RankedItem } from './customers.types';
import './Customers.scss';

interface Profile {
  customer: Customer;
  stats: CustomerStats;
  /** Groups from the last refresh (after each order and every night). */
  segments: { key: string; name: string }[];
}

/** One customer: details, purchase figures, favourites and purchase history. */
export const CustomerProfilePage = () => {
  const { id = '' } = useParams();
  const { tenantId, currency } = useTenantBranch();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [orders, setOrders] = useState<Page<CustomerOrder> | null>(null);
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    if (!tenantId || !id) return;
    let live = true;
    dfApi<Profile>('get', `/customers/${id}`, tenantId)
      .then((p) => live && setProfile(p))
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, id, tick]);

  useEffect(() => {
    if (!tenantId || !id) return;
    let live = true;
    dfApi<Page<CustomerOrder>>('get', `/customers/${id}/orders?page=${page}&limit=10`, tenantId)
      .then((o) => live && setOrders(o))
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, id, page, tick]);

  const act = async (work: () => Promise<unknown>, message: string) => {
    try {
      await work();
      setDone(message);
      setError(null);
      setTick((t) => t + 1);
    } catch (e) {
      fail(e);
    }
  };

  if (!profile) {
    return (
      <div className="ui-page">
        <ErrorBanner error={error} />
        {!error && <Loading />}
      </div>
    );
  }
  const { customer: c, stats: s } = profile;
  const erased = c.status === 'ERASED';
  const m = (minor: number) => money(minor, currency);
  const channel = CHANNELS.find((x) => x.id === (c.preferredChannel ?? ''))?.label ?? c.preferredChannel;

  return (
    <div className="ui-page">
      <Link to="/customers/all" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }}>
        <ArrowLeft size={16} />
        All customers
      </Link>
      <PageHeader
        eyebrow={c.code}
        title={c.name}
        description={
          <span className="cust-chips">
            <Badge tone={STATUS_TONE[c.status]}>{STATUS_TEXT[c.status]}</Badge>
            {c.marketingConsent ? <Badge tone="info">Agreed to offers</Badge> : <Badge>No offers</Badge>}
            {profile.segments.map((g) => (
              <Badge key={g.key} tone="gold">
                {g.name}
              </Badge>
            ))}
            <span>Customer since {day(c.createdAt)}</span>
          </span>
        }
        actions={
          !erased && (
            <>
              <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>
                <Pencil size={16} />
                Edit
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  void act(
                    () => dfApi('patch', `/customers/${c.id}`, tenantId, { status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
                    c.status === 'ACTIVE' ? `${c.name} is deactivated. Tills no longer offer this customer.` : `${c.name} is active again.`,
                  )
                }
              >
                {c.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (window.confirm(`Erase ${c.name}'s personal data? Their name, phone, e-mail, birthday, address and notes are removed for good. Their sales stay in the reports. This cannot be undone.`)) {
                    void act(() => dfApi('post', `/customers/${c.id}/erase`, tenantId), 'Personal data erased.');
                  }
                }}
              >
                Erase data
              </button>
            </>
          )
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}

      <StatGrid>
        <StatCard label="Purchases" value={s.orders} hint={s.refundedOrders ? `${s.refundedOrders} refunded, not counted` : 'Paid orders only'} icon={ShoppingBag} />
        <StatCard label="Total spent" value={m(s.totalSpendMinor)} hint={s.discountMinor ? `After ${m(s.discountMinor)} of discounts` : undefined} icon={Wallet} tone="success" />
        <StatCard label="Average order" value={m(s.averageOrderMinor)} icon={TrendingUp} tone="info" />
        <StatCard
          label="Last purchase"
          value={s.lastPurchaseAt ? day(s.lastPurchaseAt) : 'Never'}
          hint={s.averageDaysBetweenVisits !== null ? `Comes about every ${s.averageDaysBetweenVisits} days` : s.firstPurchaseAt ? `First on ${day(s.firstPurchaseAt)}` : undefined}
          icon={CalendarClock}
          tone="gold"
        />
      </StatGrid>

      <div className="cust-grid">
        <Panel title="Details">
          <DetailList
            items={[
              { label: 'Mobile', value: c.phone || '—' },
              { label: 'Other phone', value: c.altPhone || '—' },
              { label: 'E-mail', value: c.email || '—' },
              { label: 'Date of birth', value: c.dateOfBirth ? day(c.dateOfBirth) : '—' },
              { label: 'Address', value: c.address || '—' },
              { label: 'Contact by', value: channel || '—' },
              { label: 'Offers consent', value: c.marketingConsent ? `Yes, since ${day(c.consentChangedAt)}` : c.consentChangedAt ? `No, since ${day(c.consentChangedAt)}` : 'Not asked' },
              { label: 'Saved from', value: c.source === 'POS' ? 'A till' : 'Back office' },
              { label: 'Notes', value: c.notes || '—' },
            ]}
          />
        </Panel>
        <Panel title="Favourite items" description="By number of orders they were in.">
          <Ranked items={s.favouriteProducts} />
        </Panel>
        <Panel title="Favourite categories">
          <Ranked items={s.favouriteCategories} />
          {s.usualHour !== null && (
            <p className="cust-sub" style={{ marginTop: '0.75rem' }}>
              Usually buys on {WEEKDAYS[s.usualWeekday ?? 0]}, {hourText(s.usualHour)}.
            </p>
          )}
        </Panel>
      </div>

      {tenantId && <LoyaltyCard tenantId={tenantId} customerId={id} currency={currency} />}

      <Panel title="Purchase history" description="Voided, refunded and unpaid orders are listed but not counted as purchases." flush>
        <table className="ui-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Receipt</th>
              <th>Branch</th>
              <th>Items</th>
              <th className="num">Discount</th>
              <th className="num">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders?.data.map((o) => (
              <tr key={o.id}>
                <td>{dayTime(o.at)}</td>
                <td className="strong">
                  {o.receiptNo}
                  <div className="cust-sub">{CHANNEL_TEXT[o.channel] ?? o.channel}</div>
                </td>
                <td>{o.branchName}</td>
                <td>
                  <ul className="cust-items">
                    {o.items.map((i, n) => (
                      <li key={n}>
                        {i.quantity} × {i.name}
                        {i.discountMinor > 0 && <span className="muted"> (−{m(i.discountMinor)})</span>}
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="num">{o.discountMinor ? m(o.discountMinor) : ''}</td>
                <td className="num strong">{m(o.totalMinor)}</td>
                <td>
                  <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{statusText(o.status)}</Badge>
                </td>
              </tr>
            ))}
            {orders && orders.data.length === 0 && (
              <tr>
                <td colSpan={7} className="ui-table-empty">
                  <EmptyState icon={Receipt} title="No orders yet" text="Orders appear here when a till links this customer to a sale." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {orders && orders.totalPages > 1 && (
          <div className="cust-pager">
            <span>
              Page {orders.page} of {orders.totalPages}
            </span>
            <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Newer
            </button>
            <button type="button" className="btn btn-outline btn-sm" disabled={page >= orders.totalPages} onClick={() => setPage((p) => p + 1)}>
              Older
            </button>
          </div>
        )}
      </Panel>

      {editing && (
        <CustomerForm
          key={c.updatedAt}
          tenantId={tenantId}
          customer={c}
          open
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setDone('Changes saved.');
            setTick((t) => t + 1);
          }}
        />
      )}
    </div>
  );
};

function Ranked({ items }: { items: RankedItem[] }) {
  if (items.length === 0) return <EmptyState title="Nothing yet" text="Shown after the first paid order." />;
  const max = items[0]!.orders;
  return (
    <ol className="cust-rank">
      {items.map((i) => (
        <li key={i.id}>
          <span className="strong">{i.name}</span>
          <span className="cust-sub">
            {i.orders} order{i.orders === 1 ? '' : 's'} · {i.quantity} bought
          </span>
          <ShareBar value={i.orders} max={max} />
        </li>
      ))}
    </ol>
  );
}
