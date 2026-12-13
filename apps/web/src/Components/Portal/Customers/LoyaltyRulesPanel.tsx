import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Sparkles } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useCatalog } from '../Promotions/catalog';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Panel, RowMenu } from '../UI/ui';
import { money, toMinor } from '../UI/format';

export type RuleKind = 'MULTIPLIER' | 'PRODUCT_BONUS' | 'BIRTHDAY' | 'FIRST_PURCHASE' | 'FIXED_BONUS';

export interface LoyaltyRule {
  id: string;
  name: string;
  kind: RuleKind;
  active: boolean;
  multiplierBp: number | null;
  bonusPoints: number | null;
  productIds: string[];
  categoryIds: string[];
  branchIds: string[];
  tierKeys: string[];
  startsOn: string | null;
  endsOn: string | null;
  days: number[];
  windowDays: number | null;
  minSpendMinor: number;
}

const KINDS: { id: RuleKind; label: string; hint: string }[] = [
  { id: 'MULTIPLIER', label: 'Points x N', hint: 'e.g. double points at weekends.' },
  { id: 'PRODUCT_BONUS', label: 'Bonus for items', hint: 'Extra points for each item or category bought.' },
  { id: 'BIRTHDAY', label: 'Birthday bonus', hint: 'Once a year, on an order near the birthday saved on the customer.' },
  { id: 'FIRST_PURCHASE', label: 'First order bonus', hint: "Extra points on a customer's first paid order." },
  { id: 'FIXED_BONUS', label: 'Bonus per order', hint: 'Extra points on every order, e.g. on an event day.' },
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Form {
  name: string;
  kind: RuleKind;
  active: boolean;
  rate: string;
  bonus: string;
  productIds: string[];
  categoryIds: string[];
  branchIds: string[];
  tierKeys: string[];
  startsOn: string;
  endsOn: string;
  days: number[];
  windowDays: string;
  minSpend: string;
}

const empty: Form = { name: '', kind: 'MULTIPLIER', active: true, rate: '2', bonus: '10', productIds: [], categoryIds: [], branchIds: [], tierKeys: [], startsOn: '', endsOn: '', days: [], windowDays: '7', minSpend: '' };

const toForm = (r: LoyaltyRule): Form => ({
  name: r.name,
  kind: r.kind,
  active: r.active,
  rate: r.multiplierBp ? String(r.multiplierBp / 10000) : '2',
  bonus: r.bonusPoints ? String(r.bonusPoints) : '10',
  productIds: r.productIds,
  categoryIds: r.categoryIds,
  branchIds: r.branchIds,
  tierKeys: r.tierKeys,
  startsOn: r.startsOn ?? '',
  endsOn: r.endsOn ?? '',
  days: r.days,
  windowDays: String(r.windowDays ?? 7),
  minSpend: r.minSpendMinor ? String(r.minSpendMinor / 100) : '',
});

/** What the rule gives, in a few words, for the list. */
function ruleSummary(r: LoyaltyRule): string {
  const what = r.kind === 'MULTIPLIER' ? `Points x${(r.multiplierBp ?? 10000) / 10000}` : `+${r.bonusPoints ?? 0} points${r.kind === 'PRODUCT_BONUS' ? ' per item' : ''}`;
  const when = [r.days.length && r.days.length < 7 ? r.days.map((d) => DAYS[d]).join(', ') : null, r.startsOn || r.endsOn ? `${r.startsOn ?? '…'} to ${r.endsOn ?? '…'}` : null].filter(Boolean).join(' · ');
  return when ? `${what} · ${when}` : what;
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Bonus rules on the loyalty page: list, add, edit, switch off, archive. */
export function LoyaltyRulesPanel({ tenantId, currency, tiers, combine, onError }: { tenantId: string; currency: string; tiers: { key: string; name: string }[]; combine: 'HIGHEST' | 'ADD'; onError: (e: string) => void }) {
  const catalog = useCatalog(tenantId);
  const [rules, setRules] = useState<LoyaltyRule[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    dfApi<LoyaltyRule[]>('get', '/loyalty/rules', tenantId)
      .then(setRules)
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);

  const body = (f: Form) => ({
    name: f.name.trim(),
    kind: f.kind,
    active: f.active,
    multiplierBp: f.kind === 'MULTIPLIER' ? Math.round(Number(f.rate) * 10000) || 0 : null,
    bonusPoints: f.kind === 'MULTIPLIER' ? null : Number(f.bonus) || 0,
    productIds: f.kind === 'PRODUCT_BONUS' ? f.productIds : [],
    categoryIds: f.kind === 'PRODUCT_BONUS' ? f.categoryIds : [],
    branchIds: f.branchIds,
    tierKeys: f.tierKeys,
    startsOn: f.startsOn || null,
    endsOn: f.endsOn || null,
    days: [...f.days].sort(),
    windowDays: f.kind === 'BIRTHDAY' ? Number(f.windowDays) || 0 : null,
    minSpendMinor: toMinor(f.minSpend) ?? 0,
  });

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setProblem(null);
    try {
      if (editing.id) await dfApi('patch', `/loyalty/rules/${editing.id}`, tenantId, body(editing.form));
      else await dfApi('post', '/loyalty/rules', tenantId, body(editing.form));
      setEditing(null);
      load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (r: LoyaltyRule, active: boolean) => {
    try {
      await dfApi('patch', `/loyalty/rules/${r.id}`, tenantId, { ...r, id: undefined, active });
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  const archive = async (r: LoyaltyRule) => {
    if (!window.confirm(`Archive "${r.name}"? Points it already gave stay.`)) return;
    try {
      await dfApi('delete', `/loyalty/rules/${r.id}`, tenantId);
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  const f = editing?.form;
  const set = (change: Partial<Form>) => editing && setEditing({ ...editing, form: { ...editing.form, ...change } });

  return (
    <Panel
      title="Bonus rules"
      description={`Extra points on top of the normal rate. When several rules fit one order, ${combine === 'HIGHEST' ? 'only the biggest bonus is given' : 'the bonuses are added together'} (change this in Settings). Rules apply to orders paid from now on.`}
      actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing({ id: null, form: { ...empty } })}>
          <Plus size={16} />
          Add rule
        </button>
      }
      flush
    >
      {rules === null ? null : rules.length === 0 ? (
        <EmptyState icon={Sparkles} title="No bonus rules" text="Everyone earns at the normal rate (and their tier's rate)." />
      ) : (
        <table className="ui-table" data-testid="loyalty-rules">
          <thead>
            <tr>
              <th>Rule</th>
              <th>Gives</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.name}</strong>
                  <div className="muted small">{KINDS.find((k) => k.id === r.kind)?.label}</div>
                </td>
                <td>{ruleSummary(r)}</td>
                <td>{r.active ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</td>
                <td className="num">
                  <RowMenu
                    items={[
                      { label: 'Edit', icon: Pencil, onClick: () => setEditing({ id: r.id, form: toForm(r) }) },
                      r.active ? { label: 'Switch off', onClick: () => void setActive(r, false) } : { label: 'Switch on', onClick: () => void setActive(r, true) },
                      { label: 'Archive', danger: true, onClick: () => void archive(r) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Drawer
        open={!!editing}
        title={editing?.id ? 'Edit bonus rule' : 'New bonus rule'}
        onClose={() => setEditing(null)}
        wide
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !f?.name.trim()} onClick={() => void save()}>
              Save rule
            </button>
          </>
        }
      >
        {f && (
          <>
            <ErrorBanner error={problem} onClose={() => setProblem(null)} />
            <Field label="Name" hint="Shown on the customer's points history, e.g. Double points weekend.">
              <input aria-label="Rule name" maxLength={60} value={f.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="What it does" hint={KINDS.find((k) => k.id === f.kind)?.hint}>
              <select aria-label="Rule kind" value={f.kind} onChange={(e) => set({ kind: e.target.value as RuleKind })}>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </Field>
            <FieldRow>
              {f.kind === 'MULTIPLIER' ? (
                <Field label="Points rate (x)" hint="2 = double points. Up to x10.">
                  <input aria-label="Points rate" inputMode="decimal" value={f.rate} onChange={(e) => set({ rate: e.target.value })} />
                </Field>
              ) : (
                <Field label={f.kind === 'PRODUCT_BONUS' ? 'Bonus points per item' : 'Bonus points'}>
                  <input aria-label="Bonus points" inputMode="numeric" value={f.bonus} onChange={(e) => set({ bonus: e.target.value.replace(/\D/g, '') })} />
                </Field>
              )}
              <Field label={`Only on bills of at least (${currency})`} hint="Leave empty for any bill.">
                <input aria-label="Minimum spend" inputMode="decimal" value={f.minSpend} onChange={(e) => set({ minSpend: e.target.value })} />
              </Field>
            </FieldRow>
            {f.kind === 'BIRTHDAY' && (
              <Field label="Days before or after the birthday" hint="0 = only on the day. Given once a year.">
                <input aria-label="Birthday window" inputMode="numeric" value={f.windowDays} onChange={(e) => set({ windowDays: e.target.value.replace(/\D/g, '') })} />
              </Field>
            )}
            {f.kind === 'PRODUCT_BONUS' && catalog && (
              <FieldRow>
                <Field label="Categories">
                  <div className="cust-pick">
                    {catalog.categories.map((c) => (
                      <label key={c.id} className="cust-check">
                        <input type="checkbox" checked={f.categoryIds.includes(c.id)} onChange={() => set({ categoryIds: toggle(f.categoryIds, c.id) })} />
                        {c.name}
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Items">
                  <div className="cust-pick">
                    {catalog.products.map((p) => (
                      <label key={p.id} className="cust-check">
                        <input type="checkbox" checked={f.productIds.includes(p.id)} onChange={() => set({ productIds: toggle(f.productIds, p.id) })} />
                        {p.name}
                      </label>
                    ))}
                  </div>
                </Field>
              </FieldRow>
            )}
            <FieldRow>
              <Field label="From (optional)">
                <input type="date" aria-label="Starts on" value={f.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />
              </Field>
              <Field label="Until (optional)">
                <input type="date" aria-label="Ends on" value={f.endsOn} onChange={(e) => set({ endsOn: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Days" hint="None ticked = every day.">
              <div className="cust-days">
                {DAYS.map((d, i) => (
                  <label key={d} className="cust-check">
                    <input type="checkbox" checked={f.days.includes(i)} onChange={() => set({ days: toggle(f.days, i) })} />
                    {d}
                  </label>
                ))}
              </div>
            </Field>
            {catalog && catalog.branches.length > 1 && (
              <Field label="Branches" hint="None ticked = every branch.">
                <div className="cust-days">
                  {catalog.branches.map((b) => (
                    <label key={b.id} className="cust-check">
                      <input type="checkbox" checked={f.branchIds.includes(b.id)} onChange={() => set({ branchIds: toggle(f.branchIds, b.id) })} />
                      {b.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
            {tiers.length > 0 && (
              <Field label="Tiers" hint="None ticked = every member.">
                <div className="cust-days">
                  {tiers.map((t) => (
                    <label key={t.key} className="cust-check">
                      <input type="checkbox" checked={f.tierKeys.includes(t.key)} onChange={() => set({ tierKeys: toggle(f.tierKeys, t.key) })} />
                      {t.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <label className="cust-check">
              <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
              Rule is on
            </label>
            {f.kind === 'MULTIPLIER' && <p className="muted small">Example: a {money(500000, currency)} bill that earns 50 points earns {Math.floor(50 * (Number(f.rate) || 1))} with this rule.</p>}
          </>
        )}
      </Drawer>
    </Panel>
  );
}
