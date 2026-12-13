import { useCallback, useEffect, useState } from 'react';
import { Award, Coins, Plus, Trash2, Users } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, StatCard, StatGrid } from '../UI/ui';
import { money, toMinor } from '../UI/format';
import { LoyaltyRulesPanel } from './LoyaltyRulesPanel';
import { FeatureGate } from '../Modules/FeatureGate';
import { LoyaltyApprovalsPanel } from './LoyaltyApprovalsPanel';
import { LoyaltyRewardsPanel } from './LoyaltyRewardsPanel';
import { Link } from 'react-router-dom';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useHasFeature } from '../Modules/features';
import './Customers.scss';

interface Tier {
  key: string;
  name: string;
  minSpendMinor: number;
  earnBp: number;
}
interface Program {
  enabled: boolean;
  spendPerPointMinor: number;
  pointValueMinor: number;
  minRedeemPoints: number;
  maxRedeemBp: number;
  tiers: Tier[];
  includeTax: boolean;
  excludeVoucherPaid: boolean;
  combine: 'HIGHEST' | 'ADD';
  maxBonusPerOrder: number | null;
  expiryMonths: number | null;
  adjustApprovalPoints?: number | null;
  voucherConvertBp?: number | null;
}
interface Report {
  program: Program;
  members: number;
  outstandingPoints: number;
  outstandingValueMinor: number;
  days: number;
  earned: number;
  redeemed: number;
  reversed: number;
  adjusted: number;
  expired?: number;
  byTier: { key: string; name: string; members: number }[];
}

/** The form keeps what people type; numbers are checked when saving. */
interface Form {
  enabled: boolean;
  spendPerPoint: string;
  pointValue: string;
  minRedeemPoints: string;
  maxRedeemPercent: string;
  tiers: { key: string; name: string; minSpend: string; rate: string }[];
  includeTax: boolean;
  excludeVoucherPaid: boolean;
  combine: 'HIGHEST' | 'ADD';
  maxBonus: string;
  expiryMonths: string;
  approvalPoints: string;
  convertPercent: string;
}

const toForm = (p: Program): Form => ({
  enabled: p.enabled,
  spendPerPoint: String(p.spendPerPointMinor / 100),
  pointValue: String(p.pointValueMinor / 100),
  minRedeemPoints: String(p.minRedeemPoints),
  maxRedeemPercent: String(p.maxRedeemBp / 100),
  tiers: p.tiers.map((t) => ({ key: t.key, name: t.name, minSpend: String(t.minSpendMinor / 100), rate: String(t.earnBp / 10000) })),
  includeTax: p.includeTax ?? true,
  excludeVoucherPaid: p.excludeVoucherPaid ?? true,
  combine: p.combine ?? 'HIGHEST',
  maxBonus: p.maxBonusPerOrder === null || p.maxBonusPerOrder === undefined ? '' : String(p.maxBonusPerOrder),
  expiryMonths: p.expiryMonths ? String(p.expiryMonths) : '',
  approvalPoints: p.adjustApprovalPoints ? String(p.adjustApprovalPoints) : '',
  convertPercent: p.voucherConvertBp ? String(p.voucherConvertBp / 100) : '',
});

/** Loyalty points: off until switched on here. Points are earned on what customers pay and used as a discount at the till. */
export const LoyaltyPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const [report, setReport] = useState<Report | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Report>('get', '/loyalty', tenantId)
      .then((r) => {
        setReport(r);
        setForm(toForm(r.program));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId]);
  useEffect(load, [load]);

  // Tier benefits: promotions and rewards limited to each tier (loyalty v2). Optional: staff without those rights see none.
  const tiersOn = useHasFeature('loyalty.tiers');
  const convertOn = useHasFeature('loyalty.voucher_conversion') === true;
  const [benefits, setBenefits] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (!tenantId || !tiersOn) return;
    let live = true;
    void Promise.all([
      dfApi<{ items: { name: string; state: string; loyaltyTiers?: string[] }[] }>('get', '/promotions?limit=100', tenantId).catch(() => ({ items: [] })),
      dfApi<{ name: string; active: boolean; tierKeys: string[] }[]>('get', '/loyalty/rewards', tenantId).catch(() => []),
    ]).then(([promos, rewards]) => {
      if (!live) return;
      const out: Record<string, string[]> = {};
      const add = (k: string, label: string) => (out[k] = [...(out[k] ?? []), label]);
      for (const p of promos.items) if (p.state === 'ACTIVE' || p.state === 'SCHEDULED') for (const k of p.loyaltyTiers ?? []) add(k, p.name);
      for (const w of rewards) if (w.active) for (const k of w.tierKeys) add(k, `Reward: ${w.name}`);
      setBenefits(out);
    });
    return () => {
      live = false;
    };
  }, [tenantId, tiersOn]);

  const save = async () => {
    if (!form || !tenantId) return;
    const body = {
      enabled: form.enabled,
      spendPerPointMinor: toMinor(form.spendPerPoint) ?? 0,
      pointValueMinor: toMinor(form.pointValue) ?? 0,
      minRedeemPoints: Number(form.minRedeemPoints) || 0,
      maxRedeemBp: Math.round(Number(form.maxRedeemPercent) * 100) || 0,
      tiers: form.tiers.map((t) => ({ key: t.key || t.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24), name: t.name, minSpendMinor: toMinor(t.minSpend) ?? 0, earnBp: Math.round(Number(t.rate) * 10000) || 0 })),
      includeTax: form.includeTax,
      excludeVoucherPaid: form.excludeVoucherPaid,
      combine: form.combine,
      maxBonusPerOrder: form.maxBonus.trim() === '' ? null : Number(form.maxBonus),
      expiryMonths: form.expiryMonths.trim() === '' ? null : Number(form.expiryMonths),
      adjustApprovalPoints: form.approvalPoints.trim() === '' ? null : Number(form.approvalPoints),
      ...(convertOn ? { voucherConvertBp: form.convertPercent.trim() === '' ? null : Math.round(Number(form.convertPercent) * 100) } : {}),
    };
    setBusy(true);
    try {
      await dfApi('put', '/loyalty', tenantId, body);
      setDone(body.enabled ? 'Saved. Tills use the new settings at their next update.' : 'Saved. Loyalty points are off: nothing is earned or used.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!report || !form) return <div className="ui-page">{error ? <ErrorBanner error={error} /> : <Loading />}</div>;
  const set = (change: Partial<Form>) => setForm({ ...form, ...change });
  const setTier = (i: number, change: Partial<Form['tiers'][number]>) => set({ tiers: form.tiers.map((t, j) => (j === i ? { ...t, ...change } : t)) });
  const example = toMinor(form.spendPerPoint) ? Math.floor(500000 / (toMinor(form.spendPerPoint) ?? 1)) : 0;

  return (
    <div className="ui-page">
      <PageHeader title="Loyalty points" description="Optional. While it is off, the restaurant works as before. Points are earned on what a customer pays (after discounts) and can be used as a discount at the till. Every change to a balance is recorded, and an order is never counted twice." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}
      <StatGrid>
        <StatCard label="Members" value={report.members.toLocaleString()} icon={Users} />
        <StatCard label="Points not used yet" value={report.outstandingPoints.toLocaleString()} hint={`Worth ${money(report.outstandingValueMinor, currency)}`} icon={Coins} />
        <StatCard label={`Earned, last ${report.days} days`} value={report.earned.toLocaleString()} icon={Award} />
        <StatCard label={`Used, last ${report.days} days`} value={report.redeemed.toLocaleString()} hint={[report.reversed ? `${report.reversed.toLocaleString()} given back or taken back on refunds` : null, report.expired ? `${report.expired.toLocaleString()} expired` : null].filter(Boolean).join(' · ') || undefined} icon={Award} />
      </StatGrid>

      <Panel title="Settings" actions={<button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save()}>Save</button>}>
        <label className="cust-check">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <strong>Loyalty points are on</strong>
        </label>
        <FieldRow>
          <Field label={`Spend for 1 point (${currency})`} hint={example ? `A ${money(500000, currency)} bill earns ${example} points.` : undefined}>
            <input aria-label="Spend for one point" inputMode="decimal" value={form.spendPerPoint} onChange={(e) => set({ spendPerPoint: e.target.value })} />
          </Field>
          <Field label={`Value of 1 point (${currency})`} hint="What a point takes off the bill when used.">
            <input aria-label="Value of one point" inputMode="decimal" value={form.pointValue} onChange={(e) => set({ pointValue: e.target.value })} />
          </Field>
        </FieldRow>
        <FieldRow>
          <Field label="Fewest points to use at once">
            <input aria-label="Fewest points to use" inputMode="numeric" value={form.minRedeemPoints} onChange={(e) => set({ minRedeemPoints: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="Most of a bill paid with points (%)" hint="e.g. 50: points pay at most half the bill.">
            <input aria-label="Most of a bill paid with points" inputMode="decimal" value={form.maxRedeemPercent} onChange={(e) => set({ maxRedeemPercent: e.target.value })} />
          </Field>
        </FieldRow>
        <h3 className="cust-subhead">What points are earned on</h3>
        <label className="cust-check">
          <input type="checkbox" checked={form.includeTax} onChange={(e) => set({ includeTax: e.target.checked })} />
          Include VAT and other taxes in the amount
        </label>
        <label className="cust-check">
          <input type="checkbox" checked={form.excludeVoucherPaid} onChange={(e) => set({ excludeVoucherPaid: e.target.checked })} />
          Leave out the part of a bill paid with a gift or company voucher
        </label>
        <FieldRow>
          <Field label="When several bonus rules fit one order">
            <select aria-label="Combine bonus rules" value={form.combine} onChange={(e) => set({ combine: e.target.value as Form['combine'] })}>
              <option value="HIGHEST">Give only the biggest bonus</option>
              <option value="ADD">Add the bonuses together</option>
            </select>
          </Field>
          <Field label="Most bonus points on one order" hint="Leave empty for no limit.">
            <input aria-label="Most bonus points on one order" inputMode="numeric" value={form.maxBonus} onChange={(e) => set({ maxBonus: e.target.value.replace(/\D/g, '') })} />
          </Field>
        </FieldRow>
        <Field label="Points expire after (months)" hint="Leave empty and points never expire. Oldest points are used first; points expire overnight.">
          <input aria-label="Points expire after months" inputMode="numeric" value={form.expiryMonths} onChange={(e) => set({ expiryMonths: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="A second person approves changes by hand of (points)" hint="For example 500: adding or taking away 500 points or more waits for a manager to approve. Leave empty to never ask.">
          <input aria-label="Approval needed from points" inputMode="numeric" value={form.approvalPoints} onChange={(e) => set({ approvalPoints: e.target.value.replace(/\D/g, '') })} />
        </Field>
        {convertOn && (
          <Field label="Gift voucher balance to points (% of the value)" hint="100 = a LKR 1,000 balance becomes points worth LKR 1,000; 120 adds 20%. Done from the customer's page. Company and staff vouchers never convert. Leave empty to switch off.">
            <input aria-label="Voucher to points percent" inputMode="decimal" value={form.convertPercent} onChange={(e) => set({ convertPercent: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
        )}
      </Panel>

      {tenantId && <LoyaltyApprovalsPanel tenantId={tenantId} onError={setError} />}

      {tenantId && (
        <FeatureGate feature="loyalty.advanced_rewards" name="Advanced loyalty (bonus rules and rewards)">
          <LoyaltyRulesPanel tenantId={tenantId} currency={currency} tiers={report.program.tiers} combine={report.program.combine ?? 'HIGHEST'} onError={setError} />
          <LoyaltyRewardsPanel tenantId={tenantId} currency={currency} tiers={report.program.tiers} onError={setError} />
        </FeatureGate>
      )}

      <Panel
        title="Tiers"
        description={
          <>
            Optional. A customer is put in the highest tier their spending in the last 365 days reaches, every night and after each order. A tier can earn points faster.
            {tiersOn && (
              <>
                {' '}
                For a tier discount or free item, <Link to={`/${PORTAL_ROUTES.PROMOTION_NEW}`}>make a promotion</Link> and tick the tier under who it is for.
              </>
            )}
          </>
        }
        actions={
          <button type="button" className="btn btn-outline btn-sm" disabled={form.tiers.length >= 10} onClick={() => set({ tiers: [...form.tiers, { key: '', name: '', minSpend: '', rate: '1' }] })}>
            <Plus size={16} />
            Add tier
          </button>
        }
        flush
      >
        {form.tiers.length === 0 ? (
          <p className="muted ui-panel-body">No tiers. Everyone earns at the same rate.</p>
        ) : (
          <table className="ui-table" data-testid="tier-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Spend in 365 days ({currency})</th>
                <th>Points rate (x)</th>
                <th className="num">Members</th>
                {tiersOn && <th>Benefits</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {form.tiers.map((t, i) => (
                <tr key={i}>
                  <td>
                    <input aria-label={`Tier ${i + 1} name`} maxLength={40} value={t.name} onChange={(e) => setTier(i, { name: e.target.value })} />
                  </td>
                  <td>
                    <input aria-label={`Tier ${i + 1} spend`} inputMode="decimal" value={t.minSpend} onChange={(e) => setTier(i, { minSpend: e.target.value })} />
                  </td>
                  <td>
                    <input aria-label={`Tier ${i + 1} rate`} inputMode="decimal" value={t.rate} onChange={(e) => setTier(i, { rate: e.target.value })} />
                  </td>
                  <td className="num">{report.byTier.find((b) => b.key === t.key)?.members ?? 0}</td>
                  {tiersOn && (
                    <td className="small">
                      {(benefits[t.key] ?? []).length ? (benefits[t.key] ?? []).join(' · ') : <span className="muted">Points rate only</span>}
                    </td>
                  )}
                  <td className="num">
                    <button type="button" className="btn btn-outline btn-sm" aria-label={`Remove tier ${i + 1}`} onClick={() => set({ tiers: form.tiers.filter((_, j) => j !== i) })}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
};
