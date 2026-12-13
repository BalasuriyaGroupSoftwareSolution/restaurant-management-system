import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react';
import { promotionProblems, type PromotionReward, type PromotionTarget, type PromotionType } from '@dineflow/promotion-core';
import { useHasFeature } from '../Modules/features';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { ErrorBanner, Field, FieldRow, Loading, PageHeader, Panel } from '../UI/ui';
import { toMinor } from '../UI/format';
import type { Segment } from '../Customers/customers.types';
import { namesOf, useCatalog, type Catalog } from './catalog';
import { PreviewPanel } from './PreviewPanel';
import { applyPreset, conditionTexts, DAY_NAMES, emptyPromotion, inputOf, rewardText, STACKING_TEXT, TYPE_PRESETS, type PromotionDetail, type PromotionInput } from './promotions.types';
import '../Customers/Customers.scss';
import './Promotions.scss';

/** Text box for money that keeps what the person typed and reports minor units (or null). */
function MoneyInput({ value, onChange, label, placeholder }: { value: number | null; onChange: (v: number | null) => void; label: string; placeholder?: string }) {
  const [text, setText] = useState(value === null ? '' : (value / 100).toFixed(2));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.trim() ? toMinor(e.target.value) : null);
      }}
    />
  );
}

function PercentInput({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const [text, setText] = useState(value === null ? '' : String(value / 100));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() && Number.isFinite(n) ? Math.round(n * 100) : null);
      }}
    />
  );
}

const intOrNull = (s: string) => (s.trim() === '' ? null : Math.max(0, Math.floor(Number(s))) || null);

/** Choose products (optionally one size) and whole categories. */
function TargetPicker({ label, targets, onChange, catalog, single }: { label: string; targets: PromotionTarget[]; onChange: (t: PromotionTarget[]) => void; catalog: Catalog; single?: boolean }) {
  const names = namesOf(catalog);
  const [pick, setPick] = useState('');
  const options = [
    ...catalog.categories.map((c) => ({ value: `c:${c.id}`, text: `All ${c.name} (category)` })),
    ...catalog.products.flatMap((p) => [{ value: `p:${p.id}:`, text: p.name }, ...p.variants.map((v) => ({ value: `p:${p.id}:${v.id}`, text: `${p.name} – ${v.name}` }))]),
  ];
  const add = (value: string) => {
    if (!value) return;
    const [kind, id, variant] = value.split(':');
    const t: PromotionTarget = kind === 'c' ? { categoryId: id } : { productId: id, ...(variant ? { variantId: variant } : {}) };
    if (targets.some((x) => JSON.stringify(x) === JSON.stringify(t))) return;
    onChange(single ? [t] : [...targets, t]);
    setPick('');
  };
  return (
    <div className="promo-targets">
      <div className="promo-chips" aria-label={label}>
        {targets.map((t, i) => (
          <span key={i} className="promo-chip">
            {t.categoryId ? `All ${names.categories?.[t.categoryId] ?? '?'}` : `${names.products?.[t.productId!] ?? '?'}${t.variantId ? ` – ${names.variants?.[t.variantId] ?? ''}` : ''}`}
            <button type="button" aria-label="Remove" onClick={() => onChange(targets.filter((_, k) => k !== i))}>
              <X size={13} />
            </button>
          </span>
        ))}
        {targets.length === 0 && <span className="muted">Nothing chosen yet</span>}
      </div>
      {(!single || targets.length === 0) && (
        <select aria-label={`Add to ${label}`} value={pick} onChange={(e) => add(e.target.value)}>
          <option value="">+ Add a product or category…</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.text}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** Choose saved customers by searching their name or phone. */
function CustomerPicker({ tenantId, ids, names, onChange }: { tenantId: string; ids: string[]; names: Record<string, string>; onChange: (ids: string[], names: Record<string, string>) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: string; name: string; phone: string; code: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      void dfApi<{ data: { id: string; name: string; phone: string; code: string }[] }>('get', `/customers?search=${encodeURIComponent(q.trim())}&limit=8`, tenantId).then((r) => live && setFound(r.data));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, tenantId]);
  return (
    <div className="promo-targets">
      <div className="promo-chips" aria-label="Chosen customers">
        {ids.map((id) => (
          <span key={id} className="promo-chip">
            {names[id] ?? id}
            <button type="button" aria-label="Remove" onClick={() => onChange(ids.filter((x) => x !== id), names)}>
              <X size={13} />
            </button>
          </span>
        ))}
        {ids.length === 0 && <span className="muted">Any customer</span>}
      </div>
      <input aria-label="Find a customer" placeholder="Find by name, phone or C00012" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim().length >= 2 && found.length > 0 && (
        <div className="promo-found">
          {found
            .filter((c) => !ids.includes(c.id))
            .map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onChange([...ids, c.id], { ...names, [c.id]: c.name });
                  setQ('');
                  setFound([]);
                }}
              >
                <strong>{c.name}</strong> {c.phone} · {c.code}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** The part of the rule that says what the customer gets. */
function RewardEditor({ reward, onChange, catalog, currency }: { reward: PromotionReward; onChange: (r: PromotionReward) => void; catalog: Catalog; currency: string }) {
  if (reward.kind === 'DISCOUNT') {
    const percent = reward.percentBp !== null && reward.percentBp !== undefined;
    return (
      <>
        <FieldRow>
          <Field label="Discount on">
            <select value={reward.scope} onChange={(e) => onChange({ ...reward, scope: e.target.value as 'ORDER' | 'ITEMS', targets: e.target.value === 'ORDER' ? [] : reward.targets, minQuantity: e.target.value === 'ORDER' ? null : reward.minQuantity })}>
              <option value="ORDER">The whole order</option>
              <option value="ITEMS">Chosen items</option>
            </select>
          </Field>
          <Field label="How much">
            <div className="promo-amount">
              <select aria-label="Percent or amount" value={percent ? 'p' : 'a'} onChange={(e) => onChange({ ...reward, percentBp: e.target.value === 'p' ? 1000 : null, amountMinor: e.target.value === 'a' ? 10000 : null })}>
                <option value="p">%</option>
                <option value="a">{currency}</option>
              </select>
              {percent ? (
                <PercentInput key="p" label="Percent off" value={reward.percentBp ?? null} onChange={(v) => onChange({ ...reward, percentBp: v })} />
              ) : (
                <MoneyInput key="a" label="Amount off" value={reward.amountMinor ?? null} onChange={(v) => onChange({ ...reward, amountMinor: v })} />
              )}
            </div>
          </Field>
        </FieldRow>
        {reward.scope === 'ITEMS' && (
          <>
            <Field label="Items" hint={percent ? undefined : 'The amount is taken off each item.'}>
              <TargetPicker label="Discounted items" targets={reward.targets} onChange={(targets) => onChange({ ...reward, targets })} catalog={catalog} />
            </Field>
            <Field label="Only when buying at least" hint="Leave empty for any quantity.">
              <input aria-label="Minimum quantity" inputMode="numeric" value={reward.minQuantity ?? ''} onChange={(e) => onChange({ ...reward, minQuantity: intOrNull(e.target.value) })} />
            </Field>
          </>
        )}
      </>
    );
  }
  if (reward.kind === 'BUY_GET') {
    const mode = reward.percentBp === 10_000 ? 'free' : reward.percentBp ? 'percent' : 'price';
    return (
      <>
        <FieldRow>
          <Field label="Customer buys (quantity)">
            <input aria-label="Buy quantity" inputMode="numeric" value={reward.buyQuantity || ''} onChange={(e) => onChange({ ...reward, buyQuantity: intOrNull(e.target.value) ?? 0 })} />
          </Field>
          <Field label="And gets (quantity)">
            <input aria-label="Get quantity" inputMode="numeric" value={reward.getQuantity || ''} onChange={(e) => onChange({ ...reward, getQuantity: intOrNull(e.target.value) ?? 0 })} />
          </Field>
        </FieldRow>
        <Field label="Items to buy">
          <TargetPicker label="Items to buy" targets={reward.buy} onChange={(buy) => onChange({ ...reward, buy })} catalog={catalog} />
        </Field>
        <Field label="Items they get" hint="Leave empty to give more of the same items (e.g. buy a burger, get another burger).">
          <TargetPicker label="Items they get" targets={reward.get} onChange={(get) => onChange({ ...reward, get })} catalog={catalog} single={reward.addAutomatically} />
        </Field>
        <FieldRow>
          <Field label="They get it">
            <select value={mode} onChange={(e) => onChange({ ...reward, percentBp: e.target.value === 'free' ? 10_000 : e.target.value === 'percent' ? 5000 : null, priceMinor: e.target.value === 'price' ? 10000 : null })}>
              <option value="free">Free</option>
              <option value="percent">At a percentage off</option>
              <option value="price">At a special price</option>
            </select>
          </Field>
          {mode === 'percent' && (
            <Field label="Percent off">
              <PercentInput label="Reward percent off" value={reward.percentBp ?? null} onChange={(v) => onChange({ ...reward, percentBp: v })} />
            </Field>
          )}
          {mode === 'price' && (
            <Field label={`Price each (${currency})`}>
              <MoneyInput label="Reward price" value={reward.priceMinor ?? null} onChange={(v) => onChange({ ...reward, priceMinor: v })} />
            </Field>
          )}
        </FieldRow>
        <label className="cust-check">
          <input type="checkbox" checked={!!reward.addAutomatically} onChange={(e) => onChange({ ...reward, addAutomatically: e.target.checked })} />
          The till adds the item it gives automatically (one product)
        </label>
        <Field label="Most times per order" hint="Leave empty for no limit.">
          <input aria-label="Times per order" inputMode="numeric" value={reward.maxPerOrder ?? ''} onChange={(e) => onChange({ ...reward, maxPerOrder: intOrNull(e.target.value) })} />
        </Field>
      </>
    );
  }
  return (
    <>
      {reward.components.map((c, i) => (
        <div key={i} className="promo-combo-row">
          <Field label={`Combo item ${i + 1}`}>
            <TargetPicker label={`Combo item ${i + 1}`} targets={c.targets} onChange={(targets) => onChange({ ...reward, components: reward.components.map((x, k) => (k === i ? { ...x, targets } : x)) })} catalog={catalog} />
          </Field>
          <Field label="Quantity">
            <input aria-label={`Combo item ${i + 1} quantity`} inputMode="numeric" value={c.quantity || ''} onChange={(e) => onChange({ ...reward, components: reward.components.map((x, k) => (k === i ? { ...x, quantity: intOrNull(e.target.value) ?? 0 } : x)) })} />
          </Field>
          {reward.components.length > 2 && (
            <button type="button" className="ui-icon-btn" aria-label={`Remove combo item ${i + 1}`} onClick={() => onChange({ ...reward, components: reward.components.filter((_, k) => k !== i) })}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange({ ...reward, components: [...reward.components, { targets: [], quantity: 1 }] })}>
        <Plus size={15} /> Add combo item
      </button>
      <FieldRow>
        <Field label={`Combo price (${currency})`} hint="Extras are still charged on top.">
          <MoneyInput label="Combo price" value={reward.priceMinor || null} onChange={(v) => onChange({ ...reward, priceMinor: v ?? 0 })} />
        </Field>
        <Field label="Most times per order" hint="Leave empty for no limit.">
          <input aria-label="Combo times per order" inputMode="numeric" value={reward.maxPerOrder ?? ''} onChange={(e) => onChange({ ...reward, maxPerOrder: intOrNull(e.target.value) })} />
        </Field>
      </FieldRow>
    </>
  );
}

/**
 * Create or change a promotion. A saved promotion is always a draft until it
 * is sent for approval and approved. The preview on the right shows what the
 * till would do with a sample order, worked out by the cloud.
 */
export const PromotionFormPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { tenantId, currency } = useTenantBranch();
  const catalog = useCatalog(tenantId);
  const [form, setForm] = useState<PromotionInput | null>(id ? null : emptyPromotion('PERCENTAGE'));
  const [customerNames, setCustomerNames] = useState<Record<string, string>>({});
  const [customerGroups, setCustomerGroups] = useState<Segment[]>([]);
  const [tiers, setTiers] = useState<{ key: string; name: string }[]>([]);
  const tiersOn = useHasFeature('loyalty.tiers');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!tenantId) return;
    void dfApi<{ program: { tiers: { key: string; name: string }[] } }>('get', '/loyalty', tenantId)
      .then((r) => setTiers(r.program.tiers ?? []))
      .catch(() => setTiers([]));
  }, [tenantId]);

  useEffect(() => {
    if (!id || !tenantId) return;
    void dfApi<PromotionDetail>('get', `/promotions/${id}`, tenantId)
      .then((p) => {
        setForm(inputOf(p));
        setCustomerNames(p.names.customers);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [id, tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    void dfApi<Segment[]>('get', '/customer-segments', tenantId)
      .then(setCustomerGroups)
      .catch(() => setCustomerGroups([]));
  }, [tenantId]);

  const problems = useMemo(() => (form ? promotionProblems({ id: 'form', version: 0, ...form }) : []), [form]);
  if (!form || !catalog) return <Loading />;
  const set = (patch: Partial<PromotionInput>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const names = namesOf(catalog, { customers: customerNames });

  const save = async () => {
    setTouched(true);
    if (problems.length) return;
    setSaving(true);
    try {
      const saved = id ? await dfApi<{ id: string }>('put', `/promotions/${id}`, tenantId, form) : await dfApi<{ id: string }>('post', '/promotions', tenantId, form);
      navigate(`/promotions/all/${saved.id}`, { state: { saved: true } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const groups = ['Discount', 'Free items & combos', 'Who and when'] as const;
  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Promotions"
        title={id ? `Edit ${form.name || 'promotion'}` : 'Create promotion'}
        description={id ? 'Saving a change makes a new version. It stops on the tills until it is approved again.' : 'Saved as a draft. It reaches the tills only after it is approved.'}
        actions={
          <Link to={id ? `/promotions/all/${id}` : '/promotions/all'} className="btn btn-outline">
            <ArrowLeft size={16} /> Back
          </Link>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <div className="promo-layout">
        <div className="promo-main">
          <Panel title="1. Type" description="Pick the kind of promotion. It fills in a starting rule you can change.">
            <div className="promo-types">
              {groups.map((g) => (
                <div key={g}>
                  <div className="promo-type-group">{g}</div>
                  {TYPE_PRESETS.filter((t) => t.group === g).map((t) => (
                    <button key={t.type} type="button" className={`promo-type ${form.type === t.type ? 'on' : ''}`} aria-pressed={form.type === t.type} onClick={() => setForm(applyPreset(form, t.type as PromotionType))}>
                      <strong>{t.label}</strong>
                      <span>{t.hint}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="2. Name and rule">
            <Field label="Name" hint="Shown to cashiers and on the receipt.">
              <input aria-label="Promotion name" maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Description (optional)">
              <textarea aria-label="Description" maxLength={1000} rows={2} value={form.description ?? ''} onChange={(e) => set({ description: e.target.value || null })} />
            </Field>
            <RewardEditor key={form.type} reward={form.reward} onChange={(reward) => set({ reward })} catalog={catalog} currency={currency} />
          </Panel>

          <Panel title="3. When and for whom" description="Leave a field empty for no limit.">
            <FieldRow>
              <Field label="Start date">
                <input type="date" aria-label="Start date" value={form.startsOn ?? ''} onChange={(e) => set({ startsOn: e.target.value || null })} />
              </Field>
              <Field label="End date (included)">
                <input type="date" aria-label="End date" value={form.endsOn ?? ''} onChange={(e) => set({ endsOn: e.target.value || null })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="From time" hint="Branch time. An end before the start runs past midnight.">
                <input type="time" aria-label="Start time" value={form.startTime ?? ''} onChange={(e) => set({ startTime: e.target.value || null })} />
              </Field>
              <Field label="Until time">
                <input type="time" aria-label="End time" value={form.endTime ?? ''} onChange={(e) => set({ endTime: e.target.value || null })} />
              </Field>
            </FieldRow>
            <Field label="Days">
              <div className="promo-days">
                {DAY_NAMES.map((d, i) => (
                  <label key={d} className="cust-check">
                    <input type="checkbox" checked={form.days.includes(i)} onChange={(e) => set({ days: e.target.checked ? [...form.days, i].sort() : form.days.filter((x) => x !== i) })} />
                    {d}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Branches" hint="None ticked: every branch.">
              <div className="promo-days">
                {catalog.branches.map((b) => (
                  <label key={b.id} className="cust-check">
                    <input type="checkbox" checked={form.branchIds.includes(b.id)} onChange={(e) => set({ branchIds: e.target.checked ? [...form.branchIds, b.id] : form.branchIds.filter((x) => x !== b.id) })} />
                    {b.name}
                  </label>
                ))}
              </div>
            </Field>
            <Field label={`Minimum order (${currency})`} hint="The menu-price total before promotions.">
              <MoneyInput label="Minimum order" value={form.minOrderMinor} onChange={(v) => set({ minOrderMinor: v })} />
            </Field>
            <Field label="Only for these customers">
              <CustomerPicker
                tenantId={tenantId!}
                ids={form.customerIds}
                names={customerNames}
                onChange={(ids, n) => {
                  set({ customerIds: ids });
                  setCustomerNames(n);
                }}
              />
            </Field>
            <Field label="Only for customer groups" hint="A customer in any ticked group gets it. Groups are worked out from paid orders; see Customers, Customer groups.">
              <span className="promo-days" role="group" aria-label="Customer groups">
                {[...customerGroups.filter((g) => g.active || form.segments.includes(g.key)), ...form.segments.filter((k) => !customerGroups.some((g) => g.key === k)).map((k) => ({ key: k, name: `${k} (no such group)`, members: 0 }))].map((g) => (
                  <label key={g.key} className="cust-check">
                    <input
                      type="checkbox"
                      checked={form.segments.includes(g.key)}
                      onChange={(e) => set({ segments: e.target.checked ? [...form.segments, g.key].sort() : form.segments.filter((k) => k !== g.key) })}
                    />
                    {g.name} ({g.members})
                  </label>
                ))}
              </span>
            </Field>
            <div className="promo-days">
              <label className="cust-check">
                <input type="checkbox" checked={form.firstPurchaseOnly} onChange={(e) => set({ firstPurchaseOnly: e.target.checked })} />
                First purchase only
              </label>
              <label className="cust-check">
                <input type="checkbox" checked={form.loyaltyMembersOnly} onChange={(e) => set({ loyaltyMembersOnly: e.target.checked })} />
                Loyalty members only
              </label>
            </div>
            {tiersOn && tiers.length > 0 && (
              <Field label="Only for loyalty tiers" hint="Tier benefits, e.g. 10% off for Gold. None ticked = any customer.">
                <div className="promo-days">
                  {tiers.map((t) => (
                    <label key={t.key} className="cust-check">
                      <input
                        type="checkbox"
                        checked={(form.loyaltyTiers ?? []).includes(t.key)}
                        onChange={() => set({ loyaltyTiers: (form.loyaltyTiers ?? []).includes(t.key) ? (form.loyaltyTiers ?? []).filter((k) => k !== t.key) : [...(form.loyaltyTiers ?? []), t.key] })}
                      />
                      {t.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <label className="cust-check">
              <input type="checkbox" checked={!!form.uniqueCoupons} onChange={(e) => set({ uniqueCoupons: e.target.checked, couponCode: e.target.checked ? null : form.couponCode })} />
              Unique codes: each customer gets their own code (make them on the promotion page after saving)
            </label>
            {!form.uniqueCoupons && (
              <Field label="Coupon code" hint="If set, the cashier must enter this code. Capital letters, digits or -.">
                <input aria-label="Coupon code" maxLength={32} value={form.couponCode ?? ''} onChange={(e) => set({ couponCode: e.target.value.toUpperCase() || null })} />
              </Field>
            )}
          </Panel>

          <Panel title="4. Limits and combining">
            <FieldRow>
              <Field label="Maximum uses (all orders)">
                <input aria-label="Maximum uses" inputMode="numeric" value={form.maxRedemptions ?? ''} onChange={(e) => set({ maxRedemptions: intOrNull(e.target.value) })} />
              </Field>
              <Field label="Maximum uses per customer">
                <input aria-label="Maximum uses per customer" inputMode="numeric" value={form.maxPerCustomer ?? ''} onChange={(e) => set({ maxPerCustomer: intOrNull(e.target.value) })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={`Total budget (${currency})`} hint="Stops when this much discount has been given.">
                <MoneyInput label="Budget" value={form.budgetMinor} onChange={(v) => set({ budgetMinor: v })} />
              </Field>
              <Field label="Priority" hint="0–1000. Higher is tried first.">
                <input aria-label="Priority" inputMode="numeric" value={form.priority} onChange={(e) => set({ priority: Math.min(1000, intOrNull(e.target.value) ?? 0) })} />
              </Field>
            </FieldRow>
            <Field label="With other promotions">
              <select aria-label="Combining" value={form.stacking} onChange={(e) => set({ stacking: e.target.value as PromotionInput['stacking'] })}>
                {Object.entries(STACKING_TEXT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <p className="muted small">Offline limits: total uses and budget are counted by the cloud. A till that is offline counts its own uses and the cloud flags any extra.</p>
          </Panel>
        </div>

        <div className="promo-side">
          <Panel title="Summary">
            <p className="promo-rule" data-testid="promo-rule">
              {rewardText(form.reward, names, currency)}
            </p>
            <ul className="promo-conditions">
              {conditionTexts(form, names, currency).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {touched && problems.length > 0 && (
              <ul className="promo-problems" role="alert">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-primary promo-save" disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving…' : id ? 'Save as new version (draft)' : 'Save draft'}
            </button>
          </Panel>
          <PreviewPanel tenantId={tenantId!} promotion={form} promotionId={id ?? null} catalog={catalog} currency={currency} disabled={problems.length > 0} />
        </div>
      </div>
    </div>
  );
};
