import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Plus, Receipt, Wallet } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { AccountingPanel } from './AccountingPanel';

interface Category {
  id: string;
  name: string;
  archived: boolean;
}
interface CashBook {
  pettyCashMinor: number;
  totalMinor: number;
  byCategory: { name: string; amountMinor: number }[];
  rows: { id: string; kind: 'EXPENSE' | 'TOP_UP'; date: string; category: string | null; amountMinor: number; method: string; payee: string | null; note: string | null; voided: boolean; voidReason: string | null }[];
}
interface Settlements {
  byDay: { date: string; cardSalesMinor: number; settledMinor: number; feeMinor: number; differenceMinor: number; status: 'WAITING' | 'MATCHED' | 'DIFFERENT' }[];
  totals: { cardSalesMinor: number; settledMinor: number; feeMinor: number; differenceMinor: number };
  settlements: { id: string; salesDate: string; receivedOn: string; provider: string; amountMinor: number; feeMinor: number; reference: string | null; voided: boolean }[];
}
interface Daily {
  days: { date: string; salesMinor: number; taxMinor: number; refundsMinor: number; cashMinor: number; cardMinor: number; voucherMinor: number; expensesMinor: number; pettyCashSpentMinor: number }[];
}
interface Pnl {
  salesMinor: number;
  taxMinor: number;
  refundsMinor: number;
  netSalesMinor: number;
  costOfSalesMinor: number;
  costOfSalesSource: 'STOCK_USED' | 'NO_STOCK_RECORDS';
  grossProfitMinor: number;
  expenses: { name: string; amountMinor: number }[];
  expensesMinor: number;
  netProfitMinor: number;
  marginBp: number | null;
}

type Money = (minor: number) => string;
type Days = '7' | '30' | '90';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** "1,250.50" to minor units; null when it is not a positive amount. */
const toMinor = (v: string, allowZero = false) => {
  const n = Number(v.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) return null;
  return Math.round(n * 100);
};
const METHOD: Record<string, string> = { PETTY_CASH: 'Petty cash', BANK: 'Bank', CARD: 'Card' };

const DaysTabs = ({ value, onChange }: { value: Days; onChange: (d: Days) => void }) => (
  <Tabs<Days>
    items={[
      { id: '7', label: '7 days' },
      { id: '30', label: '30 days' },
      { id: '90', label: '90 days' },
    ]}
    value={value}
    onChange={onChange}
  />
);
const range = (days: Days) => `from=${dayKey(Number(days) - 1)}&to=${dayKey()}`;

interface ExpenseForm {
  kind: 'EXPENSE' | 'TOP_UP';
  categoryId: string;
  date: string;
  amount: string;
  method: 'PETTY_CASH' | 'BANK' | 'CARD';
  payee: string;
  note: string;
}

function CashBookPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: Money; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const [data, setData] = useState<CashBook | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [form, setForm] = useState<ExpenseForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<CashBook>('get', `/branches/${branchId}/expenses?${range(days)}`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, days, onError]);
  useEffect(load, [load]);
  const loadCats = useCallback(() => {
    dfApi<Category[]>('get', '/expense-categories', tenantId)
      .then(setCats)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(loadCats, [loadCats]);

  const active = cats.filter((c) => !c.archived);
  const amount = form ? toMinor(form.amount) : null;
  const save = async () => {
    if (!form || amount === null) return;
    setProblem(null);
    try {
      await dfApi('post', `/branches/${branchId}/expenses`, tenantId, {
        kind: form.kind,
        categoryId: form.kind === 'EXPENSE' ? form.categoryId : null,
        date: form.date,
        amountMinor: amount,
        method: form.method,
        payee: form.payee || null,
        note: form.note || null,
      });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const remove = async (id: string) => {
    const reason = window.prompt('Why remove this? The line stays, marked removed.');
    if (!reason?.trim()) return;
    try {
      await dfApi('post', `/expenses/${id}/void`, tenantId, { reason });
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const addCategory = async () => {
    const name = window.prompt('New category name');
    if (!name?.trim()) return;
    try {
      await dfApi('post', '/expense-categories', tenantId, { name });
      loadCats();
    } catch (e) {
      onError(errText(e));
    }
  };

  return (
    <>
      <StatGrid>
        <StatCard label="Petty cash now" value={money(data?.pettyCashMinor ?? 0)} hint="Top-ups less what was paid from it" />
        <StatCard label="Spent" value={money(data?.totalMinor ?? 0)} hint={`Last ${days} days`} />
        <StatCard label="Biggest cost" value={data?.byCategory[0]?.name ?? '–'} hint={data?.byCategory[0] ? money(data.byCategory[0].amountMinor) : undefined} />
      </StatGrid>
      <Panel
        title="Cash book"
        description="Money spent at this branch, and cash put into petty cash. Nothing is deleted: a mistake is removed with a reason and stays in the list."
        actions={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void addCategory()}>
              <Plus size={14} /> Category
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm({ kind: 'TOP_UP', categoryId: '', date: dayKey(), amount: '', method: 'BANK', payee: '', note: '' })}>
              <Wallet size={14} /> Top up petty cash
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ kind: 'EXPENSE', categoryId: active[0]?.id ?? '', date: dayKey(), amount: '', method: 'PETTY_CASH', payee: '', note: '' })}>
              <Plus size={14} /> Expense
            </button>
          </>
        }
        flush
      >
        <Toolbar>
          <DaysTabs value={days} onChange={setDays} />
        </Toolbar>
        {data && data.rows.length === 0 ? (
          <EmptyState icon={Receipt} title="Nothing recorded yet" text="Record gas, repairs, rent and other costs here to see them in the profit and loss." />
        ) : (
          <table className="ui-table" data-testid="cash-book">
            <thead>
              <tr>
                <th>Day</th>
                <th>What</th>
                <th>Paid from</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((r) => (
                <tr key={r.id} className={r.voided ? 'muted' : undefined}>
                  <td>{r.date}</td>
                  <td>
                    <strong>{r.kind === 'TOP_UP' ? 'Petty cash top-up' : r.category}</strong>
                    {r.payee && <span className="muted"> · {r.payee}</span>}
                    {r.voided && <Badge tone="danger"> removed</Badge>}
                    {(r.note || r.voidReason) && <div className="muted">{r.voidReason ?? r.note}</div>}
                  </td>
                  <td>{METHOD[r.method]}</td>
                  <td className="num">{r.kind === 'TOP_UP' ? `+${money(r.amountMinor)}` : money(r.amountMinor)}</td>
                  <td className="num">{!r.voided && <RowMenu items={[{ label: 'Remove', danger: true, onClick: () => void remove(r.id) }]} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Drawer
        open={!!form}
        title={form?.kind === 'TOP_UP' ? 'Top up petty cash' : 'New expense'}
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={amount === null || (form?.kind === 'EXPENSE' && !form.categoryId)} onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            {form.kind === 'EXPENSE' && (
              <Field label="Category" wide>
                <select aria-label="Category" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  {active.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <FieldRow>
              <Field label="Amount">
                <input aria-label="Amount" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
              </Field>
              <Field label="Day">
                <input aria-label="Day" type="date" max={dayKey()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </Field>
              <Field label={form.kind === 'TOP_UP' ? 'From' : 'Paid from'}>
                <select aria-label="Paid from" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as ExpenseForm['method'] })}>
                  {(form.kind === 'TOP_UP' ? ['BANK', 'CARD'] : ['PETTY_CASH', 'BANK', 'CARD']).map((m) => (
                    <option key={m} value={m}>
                      {METHOD[m]}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldRow>
            {form.kind === 'EXPENSE' && (
              <Field label="Paid to" wide>
                <input aria-label="Paid to" maxLength={100} value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} />
              </Field>
            )}
            <Field label="Note" wide>
              <input aria-label="Note" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </>
  );
}

interface SettlementForm {
  salesDate: string;
  receivedOn: string;
  provider: string;
  amount: string;
  fee: string;
  reference: string;
}

function SettlementsPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: Money; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const [data, setData] = useState<Settlements | null>(null);
  const [form, setForm] = useState<SettlementForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<Settlements>('get', `/branches/${branchId}/settlements?${range(days)}`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, days, onError]);
  useEffect(load, [load]);
  const amount = form ? toMinor(form.amount, true) : null;
  const fee = form ? (form.fee ? toMinor(form.fee, true) : 0) : null;
  const save = async () => {
    if (!form || amount === null || fee === null) return;
    setProblem(null);
    try {
      await dfApi('post', `/branches/${branchId}/settlements`, tenantId, { salesDate: form.salesDate, receivedOn: form.receivedOn, provider: form.provider, amountMinor: amount, feeMinor: fee, reference: form.reference || null });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const tone = { WAITING: 'neutral', MATCHED: 'success', DIFFERENT: 'danger' } as const;
  const label = { WAITING: 'Waiting', MATCHED: 'Matched', DIFFERENT: 'Different' };
  return (
    <Panel
      title="Card settlements"
      description="Card sales each day against what the card company paid into the bank. Record each payment with its fee; any difference left is money to chase."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ salesDate: dayKey(1), receivedOn: dayKey(), provider: '', amount: '', fee: '', reference: '' })}>
          <Plus size={14} /> Record payment
        </button>
      }
      flush
    >
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
        {data && (
          <span className="muted">
            Card sales {money(data.totals.cardSalesMinor)}, paid in {money(data.totals.settledMinor)}, fees {money(data.totals.feeMinor)}
          </span>
        )}
      </Toolbar>
      {data && data.byDay.length === 0 ? (
        <EmptyState icon={CreditCard} title="No card sales in this period" />
      ) : (
        <table className="ui-table" data-testid="settlements">
          <thead>
            <tr>
              <th>Sales day</th>
              <th className="num">Card sales</th>
              <th className="num">Paid in</th>
              <th className="num">Fees</th>
              <th className="num">Difference</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.byDay.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td className="num">{money(d.cardSalesMinor)}</td>
                <td className="num">{money(d.settledMinor)}</td>
                <td className="num">{money(d.feeMinor)}</td>
                <td className="num">{money(d.differenceMinor)}</td>
                <td>
                  <Badge tone={tone[d.status]}>{label[d.status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.settlements.length > 0 && (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Received</th>
              <th>From</th>
              <th>For sales on</th>
              <th className="num">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.settlements.map((s) => (
              <tr key={s.id} className={s.voided ? 'muted' : undefined}>
                <td>{s.receivedOn}</td>
                <td>
                  {s.provider}
                  {s.reference && <span className="muted"> · {s.reference}</span>}
                  {s.voided && <Badge tone="danger"> removed</Badge>}
                </td>
                <td>{s.salesDate}</td>
                <td className="num">{money(s.amountMinor)}</td>
                <td className="num">
                  {!s.voided && (
                    <RowMenu
                      items={[
                        {
                          label: 'Remove',
                          danger: true,
                          onClick: () =>
                            void dfApi('post', `/settlements/${s.id}/void`, tenantId)
                              .then(load)
                              .catch((e: unknown) => onError(errText(e))),
                        },
                      ]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title="Record a card payment"
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={amount === null || fee === null || !form?.provider.trim()} onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            <FieldRow>
              <Field label="For card sales on">
                <input aria-label="Sales day" type="date" value={form.salesDate} onChange={(e) => setForm({ ...form, salesDate: e.target.value })} />
              </Field>
              <Field label="Received on">
                <input aria-label="Received on" type="date" value={form.receivedOn} onChange={(e) => setForm({ ...form, receivedOn: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Card company or bank" wide>
              <input aria-label="Card company" maxLength={60} value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Paid in">
                <input aria-label="Paid in" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
              </Field>
              <Field label="Fee taken">
                <input aria-label="Fee" inputMode="decimal" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Reference" wide>
              <input aria-label="Reference" maxLength={100} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

function DailyPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: Money; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('7');
  const [data, setData] = useState<Daily | null>(null);
  useEffect(() => {
    let live = true;
    dfApi<Daily>('get', `/reports/daily-finance?${range(days)}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => live && setData(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, days, onError]);
  return (
    <Panel title="Day by day" description="Sales, how customers paid, and what was spent, for each trading day." flush>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      {data && data.days.length === 0 ? (
        <EmptyState icon={Receipt} title="Nothing in this period" />
      ) : (
        <table className="ui-table" data-testid="daily-finance">
          <thead>
            <tr>
              <th>Day</th>
              <th className="num">Sales</th>
              <th className="num">Cash</th>
              <th className="num">Card</th>
              <th className="num">Vouchers</th>
              <th className="num">Refunds</th>
              <th className="num">Spent</th>
            </tr>
          </thead>
          <tbody>
            {data?.days.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td className="num">{money(d.salesMinor)}</td>
                <td className="num">{money(d.cashMinor)}</td>
                <td className="num">{money(d.cardMinor)}</td>
                <td className="num">{money(d.voucherMinor)}</td>
                <td className="num">{money(d.refundsMinor)}</td>
                <td className="num">{money(d.expensesMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function PnlPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: Money; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const [p, setP] = useState<Pnl | null>(null);
  useEffect(() => {
    let live = true;
    dfApi<Pnl>('get', `/reports/profit-and-loss?${range(days)}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => live && setP(r))
      .catch((e: unknown) => live && onError(errText(e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, days, onError]);
  const row = (label: string, minor: number, strong = false, minus = false) => (
    <tr>
      <td>{strong ? <strong>{label}</strong> : label}</td>
      <td className="num">{strong ? <strong>{money(minor)}</strong> : `${minus ? '−' : ''}${money(minor)}`}</td>
    </tr>
  );
  return (
    <Panel title="Profit and loss (estimate)" description="Sales without tax, less what the food cost and what was spent. A guide for running the restaurant; your accountant's figures are the ones to file." flush>
      <Toolbar>
        <DaysTabs value={days} onChange={setDays} />
      </Toolbar>
      {p && (
        <>
          <StatGrid>
            <StatCard label="Sales without tax" value={money(p.netSalesMinor)} />
            <StatCard label="Profit" value={money(p.netProfitMinor)} hint={p.marginBp === null ? undefined : `${(p.marginBp / 100).toFixed(1)}% of sales`} />
          </StatGrid>
          <table className="ui-table" data-testid="pnl">
            <tbody>
              {row('Sales (with tax)', p.salesMinor)}
              {row('Tax collected', p.taxMinor, false, true)}
              {p.refundsMinor > 0 && row('Refunds', p.refundsMinor, false, true)}
              {row('Sales without tax', p.netSalesMinor, true)}
              {row(p.costOfSalesSource === 'STOCK_USED' ? 'Food and drink used (from stock)' : 'Food and drink used (no stock records yet)', p.costOfSalesMinor, false, true)}
              {row('Gross profit', p.grossProfitMinor, true)}
              {p.expenses.map((e) => (
                <tr key={e.name}>
                  <td className="muted">{e.name}</td>
                  <td className="num">−{money(e.amountMinor)}</td>
                </tr>
              ))}
              {row('Profit', p.netProfitMinor, true)}
            </tbody>
          </table>
        </>
      )}
    </Panel>
  );
}

type Tab = 'book' | 'cards' | 'daily' | 'pnl' | 'accounting';

/** Phase 5: the cash book, card settlements, daily finance and a simple profit and loss. */
export const FinancePage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('book');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const needsBranch = tab === 'book' || tab === 'cards';
  return (
    <div className="ui-page">
      <PageHeader title="Finance" description="Expenses and petty cash, card payments into the bank, and how much the restaurant made." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'book', label: 'Cash book' },
          { id: 'cards', label: 'Card settlements' },
          { id: 'daily', label: 'Day by day' },
          { id: 'pnl', label: 'Profit and loss' },
          { id: 'accounting', label: 'Accounting export' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId && tab === 'accounting' && (
        <FeatureGate feature="accounting.integration" name="Accounting integration">
          <AccountingPanel tenantId={tenantId} branchId={branchId ?? ''} money={money} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab !== 'accounting' && (
        <FeatureGate feature="finance.advanced" name="Petty cash and profit">
          {needsBranch && !branchId ? (
            <EmptyState icon={Wallet} title="Choose a branch" text="The cash book and card payments belong to a branch: pick one in the top bar." />
          ) : (
            <>
              {tab === 'book' && <CashBookPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
              {tab === 'cards' && <SettlementsPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
              {tab === 'daily' && <DailyPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
              {tab === 'pnl' && <PnlPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
            </>
          )}
        </FeatureGate>
      )}
    </div>
  );
};
