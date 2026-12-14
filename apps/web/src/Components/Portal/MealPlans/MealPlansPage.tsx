import { useCallback, useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, Toolbar } from '../UI/ui';

interface Plan {
  id: string;
  name: string;
  description: string | null;
  meals: number;
  validDays: number;
  priceMinor: number;
  active: boolean;
}
type State = 'ACTIVE' | 'AWAITING_PAYMENT' | 'EXPIRED' | 'NOT_STARTED' | 'USED_UP' | 'CANCELLED';
interface Sub {
  id: string;
  number: string;
  planName: string;
  customerName: string;
  customerPhone: string;
  mealsTotal: number;
  mealsUsed: number;
  mealsLeft: number;
  paidMinor: number;
  startsOn: string;
  endsOn: string;
  state: State;
  autoRenew: boolean;
  renewalOf: string | null;
  dueMinor: number;
}
interface Use {
  id: string;
  at: string;
  branchCode: string;
  meals: number;
  note: string | null;
  reversed: boolean;
  isReversal: boolean;
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const STATE: Record<State, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  AWAITING_PAYMENT: { label: 'Renewal to pay', tone: 'warning' },
  NOT_STARTED: { label: 'Starts later', tone: 'warning' },
  USED_UP: { label: 'All used', tone: 'neutral' },
  EXPIRED: { label: 'Ended', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};
type PlanForm = { id: string | null; name: string; description: string; meals: string; validDays: string; price: string; active: boolean };
type SellForm = { planId: string; customerName: string; customerPhone: string; paid: string; paymentMethod: 'CASH' | 'CARD' | 'BANK'; paymentReference: string; startsOn: string; autoRenew: boolean };

/** Phase 7: prepaid meal plans. Sell a plan, then tick off each meal the customer takes. */
export const MealPlansPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm | null>(null);
  const [sellForm, setSellForm] = useState<SellForm | null>(null);
  const [open, setOpen] = useState<{ sub: Sub; uses: Use[] } | null>(null);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Plan[]>('get', '/meal-plans', tenantId)
      .then(setPlans)
      .catch((e: unknown) => setError(errText(e)));
    if (branchId)
      dfApi<Sub[]>('get', `/branches/${branchId}/meal-plan-subscriptions${query ? `?q=${encodeURIComponent(query)}` : ''}`, tenantId)
        .then(setSubs)
        .catch((e: unknown) => setError(errText(e)));
  }, [tenantId, branchId, query]);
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
  const toMinor = (v: string) => Math.round(Number(v || 0) * 100);
  const savePlan = async () => {
    if (!planForm || !tenantId) return;
    const body = { name: planForm.name, description: planForm.description || null, meals: Number(planForm.meals), validDays: Number(planForm.validDays), priceMinor: toMinor(planForm.price), active: planForm.active };
    if (await act(() => (planForm.id ? dfApi('put', `/meal-plans/${planForm.id}`, tenantId, body) : dfApi('post', '/meal-plans', tenantId, body)))) setPlanForm(null);
  };
  const sell = async () => {
    if (!sellForm || !tenantId || !branchId) return;
    const body = { ...sellForm, paidMinor: toMinor(sellForm.paid), paymentReference: sellForm.paymentReference || null, startsOn: sellForm.startsOn || null };
    if (await act(() => dfApi('post', `/branches/${branchId}/meal-plan-subscriptions`, tenantId, body), `Plan sold to ${sellForm.customerName}.`)) setSellForm(null);
  };
  const openSub = async (sub: Sub) => {
    if (!tenantId) return;
    try {
      setOpen({ sub, uses: await dfApi<Use[]>('get', `/meal-plan-subscriptions/${sub.id}/uses`, tenantId) });
    } catch (e) {
      setError(errText(e));
    }
  };
  const takeMeal = (sub: Sub) => act(() => dfApi('post', `/meal-plan-subscriptions/${sub.id}/use`, tenantId!, { branchId, meals: 1 }), `One meal recorded for ${sub.customerName}. ${sub.mealsLeft - 1} left.`);
  const reverse = async (u: Use) => {
    const reason = window.prompt('Why put this right? For example: tapped twice');
    if (!reason?.trim() || !open) return;
    if (await act(() => dfApi('post', `/meal-plan-uses/${u.id}/reverse`, tenantId!, { reason }))) void openSub(open.sub);
  };
  const cancel = (sub: Sub) => {
    const reason = window.prompt(`Cancel ${sub.number} for ${sub.customerName}? Say why (for example: refunded).`);
    if (reason?.trim()) void act(() => dfApi('post', `/meal-plan-subscriptions/${sub.id}/cancel`, tenantId!, { reason }), 'Plan cancelled.');
  };
  const setRenew = (sub: Sub, on: boolean) => act(() => dfApi('post', `/meal-plan-subscriptions/${sub.id}/auto-renew`, tenantId!, { autoRenew: on }), on ? `${sub.number} will renew by itself.` : `${sub.number} will not renew.`);
  const [paying, setPaying] = useState<{ sub: Sub; paid: string; method: 'CASH' | 'CARD' | 'BANK'; reference: string } | null>(null);
  const payRenewal = async () => {
    if (!paying || !tenantId) return;
    if (await act(() => dfApi('post', `/meal-plan-subscriptions/${paying.sub.id}/pay`, tenantId, { paidMinor: toMinor(paying.paid), paymentMethod: paying.method, paymentReference: paying.reference || null }), `Renewal ${paying.sub.number} paid. The meals can be used now.`)) setPaying(null);
  };
  const active = plans?.filter((p) => p.active) ?? [];

  return (
    <div className="ui-page">
      <PageHeader
        title="Meal plans"
        description="Sell prepaid bundles of meals, then record each meal the customer takes at any of your branches."
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setPlanForm({ id: null, name: '', description: '', meals: '20', validDays: '30', price: '', active: true })}>
              <Plus size={16} /> New plan
            </button>{' '}
            <button type="button" className="btn btn-primary" disabled={!active.length || !branchId} onClick={() => setSellForm({ planId: active[0]?.id ?? '', customerName: '', customerPhone: '', paid: active[0] ? String(active[0].priceMinor / 100) : '', paymentMethod: 'CASH', paymentReference: '', startsOn: '', autoRenew: false })}>
              Sell a plan
            </button>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      <FeatureGate feature="meal_plans.basic" name="Meal plans">
        <Panel title="Plans you sell" flush>
          {plans && plans.length === 0 ? (
            <EmptyState title="No plans yet" text="For example: 20 lunches to use within 30 days." />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th className="num">Meals</th>
                  <th className="num">Valid for</th>
                  <th className="num">Price</th>
                  <th className="num">Price a meal</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans?.map((p) => (
                  <tr key={p.id} className={p.active ? undefined : 'muted'}>
                    <td>
                      <strong>{p.name}</strong> {!p.active && <Badge>Not sold</Badge>}
                      {p.description && <div className="muted">{p.description}</div>}
                    </td>
                    <td className="num">{p.meals}</td>
                    <td className="num">{p.validDays} days</td>
                    <td className="num">{money(p.priceMinor)}</td>
                    <td className="num">{money(Math.round(p.priceMinor / p.meals))}</td>
                    <td className="num">
                      <RowMenu items={[{ label: 'Edit', onClick: () => setPlanForm({ id: p.id, name: p.name, description: p.description ?? '', meals: String(p.meals), validDays: String(p.validDays), price: String(p.priceMinor / 100), active: p.active }) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        {!branchId ? (
          <Notice>Choose a branch at the top to see the plans sold there.</Notice>
        ) : (
          <Panel title="Customers' plans" description="Search by phone number or plan number to find a plan sold at any branch." flush>
            <Toolbar>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setQuery(search.trim());
                }}
              >
                <input type="search" placeholder="Phone or MP-00001" aria-label="Search plans" value={search} onChange={(e) => setSearch(e.target.value)} />{' '}
                <button type="submit" className="btn btn-outline btn-sm">
                  <Search size={14} /> Find
                </button>
              </form>
            </Toolbar>
            {subs && subs.length === 0 ? (
              <EmptyState title={query ? 'No plan found' : 'No plans sold at this branch yet'} />
            ) : (
              <table className="ui-table" data-testid="meal-subs">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Plan</th>
                    <th className="num">Meals left</th>
                    <th>Valid</th>
                    <th>State</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {subs?.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.customerName}</strong>
                        <div className="muted">{s.customerPhone}</div>
                      </td>
                      <td>
                        {s.planName}
                        <div className="muted">{s.number}</div>
                      </td>
                      <td className="num">
                        <strong>{s.mealsLeft}</strong> <span className="muted">of {s.mealsTotal}</span>
                      </td>
                      <td className="muted">
                        {s.startsOn} to {s.endsOn}
                      </td>
                      <td>
                        <Badge tone={STATE[s.state].tone}>{STATE[s.state].label}</Badge>
                        {s.state === 'AWAITING_PAYMENT' && <div className="muted">{money(s.dueMinor)} to pay</div>}
                        {s.autoRenew && s.state !== 'AWAITING_PAYMENT' && <div className="muted">Renews by itself</div>}
                      </td>
                      <td className="num">
                        {s.state === 'AWAITING_PAYMENT' ? (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => setPaying({ sub: s, paid: String(s.dueMinor / 100), method: 'CASH', reference: '' })}>
                            Take payment
                          </button>
                        ) : (
                          <button type="button" className="btn btn-success btn-sm" disabled={s.state !== 'ACTIVE'} onClick={() => void takeMeal(s)}>
                            Use 1 meal
                          </button>
                        )}{' '}
                        <RowMenu
                          items={[
                            { label: 'Meals taken', onClick: () => void openSub(s) },
                            ...(s.state !== 'CANCELLED' ? [{ label: s.autoRenew ? 'Stop renewing' : 'Renew by itself', onClick: () => void setRenew(s, !s.autoRenew) }] : []),
                            ...(s.state !== 'CANCELLED' ? [{ label: 'Cancel plan', danger: true, onClick: () => cancel(s) }] : []),
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        )}
      </FeatureGate>

      <Drawer
        open={!!planForm}
        title={planForm?.id ? 'Edit plan' : 'New plan'}
        description="Changes apply to plans sold from now on. Plans already sold keep their meals and dates."
        onClose={() => setPlanForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!planForm?.name.trim() || !(Number(planForm.meals) > 0) || !(Number(planForm.validDays) > 0)} onClick={() => void savePlan()}>
            Save plan
          </button>
        }
      >
        {planForm && (
          <>
            <Field label="Name">
              <input maxLength={80} value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} placeholder="20 lunches" />
            </Field>
            <Field label="What it includes">
              <input maxLength={300} value={planForm.description} onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })} placeholder="Rice and curry or kottu, with a drink" />
            </Field>
            <FieldRow>
              <Field label="Meals">
                <input type="number" min={1} max={1000} value={planForm.meals} onChange={(e) => setPlanForm({ ...planForm, meals: e.target.value })} />
              </Field>
              <Field label="Valid for (days)">
                <input type="number" min={1} max={366} value={planForm.validDays} onChange={(e) => setPlanForm({ ...planForm, validDays: e.target.value })} />
              </Field>
              <Field label={`Price (${currency})`}>
                <input type="number" min={0} step="0.01" value={planForm.price} onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })} />
              </Field>
            </FieldRow>
            <label className="ui-check">
              <input type="checkbox" checked={planForm.active} onChange={(e) => setPlanForm({ ...planForm, active: e.target.checked })} /> Still sold
            </label>
          </>
        )}
      </Drawer>

      <Drawer
        open={!!sellForm}
        title="Sell a meal plan"
        description="Take the payment at the till as usual so the customer gets a receipt. This records the plan and the meals."
        onClose={() => setSellForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!sellForm?.customerName.trim() || (sellForm?.customerPhone.replace(/\D/g, '').length ?? 0) < 7} onClick={() => void sell()}>
            Sell plan
          </button>
        }
      >
        {sellForm && (
          <>
            <Field label="Plan">
              <select
                value={sellForm.planId}
                onChange={(e) => {
                  const p = active.find((x) => x.id === e.target.value);
                  setSellForm({ ...sellForm, planId: e.target.value, paid: p ? String(p.priceMinor / 100) : sellForm.paid });
                }}
              >
                {active.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}: {p.meals} meals, {money(p.priceMinor)}
                  </option>
                ))}
              </select>
            </Field>
            <FieldRow>
              <Field label="Customer name">
                <input maxLength={120} value={sellForm.customerName} onChange={(e) => setSellForm({ ...sellForm, customerName: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input maxLength={30} inputMode="tel" value={sellForm.customerPhone} onChange={(e) => setSellForm({ ...sellForm, customerPhone: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={`Paid (${currency})`}>
                <input type="number" min={0} step="0.01" value={sellForm.paid} onChange={(e) => setSellForm({ ...sellForm, paid: e.target.value })} />
              </Field>
              <Field label="Paid by">
                <select value={sellForm.paymentMethod} onChange={(e) => setSellForm({ ...sellForm, paymentMethod: e.target.value as SellForm['paymentMethod'] })}>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK">Bank transfer</option>
                </select>
              </Field>
              <Field label="Starts on" hint="Leave empty for today">
                <input type="date" value={sellForm.startsOn} onChange={(e) => setSellForm({ ...sellForm, startsOn: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Receipt or transfer reference">
              <input maxLength={60} value={sellForm.paymentReference} onChange={(e) => setSellForm({ ...sellForm, paymentReference: e.target.value })} />
            </Field>
            <label className="ui-check">
              <input type="checkbox" checked={sellForm.autoRenew} onChange={(e) => setSellForm({ ...sellForm, autoRenew: e.target.checked })} /> Renew by itself. The next period is set up 3 days before this one ends (or when the meals run out) and waits for payment here.
            </label>
          </>
        )}
      </Drawer>

      <Drawer
        open={!!paying}
        title={paying ? `Renewal ${paying.sub.number}` : ''}
        description={paying ? `${paying.sub.customerName}, ${paying.sub.planName}. Take the payment at the till as usual so the customer gets a receipt.` : undefined}
        onClose={() => setPaying(null)}
        footer={
          <button type="button" className="btn btn-primary" onClick={() => void payRenewal()}>
            Record payment
          </button>
        }
      >
        {paying && (
          <FieldRow>
            <Field label={`Paid (${currency})`}>
              <input type="number" min={0} step="0.01" value={paying.paid} onChange={(e) => setPaying({ ...paying, paid: e.target.value })} />
            </Field>
            <Field label="Paid by">
              <select value={paying.method} onChange={(e) => setPaying({ ...paying, method: e.target.value as 'CASH' | 'CARD' | 'BANK' })}>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK">Bank transfer</option>
              </select>
            </Field>
            <Field label="Reference">
              <input maxLength={60} value={paying.reference} onChange={(e) => setPaying({ ...paying, reference: e.target.value })} />
            </Field>
          </FieldRow>
        )}
      </Drawer>

      <Drawer open={!!open} title={open ? `${open.sub.number} · ${open.sub.customerName}` : ''} description={open ? `${open.sub.planName}. ${open.sub.mealsLeft} of ${open.sub.mealsTotal} meals left.` : undefined} onClose={() => setOpen(null)}>
        {open && open.uses.length === 0 && <EmptyState title="No meals taken yet" />}
        {open && open.uses.length > 0 && (
          <table className="ui-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Branch</th>
                <th className="num">Meals</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {open.uses.map((u) => (
                <tr key={u.id} className={u.reversed ? 'muted' : undefined}>
                  <td>
                    {new Date(u.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    {u.note && <div className="muted">{u.note}</div>}
                  </td>
                  <td>{u.branchCode}</td>
                  <td className="num">{u.isReversal ? `${u.meals} (put right)` : u.meals}</td>
                  <td className="num">
                    {!u.isReversal && !u.reversed && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => void reverse(u)}>
                        Put right
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Drawer>
    </div>
  );
};
