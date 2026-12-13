import { useCallback, useEffect, useState } from 'react';
import { Gift, Pencil, Plus } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useCatalog } from '../Promotions/catalog';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Panel, RowMenu } from '../UI/ui';
import { money, toMinor } from '../UI/format';

type RewardKind = 'FREE_ITEM' | 'AMOUNT_OFF';

export interface LoyaltyReward {
  id: string;
  name: string;
  description: string;
  kind: RewardKind;
  pointsCost: number;
  productId: string | null;
  amountMinor: number | null;
  branchIds: string[];
  tierKeys: string[];
  active: boolean;
  sortOrder: number;
}

interface Form {
  name: string;
  description: string;
  kind: RewardKind;
  points: string;
  productId: string;
  amount: string;
  branchIds: string[];
  tierKeys: string[];
  active: boolean;
}

const empty: Form = { name: '', description: '', kind: 'FREE_ITEM', points: '100', productId: '', amount: '', branchIds: [], tierKeys: [], active: true };

const toForm = (r: LoyaltyReward): Form => ({
  name: r.name,
  description: r.description,
  kind: r.kind,
  points: String(r.pointsCost),
  productId: r.productId ?? '',
  amount: r.amountMinor ? String(r.amountMinor / 100) : '',
  branchIds: r.branchIds,
  tierKeys: r.tierKeys,
  active: r.active,
});

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Rewards catalogue on the loyalty page: what customers can buy with points at the till. */
export function LoyaltyRewardsPanel({ tenantId, currency, tiers, onError }: { tenantId: string; currency: string; tiers: { key: string; name: string }[]; onError: (e: string) => void }) {
  const catalog = useCatalog(tenantId);
  const [rewards, setRewards] = useState<LoyaltyReward[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    dfApi<LoyaltyReward[]>('get', '/loyalty/rewards', tenantId)
      .then(setRewards)
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);

  const productName = (id: string | null) => catalog?.products.find((p) => p.id === id)?.name ?? 'An item no longer on the menu';
  const gives = (r: LoyaltyReward) => (r.kind === 'FREE_ITEM' ? `Free ${productName(r.productId)}` : `${money(r.amountMinor ?? 0, currency)} off the bill`);
  const who = (r: LoyaltyReward) =>
    [r.tierKeys.length ? r.tierKeys.map((k) => tiers.find((t) => t.key === k)?.name ?? k).join(', ') : null, r.branchIds.length ? `${r.branchIds.length} branch${r.branchIds.length === 1 ? '' : 'es'}` : null].filter(Boolean).join(' · ') || 'Everyone';

  const body = (f: Form) => ({
    name: f.name.trim(),
    description: f.description.trim(),
    kind: f.kind,
    pointsCost: Number(f.points) || 0,
    productId: f.kind === 'FREE_ITEM' ? f.productId || null : null,
    amountMinor: f.kind === 'AMOUNT_OFF' ? (toMinor(f.amount) ?? null) : null,
    branchIds: f.branchIds,
    tierKeys: f.tierKeys,
    active: f.active,
  });

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setProblem(null);
    try {
      if (editing.id) await dfApi('patch', `/loyalty/rewards/${editing.id}`, tenantId, body(editing.form));
      else await dfApi('post', '/loyalty/rewards', tenantId, body(editing.form));
      setEditing(null);
      load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (r: LoyaltyReward, active: boolean) => {
    try {
      await dfApi('patch', `/loyalty/rewards/${r.id}`, tenantId, { ...body(toForm(r)), active });
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  const archive = async (r: LoyaltyReward) => {
    if (!window.confirm(`Archive "${r.name}"? Rewards already used stay on the bills.`)) return;
    try {
      await dfApi('delete', `/loyalty/rewards/${r.id}`, tenantId);
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  const f = editing?.form;
  const set = (change: Partial<Form>) => editing && setEditing({ ...editing, form: { ...editing.form, ...change } });
  const ready = !!f && f.name.trim().length > 1 && Number(f.points) > 0 && (f.kind === 'FREE_ITEM' ? !!f.productId : (toMinor(f.amount) ?? 0) > 0);

  return (
    <Panel
      title="Rewards"
      description="What customers can get for their points. The cashier sees the rewards a customer can afford on the till; a free item must be on the order first."
      actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing({ id: null, form: { ...empty } })}>
          <Plus size={16} />
          Add reward
        </button>
      }
      flush
    >
      {rewards === null ? null : rewards.length === 0 ? (
        <EmptyState icon={Gift} title="No rewards yet" text="Customers can still use points as money off, at the value set above." />
      ) : (
        <table className="ui-table" data-testid="loyalty-rewards">
          <thead>
            <tr>
              <th>Reward</th>
              <th className="num">Points</th>
              <th>For</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rewards.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.name}</strong>
                  <div className="muted small">{gives(r)}</div>
                </td>
                <td className="num">{r.pointsCost.toLocaleString()}</td>
                <td>{who(r)}</td>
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
        title={editing?.id ? 'Edit reward' : 'New reward'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !ready} onClick={() => void save()}>
              Save reward
            </button>
          </>
        }
      >
        {f && (
          <>
            <ErrorBanner error={problem} onClose={() => setProblem(null)} />
            <Field label="Name" hint="Shown to the cashier and on the receipt, e.g. Free dessert.">
              <input aria-label="Reward name" maxLength={60} value={f.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Note (optional)">
              <input aria-label="Reward note" maxLength={200} value={f.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Reward">
                <select aria-label="Reward kind" value={f.kind} onChange={(e) => set({ kind: e.target.value as RewardKind })}>
                  <option value="FREE_ITEM">A free item</option>
                  <option value="AMOUNT_OFF">An amount off the bill</option>
                </select>
              </Field>
              <Field label="Points needed">
                <input aria-label="Points needed" inputMode="numeric" value={f.points} onChange={(e) => set({ points: e.target.value.replace(/\D/g, '') })} />
              </Field>
            </FieldRow>
            {f.kind === 'FREE_ITEM' ? (
              <Field label="Free item" hint="The price of one is taken off. Sizes and add-ons are charged as usual.">
                <select aria-label="Free item" value={f.productId} onChange={(e) => set({ productId: e.target.value })}>
                  <option value="">Choose an item</option>
                  {catalog?.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label={`Amount off (${currency})`} hint="Never more than the bill.">
                <input aria-label="Amount off" inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
              </Field>
            )}
            {tiers.length > 0 && (
              <Field label="Only for tiers" hint="None ticked = every customer in the programme.">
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
            <label className="cust-check">
              <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
              On (shown on the tills)
            </label>
          </>
        )}
      </Drawer>
    </Panel>
  );
}
