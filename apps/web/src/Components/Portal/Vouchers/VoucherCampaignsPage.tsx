import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Gift, Plus } from 'lucide-react';
import { FeatureKey } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { useHasFeature } from '../Modules/features';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, PageHeader, Panel, StatCard, StatGrid, Tabs } from '../UI/ui';
import { day, errorText, money, toMinor } from '../UI/format';
import { KIND_TEXT, OFFLINE_TEXT, STATUS_TONE, type Campaign, type OfflinePolicy, type VoucherKind } from './vouchers-api';
import './Vouchers.scss';
import '../Customers/Customers.scss';

interface Form {
  name: string;
  description: string;
  kind: VoucherKind;
  purpose: Campaign['purpose'];
  funding: Campaign['funding'];
  faceValue: string;
  minBill: string;
  maxPerVisit: string;
  partialUse: boolean;
  maxUses: string;
  startsOn: string;
  expiresOn: string;
  offlinePolicy: OfflinePolicy;
  offlineLimit: string;
  promotionId: string;
  codePrefix: string;
  reverseOnRefund: boolean;
  tillSale: boolean;
}

const EMPTY: Form = {
  name: '',
  description: '',
  kind: 'STORED_VALUE',
  purpose: 'GIFT',
  funding: 'FREE',
  faceValue: '',
  minBill: '',
  maxPerVisit: '',
  partialUse: true,
  maxUses: '',
  startsOn: '',
  expiresOn: '',
  offlinePolicy: 'ONLINE_ONLY',
  offlineLimit: '',
  promotionId: '',
  codePrefix: '',
  reverseOnRefund: true,
  tillSale: false,
};

/**
 * Vouchers: the restaurant's voucher campaigns. A campaign holds the rules
 * (value, dates, where and how it may be used); vouchers are issued from it.
 * Gift vouchers are money the restaurant owes until they are used, so their
 * value is shown as outstanding, not as sales.
 */
export const VoucherCampaignsPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_BASIC} name="Vouchers">
    <CampaignList />
  </FeatureGate>
);

function CampaignList() {
  const { tenantId, currency } = useTenantBranch();
  const navigate = useNavigate();
  const gift = useHasFeature(FeatureKey.VOUCHER_GIFT_CARD);
  const discount = useHasFeature(FeatureKey.VOUCHER_DISCOUNT);
  const [rows, setRows] = useState<Campaign[] | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'DRAFT' | 'ENDED'>('ALL');
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [promotions, setPromotions] = useState<{ id: string; name: string; status: string }[]>([]);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Campaign[]>('get', '/vouchers/campaigns', tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId]);
  useEffect(load, [load]);

  const openForm = () => {
    setForm({ ...EMPTY, kind: gift === false ? 'DISCOUNT' : 'STORED_VALUE', purpose: gift === false ? 'PROMOTION' : 'GIFT', funding: gift === false ? 'FREE' : 'PREPAID' });
    if (tenantId)
      void dfApi<{ items: { id: string; name: string; status: string }[] }>('get', '/promotions?limit=100', tenantId)
        .then((r) => setPromotions(r.items))
        .catch(() => setPromotions([]));
  };

  const save = async () => {
    if (!form || !tenantId) return;
    const money = (t: string) => (t.trim() ? toMinor(t) : null);
    const body = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      kind: form.kind,
      purpose: form.purpose,
      funding: form.funding,
      faceValueMinor: form.kind === 'STORED_VALUE' ? money(form.faceValue) : null,
      minBillMinor: money(form.minBill) ?? 0,
      maxPerVisitMinor: money(form.maxPerVisit),
      partialUse: form.partialUse,
      maxUses: form.maxUses.trim() ? Number(form.maxUses) : null,
      startsOn: form.startsOn || null,
      expiresOn: form.expiresOn || null,
      offlinePolicy: form.offlinePolicy,
      offlineLimitMinor: money(form.offlineLimit) ?? 0,
      promotionId: form.kind === 'DISCOUNT' ? form.promotionId || null : null,
      codePrefix: form.codePrefix.trim() || null,
      reverseOnRefund: form.reverseOnRefund,
      tillSale: form.kind === 'STORED_VALUE' && form.funding === 'PREPAID' && form.tillSale,
    };
    try {
      const created = await dfApi<Campaign>('post', '/vouchers/campaigns', tenantId, body);
      setForm(null);
      navigate(`/vouchers/campaigns/${created.id}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const shown = (rows ?? []).filter((r) => filter === 'ALL' || r.status === filter || (filter === 'ENDED' && r.status === 'PAUSED'));
  const totals = (rows ?? []).reduce(
    (t, r) => ({ issued: t.issued + r.counts.issued, outstanding: t.outstanding + (r.kind === 'STORED_VALUE' ? r.counts.outstandingMinor : 0), active: t.active + (r.status === 'ACTIVE' ? 1 : 0) }),
    { issued: 0, outstanding: 0, active: 0 },
  );

  return (
    <div className="ui-page">
      <PageHeader
        title="Vouchers"
        description="Gift vouchers, discount vouchers and staff or company vouchers. Make a campaign with the rules, then issue vouchers from it. Cashiers can only check and take vouchers on the till; everything else is done here."
        actions={
          <button type="button" className="btn btn-primary" onClick={openForm}>
            <Plus size={16} /> New campaign
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <StatGrid>
        <StatCard label="Active campaigns" value={String(totals.active)} />
        <StatCard label="Vouchers issued" value={totals.issued.toLocaleString()} />
        <StatCard label="Gift value not yet used" value={money(totals.outstanding, currency)} hint="Money the restaurant owes until vouchers are used or expire. Not income." />
      </StatGrid>
      <Panel flush>
        <div className="ui-panel-body">
          <Tabs
            value={filter}
            onChange={setFilter}
            items={[
              { id: 'ALL', label: 'All', count: rows?.length },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'DRAFT', label: 'Draft' },
              { id: 'ENDED', label: 'Paused or ended' },
            ]}
          />
        </div>
        {!rows ? (
          <Loading />
        ) : shown.length === 0 ? (
          <EmptyState icon={Gift} title="No voucher campaigns yet" text="Start with a gift voucher campaign, for example 'Gift card LKR 5,000'." />
        ) : (
          <table className="ui-table" data-testid="voucher-campaigns">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Type</th>
                <th className="num">Issued</th>
                <th className="num">Used</th>
                <th className="num">Not used</th>
                <th className="num">Value not used</th>
                <th>Valid until</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/vouchers/campaigns/${r.id}`} className="strong">
                      {r.name}
                    </Link>{' '}
                    <Badge tone={STATUS_TONE[r.status]}>{r.status.toLowerCase()}</Badge>
                    <div className="cust-sub">{OFFLINE_TEXT[r.offlinePolicy]}</div>
                  </td>
                  <td>{KIND_TEXT[r.kind]}</td>
                  <td className="num">{r.counts.issued}</td>
                  <td className="num">{r.counts.used}</td>
                  <td className="num">{r.counts.unused}</td>
                  <td className="num">{r.kind === 'STORED_VALUE' ? money(r.counts.outstandingMinor, currency) : '—'}</td>
                  <td>{r.expiresOn ? day(r.expiresOn) : 'No end'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Drawer
        open={form !== null}
        wide
        title="New voucher campaign"
        description="It starts as a draft. Check the rules, then make it active to issue vouchers."
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!form || form.name.trim().length < 2} onClick={() => void save()}>
              Create campaign
            </button>
          </>
        }
      >
        {form && (
          <>
            <Field label="Name" hint="Shown on the till and on printed vouchers.">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Gift card LKR 5,000" />
            </Field>
            <FieldRow>
              <Field label="Type">
                <select aria-label="Type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as VoucherKind, purpose: e.target.value === 'DISCOUNT' ? 'PROMOTION' : 'GIFT', funding: e.target.value === 'DISCOUNT' ? 'FREE' : 'PREPAID', tillSale: false })}>
                  <option value="STORED_VALUE" disabled={gift === false}>
                    Gift / money voucher{gift === false ? ' (not in your plan)' : ''}
                  </option>
                  <option value="DISCOUNT" disabled={discount === false}>
                    Discount voucher{discount === false ? ' (not in your plan)' : ''}
                  </option>
                </select>
              </Field>
              <Field label="Used for">
                <select aria-label="Used for" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value as Form['purpose'], ...(e.target.value === 'GIFT' || e.target.value === 'GENERAL' ? {} : { funding: 'FREE' as Form['funding'], tillSale: false }) })}>
                  <option value="GIFT">Gift (sold or given to customers)</option>
                  <option value="PROMOTION">Promotion</option>
                  <option value="GENERAL">General</option>
                  <option value="EMPLOYEE">Staff meals / own staff</option>
                  <option value="CORPORATE">A company&apos;s employees (set up under Corporate)</option>
                </select>
              </Field>
            </FieldRow>
            {form.kind === 'STORED_VALUE' ? (
              <FieldRow>
                <Field label="Value of each voucher" hint="You can give a different value when issuing.">
                  <input inputMode="decimal" value={form.faceValue} onChange={(e) => setForm({ ...form, faceValue: e.target.value })} placeholder="5000" />
                </Field>
                {(form.purpose === 'GIFT' || form.purpose === 'GENERAL') && (
                  <Field label="Who pays for it">
                    <select aria-label="Who pays" value={form.funding} onChange={(e) => setForm({ ...form, funding: e.target.value as Form['funding'], tillSale: e.target.value === 'PREPAID' && form.tillSale })}>
                      <option value="PREPAID">The customer buys it (money owed until used)</option>
                      <option value="FREE">Free, given by the restaurant</option>
                    </select>
                  </Field>
                )}
                <Field label="What is left after a visit">
                  <select aria-label="Partial use" value={form.partialUse ? 'KEEP' : 'LOSE'} onChange={(e) => setForm({ ...form, partialUse: e.target.value === 'KEEP' })}>
                    <option value="KEEP">Stays on the voucher for next time</option>
                    <option value="LOSE">Is lost (use in one visit, no change)</option>
                  </select>
                </Field>
              </FieldRow>
            ) : (
              <Field label="Promotion that gives the discount" hint="Make the discount under Promotions first. The voucher code works like a coupon for it.">
                <select aria-label="Promotion" value={form.promotionId} onChange={(e) => setForm({ ...form, promotionId: e.target.value })}>
                  <option value="">Choose a promotion</option>
                  {promotions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.status.toLowerCase()})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <FieldRow>
              <Field label="Valid from (optional)">
                <input type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
              </Field>
              <Field label="Valid until (optional)">
                <input type="date" value={form.expiresOn} onChange={(e) => setForm({ ...form, expiresOn: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Smallest bill (optional)">
                <input inputMode="decimal" value={form.minBill} onChange={(e) => setForm({ ...form, minBill: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Most per visit (optional)">
                <input inputMode="decimal" value={form.maxPerVisit} onChange={(e) => setForm({ ...form, maxPerVisit: e.target.value })} />
              </Field>
              <Field label="Times it can be used (optional)">
                <input inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, '') })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="When the till is offline" hint="Gift vouchers are safest online only: two offline tills could spend the same voucher.">
                <select aria-label="Offline" value={form.offlinePolicy} onChange={(e) => setForm({ ...form, offlinePolicy: e.target.value as OfflinePolicy })}>
                  {(Object.keys(OFFLINE_TEXT) as OfflinePolicy[]).map((k) => (
                    <option key={k} value={k}>
                      {OFFLINE_TEXT[k]}
                    </option>
                  ))}
                </select>
              </Field>
              {form.offlinePolicy === 'LIMITED' && (
                <Field label="Offline limit per till">
                  <input inputMode="decimal" value={form.offlineLimit} onChange={(e) => setForm({ ...form, offlineLimit: e.target.value })} placeholder="2000" />
                </Field>
              )}
            </FieldRow>
            <FieldRow>
              <Field label="Code prefix (optional)" hint="2 to 8 letters or digits, e.g. XMAS.">
                <input value={form.codePrefix} maxLength={8} onChange={(e) => setForm({ ...form, codePrefix: e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase() })} />
              </Field>
              <Field label="On a refund">
                <select aria-label="Refund" value={form.reverseOnRefund ? 'BACK' : 'KEEP'} onChange={(e) => setForm({ ...form, reverseOnRefund: e.target.value === 'BACK' })}>
                  <option value="BACK">Give the value back to the voucher</option>
                  <option value="KEEP">Keep it used</option>
                </select>
              </Field>
            </FieldRow>
            {form.kind === 'STORED_VALUE' && form.funding === 'PREPAID' && (form.purpose === 'GIFT' || form.purpose === 'GENERAL') && (
              <label className="role-perm">
                <input type="checkbox" checked={form.tillSale} onChange={(e) => setForm({ ...form, tillSale: e.target.checked })} /> Sell these vouchers on the till (needs the internet; cash or card; the money is owed to the customer until the voucher is used)
              </label>
            )}
            <Field label="Note for staff (optional)">
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
}
