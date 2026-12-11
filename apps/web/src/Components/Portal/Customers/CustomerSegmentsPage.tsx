import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, RefreshCw, UsersRound } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, RowMenu } from '../UI/ui';
import { toMinor } from '../UI/format';
import { ruleText } from './segments';
import type { Segment, SegmentRule } from './customers.types';
import './Customers.scss';

type Draft = { id: string | null; name: string; description: string; rule: SegmentRule };

const NUM_FIELDS: { key: keyof SegmentRule; label: string; hint: string; money?: boolean }[] = [
  { key: 'minOrders', label: 'At least this many paid orders', hint: 'In the period below' },
  { key: 'maxOrders', label: 'At most this many paid orders', hint: 'In the period below' },
  { key: 'minSpendMinor', label: 'Spent at least', hint: 'In the period below', money: true },
  { key: 'minAverageOrderMinor', label: 'Average order at least', hint: 'All time', money: true },
  { key: 'lastVisitWithinDays', label: 'Bought within the last (days)', hint: 'Leave empty if it does not matter' },
  { key: 'noVisitForDays', label: 'No purchase for at least (days)', hint: 'For "we miss you" groups' },
];

function NumberInput({ label, value, onChange, isMoney }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; isMoney?: boolean }) {
  const [text, setText] = useState(value == null ? '' : isMoney ? (value / 100).toFixed(2) : String(value));
  return (
    <input
      aria-label={label}
      inputMode={isMoney ? 'decimal' : 'numeric'}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        if (!t) return onChange(null);
        const n = isMoney ? toMinor(t) : Number(t);
        onChange(Number.isFinite(n) ? n : null);
      }}
    />
  );
}

/** Customer groups: who is in each, the rule, and switching groups on or off. */
export const CustomerSegmentsPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const [groups, setGroups] = useState<Segment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Segment[]>('get', '/customer-segments', tenantId)
      .then((g) => {
        setGroups(g);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await fn();
      setDone(message);
      setDraft(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!draft || !tenantId) return;
    const rule = Object.fromEntries(Object.entries(draft.rule).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)));
    const body = { name: draft.name, description: draft.description || null, rule };
    void act(() => (draft.id ? dfApi('patch', `/customer-segments/${draft.id}`, tenantId, body) : dfApi('post', '/customer-segments', tenantId, body)), `${draft.name} saved. Customers were sorted into groups again.`);
  };
  const setRule = (change: Partial<SegmentRule>) => draft && setDraft({ ...draft, rule: { ...draft.rule, ...change } });

  return (
    <div className="ui-page">
      <PageHeader
        title="Customer groups"
        description="Groups are worked out from paid orders: after every order reaches the cloud and again every night. Promotions can be limited to a group. Nobody is put in a group by hand."
        actions={
          <>
            <button type="button" className="btn btn-outline" disabled={!tenantId || busy} onClick={() => void act(() => dfApi('post', '/customer-segments/refresh', tenantId!), 'Customers were sorted into groups again.')}>
              <RefreshCw size={18} />
              Work out now
            </button>
            <button type="button" className="btn btn-primary" disabled={!tenantId} onClick={() => setDraft({ id: null, name: '', description: '', rule: { periodDays: 90 } })}>
              <Plus size={18} />
              Add group
            </button>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}
      <Panel flush>
        {!groups ? (
          <Loading />
        ) : groups.length === 0 ? (
          <EmptyState icon={UsersRound} title="No groups" />
        ) : (
          <table className="ui-table" data-testid="segment-table">
            <thead>
              <tr>
                <th>Group</th>
                <th>Who is in it</th>
                <th className="num">Customers</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.id}>
                  <td>
                    <span className="strong">{g.name}</span>
                    <div className="cust-sub">
                      {g.key}
                      {g.builtIn && <Badge>Starting group</Badge>}
                    </div>
                  </td>
                  <td>
                    {ruleText(g.rule, currency)}
                    {g.description && <div className="cust-sub">{g.description}</div>}
                  </td>
                  <td className="num">
                    {g.active ? (
                      <Link to={`/customers/all?segment=${g.key}`} className="strong">
                        {g.members}
                      </Link>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{g.active ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</td>
                  <td className="num">
                    <RowMenu
                      items={[
                        { label: 'Edit rule', onClick: () => setDraft({ id: g.id, name: g.name, description: g.description ?? '', rule: { ...g.rule } }) },
                        {
                          label: g.active ? 'Switch off' : 'Switch on',
                          onClick: () => void act(() => dfApi('patch', `/customer-segments/${g.id}`, tenantId!, { active: !g.active }), `${g.name} switched ${g.active ? 'off' : 'on'}.`),
                        },
                        ...(g.builtIn ? [] : [{ label: 'Remove', danger: true, onClick: () => void act(() => dfApi('delete', `/customer-segments/${g.id}`, tenantId!), `${g.name} removed.`) }]),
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
        open={!!draft}
        title={draft?.id ? `Edit ${draft.name}` : 'Add customer group'}
        description="A customer is in the group when every condition you fill in is true. Only paid orders count."
        onClose={() => setDraft(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !draft?.name.trim()} onClick={save}>
              Save group
            </button>
          </>
        }
      >
        {draft && (
          <>
            <Field label="Name">
              <input aria-label="Group name" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label="Note for staff (optional)">
              <input aria-label="Group note" value={draft.description} maxLength={300} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
            <Field label="Period for orders and spending">
              <select aria-label="Period" value={draft.rule.periodDays ?? ''} onChange={(e) => setRule({ periodDays: e.target.value ? (Number(e.target.value) as 30 | 90 | 365) : null })}>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
                <option value="365">Last year</option>
                <option value="">All time</option>
              </select>
            </Field>
            <FieldRow>
              {NUM_FIELDS.slice(0, 2).map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <NumberInput label={f.label} value={draft.rule[f.key] as number | null} onChange={(v) => setRule({ [f.key]: v })} />
                </Field>
              ))}
            </FieldRow>
            <FieldRow>
              {NUM_FIELDS.slice(2, 4).map((f) => (
                <Field key={f.key} label={`${f.label} (${currency})`} hint={f.hint}>
                  <NumberInput label={f.label} isMoney value={draft.rule[f.key] as number | null} onChange={(v) => setRule({ [f.key]: v })} />
                </Field>
              ))}
            </FieldRow>
            <FieldRow>
              {NUM_FIELDS.slice(4).map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <NumberInput label={f.label} value={draft.rule[f.key] as number | null} onChange={(v) => setRule({ [f.key]: v })} />
                </Field>
              ))}
            </FieldRow>
            <Field label="Share of orders with a discount, at least (%)" hint="Finds customers who mostly buy on offer">
              <NumberInput
                label="Discounted share"
                value={draft.rule.minDiscountedShareBp == null ? null : draft.rule.minDiscountedShareBp / 100}
                onChange={(v) => setRule({ minDiscountedShareBp: v == null ? null : Math.round(v * 100) })}
              />
            </Field>
            <p className="muted">Reads as: {ruleText(draft.rule, currency)}.</p>
          </>
        )}
      </Drawer>
    </div>
  );
};
