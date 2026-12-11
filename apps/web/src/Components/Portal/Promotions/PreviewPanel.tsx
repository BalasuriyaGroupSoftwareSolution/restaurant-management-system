import { useState } from 'react';
import { Gift, Play, Trash2 } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { ErrorBanner, Field, Panel } from '../UI/ui';
import { money } from '../UI/format';
import type { Catalog } from './catalog';
import { SKIP_TEXT, type PreviewResult, type PromotionInput } from './promotions.types';

interface SampleLine {
  key: string;
  productId: string;
  variantId: string | null;
  quantity: number;
}

/**
 * Try the promotion on a sample order: the cloud runs the same engine the
 * till runs, adds any free item the till would add, and works out tax with
 * the tax engine. Nothing is saved.
 */
export function PreviewPanel({ tenantId, promotion, promotionId, catalog, currency, disabled }: { tenantId: string; promotion: PromotionInput; promotionId: string | null; catalog: Catalog; currency: string; disabled?: boolean }) {
  const [lines, setLines] = useState<SampleLine[]>([]);
  const [pick, setPick] = useState('');
  const [at, setAt] = useState('');
  const [coupon, setCoupon] = useState('');
  const [withActive, setWithActive] = useState(false);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = (value: string) => {
    if (!value) return;
    const [productId, variantId] = value.split(':');
    setLines((l) => {
      const same = l.find((x) => x.productId === productId && x.variantId === (variantId || null));
      return same ? l.map((x) => (x === same ? { ...x, quantity: x.quantity + 1 } : x)) : [...l, { key: value + Date.now(), productId: productId!, variantId: variantId || null, quantity: 1 }];
    });
    setPick('');
    setResult(null);
  };
  const nameOf = (l: SampleLine) => {
    const p = catalog.products.find((x) => x.id === l.productId);
    const v = p?.variants.find((x) => x.id === l.variantId);
    return `${p?.name ?? '?'}${v ? ` – ${v.name}` : ''}`;
  };

  const run = async () => {
    setBusy(true);
    try {
      const r = await dfApi<PreviewResult>('post', '/promotions/preview', tenantId, {
        promotion,
        promotionId: promotionId ?? undefined,
        lines: lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
        at: at ? new Date(at).toISOString() : undefined,
        couponCodes: coupon.trim() ? [coupon.trim()] : [],
        withActive,
      });
      setResult(r);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Try it" description="Build a sample order to see what the till will do." testId="promo-preview">
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <select aria-label="Add a sample item" value={pick} onChange={(e) => add(e.target.value)}>
        <option value="">+ Add an item to the sample order…</option>
        {catalog.products.flatMap((p) =>
          p.variants.length
            ? p.variants.map((v) => (
                <option key={v.id} value={`${p.id}:${v.id}`}>
                  {p.name} – {v.name}
                </option>
              ))
            : [
                <option key={p.id} value={`${p.id}:`}>
                  {p.name}
                </option>,
              ],
        )}
      </select>
      {lines.length > 0 && (
        <ul className="promo-sample">
          {lines.map((l) => (
            <li key={l.key}>
              <input
                aria-label={`Quantity of ${nameOf(l)}`}
                inputMode="numeric"
                value={l.quantity}
                onChange={(e) => {
                  const q = Math.max(1, Math.min(999, Math.floor(Number(e.target.value)) || 1));
                  setLines((all) => all.map((x) => (x.key === l.key ? { ...x, quantity: q } : x)));
                  setResult(null);
                }}
              />
              <span>{nameOf(l)}</span>
              <button type="button" className="ui-icon-btn" aria-label={`Remove ${nameOf(l)}`} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Order time (optional)">
        <input type="datetime-local" aria-label="Sample order time" value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      {promotion.couponCode && (
        <Field label="Coupon entered">
          <input aria-label="Sample coupon" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
        </Field>
      )}
      <label className="cust-check">
        <input type="checkbox" checked={withActive} onChange={(e) => setWithActive(e.target.checked)} />
        Include promotions already running
      </label>
      <button type="button" className="btn btn-outline promo-save" disabled={busy || disabled || lines.length === 0} onClick={() => void run()}>
        <Play size={15} /> {busy ? 'Working it out…' : 'Show result'}
      </button>

      {result && (
        <div className="promo-result" data-testid="promo-result">
          <table className="ui-table">
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.quantity} × {l.name}
                    {l.free && (
                      <span className="promo-free">
                        <Gift size={13} /> added free
                      </span>
                    )}
                  </td>
                  <td className="num">
                    {l.discountMinor > 0 && <s className="muted">{money(l.grossMinor, currency)}</s>} {money(l.totalMinor, currency)}
                  </td>
                </tr>
              ))}
              <tr className="promo-total">
                <td>Discount</td>
                <td className="num">−{money(result.totals.discountMinor, currency)}</td>
              </tr>
              <tr className="promo-total">
                <td>Total (tax {money(result.totals.taxMinor, currency)})</td>
                <td className="num strong">{money(result.totals.totalMinor, currency)}</td>
              </tr>
            </tbody>
          </table>
          {result.applied.map((a) => (
            <p key={a.promotionId} className="promo-applied">
              ✓ {a.name}: saves {money(a.discountMinor, currency)}
              {a.freeUnits ? `, ${a.freeUnits} free` : ''}
            </p>
          ))}
          {result.skipped.map((s) => (
            <p key={s.promotionId} className="muted small">
              ✗ {s.name}: {SKIP_TEXT[s.reason]}
            </p>
          ))}
          <p className="muted small">
            {result.moment.branchName}, {result.moment.date} {result.moment.time}
          </p>
        </div>
      )}
    </Panel>
  );
}
