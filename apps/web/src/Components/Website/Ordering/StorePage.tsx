import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CAPTCHA_SITE_KEY } from '../../../constants';
import { Turnstile } from '../../Common/Auth/Turnstile';
import { Basket, MenuPicker } from './menu-basket';
import type { ServiceChargeSettings } from '@dineflow/shared-types';
import { basketServiceCharge, basketTotal, money, orderApi, toChoices, type BasketLine, type PublicMenu } from './ordering-api';
import { SignIn } from './account';
import { useAccount } from './use-account';
import './Ordering.scss';

interface Store {
  restaurant: string;
  branch: string;
  currencyCode: string;
  pickup: boolean;
  delivery: boolean;
  minOrderMinor: number;
  prepMinutes: number;
  customerNote: string | null;
  zones: { id: string; name: string; areas: string | null; feeMinor: number; minOrderMinor: number }[];
  scheduled: { maxDaysAhead: number } | null;
  vouchers: boolean;
  serviceCharge?: ServiceChargeSettings;
  menu: PublicMenu;
}
type VoucherCheck = { ok: true; displayCode: string; campaignName: string; kind: string; applyMinor: number; warnings: string[] } | { ok: false; message: string };
interface Placed {
  number: string;
  trackingToken: string;
  totalMinor: number;
  deliveryFeeMinor: number;
  prepMinutes: number;
}

/** A restaurant branch's own online store: pick, choose pickup or delivery, and follow the order (Phase 6). */
export const StorePage = () => {
  const { slug = '', branch = '' } = useParams();
  const navigate = useNavigate();
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<BasketLine[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [form, setForm] = useState({ channel: 'TAKEAWAY' as 'TAKEAWAY' | 'DELIVERY', name: '', phone: '', address: '', zoneId: '', note: '', website: '' });
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { token, account, signedIn, signOut } = useAccount(slug);
  const [signingIn, setSigningIn] = useState(false);
  const [when, setWhen] = useState('');
  const [voucher, setVoucher] = useState('');
  const [voucherCheck, setVoucherCheck] = useState<VoucherCheck | null>(null);
  const [points, setPoints] = useState('');
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    orderApi<Store>(`/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}`)
      .then((s) => {
        setStore(s);
        if (!s.pickup) setForm((f) => ({ ...f, channel: 'DELIVERY' }));
      })
      .catch((e: Error) => setError(e.message));
  }, [slug, branch]);

  if (error && !store) {
    return (
      <div className="ord-page">
        <div className="ord-card">
          <h1>Online ordering</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  }
  if (!store) return <div className="ord-page" />;

  const cur = store.currencyCode;
  const zone = store.zones.find((z) => z.id === form.zoneId) ?? null;
  const subtotal = basketTotal(lines);
  const service = basketServiceCharge(store.serviceCharge, form.channel, subtotal);
  const fee = form.channel === 'DELIVERY' ? (zone?.feeMinor ?? 0) : 0;
  const min = Math.max(store.minOrderMinor, form.channel === 'DELIVERY' ? (zone?.minOrderMinor ?? 0) : 0);
  const name = form.name || account?.customer.name || '';
  const phone = form.phone || account?.customer.phone || '';
  const loyalty = account?.loyalty ?? null;
  const pointsN = Math.trunc(Number(points || 0));
  const pointsValue = loyalty ? pointsN * loyalty.pointValueMinor : 0;
  const pointsCap = loyalty ? Math.floor((subtotal * loyalty.maxRedeemBp) / 10000) : 0;
  const pointsOk = !pointsN || (!!loyalty && pointsN >= loyalty.minRedeemPoints && pointsN <= loyalty.points && pointsValue <= pointsCap);
  const ready =
    lines.length > 0 &&
    subtotal >= min &&
    name.trim() &&
    phone.replace(/\D/g, '').length >= 7 &&
    pointsOk &&
    (!voucher.trim() || voucherCheck?.ok) &&
    (form.channel === 'TAKEAWAY' || (zone && form.address.trim())) &&
    (!CAPTCHA_SITE_KEY || captchaToken);

  const place = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await orderApi<Placed>(`/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}/orders`, {
        method: 'POST',
        token,
        body: {
          channel: form.channel,
          lines: toChoices(lines),
          customerName: name,
          customerPhone: phone,
          scheduledFor: when ? new Date(when).toISOString() : null,
          voucherCode: voucher.trim() || null,
          usePoints: pointsN || null,
          deliveryAddress: form.channel === 'DELIVERY' ? form.address : null,
          deliveryZoneId: form.channel === 'DELIVERY' ? form.zoneId : null,
          note: form.note || null,
          website: form.website,
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      navigate(`/order-track#t=${r.trackingToken}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const checkVoucher = async () => {
    setVoucherCheck(null);
    try {
      setVoucherCheck(await orderApi<VoucherCheck>(`/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}/voucher-check`, { method: 'POST', token, body: { code: voucher, lines: toChoices(lines), channel: form.channel } }));
    } catch (e) {
      setVoucherCheck({ ok: false, message: (e as Error).message });
    }
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const earliest = localInput(new Date(openedAt + (store.prepMinutes + 10) * 60_000));
  const latest = store.scheduled ? localInput(new Date(openedAt + store.scheduled.maxDaysAhead * 86_400_000)) : '';

  return (
    <div className="ord-page">
      <header className="ord-head">
        <div>
          <h1>{store.restaurant}</h1>
          <p className="ord-muted">
            {store.branch} · ready in about {store.prepMinutes} minutes
          </p>
          {store.customerNote && <p className="ord-note">{store.customerNote}</p>}
        </div>
        <div className="ord-account">
          {account ? (
            <>
              <span>
                Signed in as <strong>{account.customer.name}</strong>
                {account.loyalty && ` · ${account.loyalty.points} points`}
              </span>{' '}
              <button type="button" className="ord-btn" onClick={signOut}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" className="ord-btn" onClick={() => setSigningIn(true)}>
              Sign in
            </button>
          )}
        </div>
      </header>
      {signingIn && !account && (
        <div className="ord-card">
          <h2>Sign in</h2>
          <p className="ord-muted">No password: we email you a code. Signed in, you see your orders and can use your points.</p>
          <SignIn
            slug={slug}
            onDone={(t) => {
              signedIn(t);
              setSigningIn(false);
            }}
            onCancel={() => setSigningIn(false)}
          />
        </div>
      )}
      {account?.orders && account.orders.length > 0 && lines.length === 0 && (
        <div className="ord-card">
          <h2>Order again</h2>
          {account.orders.slice(0, 3).map((o) => (
            <p key={o.number} className="ord-total">
              <span>
                {new Date(o.placedAt).toLocaleDateString()} · {o.lines.map((l) => `${l.quantity} × ${l.name}${l.variantName ? ` (${l.variantName})` : ''}`).join(', ')}
              </span>
              <button
                type="button"
                className="ord-btn"
                onClick={() => {
                  const menu = store.menu;
                  const again: BasketLine[] = [];
                  for (const l of o.lines) {
                    const p = menu.products.find((x) => x.id === l.productId);
                    if (!p) continue;
                    const v = p.variants.find((x) => x.id === l.variantId) ?? null;
                    if (p.variants.length && !v) continue;
                    const mods = menu.modifierGroups.flatMap((g) => g.modifiers).filter((m) => l.modifierIds.includes(m.id));
                    const ids = mods.map((m) => m.id);
                    again.push({
                      key: `${p.id}|${v?.id ?? ''}|${[...ids].sort().join(',')}|`,
                      productId: p.id,
                      variantId: v?.id ?? null,
                      modifierIds: ids,
                      quantity: l.quantity,
                      note: '',
                      label: [p.name, v?.name, mods.map((m) => m.name).join(', ')].filter(Boolean).join(' · '),
                      unitPriceMinor: (v?.priceMinor ?? p.priceMinor) + mods.reduce((sum, m) => sum + m.priceMinor, 0),
                    });
                  }
                  setLines(again);
                }}
              >
                Add these
              </button>
            </p>
          ))}
        </div>
      )}
      <div className="ord-layout">
        <MenuPicker menu={store.menu} currency={cur} lines={lines} onChange={setLines} />
        <aside className="ord-card ord-side">
          <h2>Your order</h2>
          <Basket currency={cur} lines={lines} onChange={setLines} />
          {lines.length > 0 && (
            <p className="ord-total">
              <span>Items</span>
              <strong>{money(cur, subtotal)}</strong>
            </p>
          )}
          {min > 0 && subtotal < min && lines.length > 0 && <p className="ord-warn">The smallest order is {money(cur, min)}.</p>}
          {!checkout ? (
            <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!lines.length} onClick={() => setCheckout(true)}>
              Continue
            </button>
          ) : (
            <div className="ord-form">
              <div className="ord-chips">
                {store.pickup && (
                  <button type="button" className={form.channel === 'TAKEAWAY' ? 'is-on' : ''} onClick={() => setForm({ ...form, channel: 'TAKEAWAY' })}>
                    Pickup
                  </button>
                )}
                {store.delivery && (
                  <button type="button" className={form.channel === 'DELIVERY' ? 'is-on' : ''} onClick={() => setForm({ ...form, channel: 'DELIVERY' })}>
                    Delivery
                  </button>
                )}
              </div>
              <label>
                Your name
                <input autoComplete="name" maxLength={120} value={name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label>
                Phone
                <input autoComplete="tel" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </label>
              {store.scheduled && (
                <label>
                  When
                  <select aria-label="When" value={when ? 'later' : 'now'} onChange={(e) => setWhen(e.target.value === 'later' ? earliest : '')}>
                    <option value="now">As soon as possible</option>
                    <option value="later">Later</option>
                  </select>
                  {when && <input type="datetime-local" aria-label="Date and time" min={earliest} max={latest} value={when} onChange={(e) => setWhen(e.target.value)} />}
                </label>
              )}
              {store.vouchers && (
                <label>
                  Voucher (optional)
                  <span className="ord-row">
                    <input
                      maxLength={40}
                      value={voucher}
                      onChange={(e) => {
                        setVoucher(e.target.value);
                        setVoucherCheck(null);
                      }}
                    />
                    <button type="button" className="ord-btn" disabled={!voucher.trim()} onClick={() => void checkVoucher()}>
                      Check
                    </button>
                  </span>
                  {voucherCheck && (voucherCheck.ok ? <span className="ord-ok">{voucherCheck.campaignName}{voucherCheck.applyMinor ? `: ${money(cur, voucherCheck.applyMinor)} off when you pay` : ': the discount is taken when you pay'}</span> : <span className="ord-warn">{voucherCheck.message}</span>)}
                </label>
              )}
              {loyalty && loyalty.points >= loyalty.minRedeemPoints && (
                <label>
                  Use points (you have {loyalty.points}; at least {loyalty.minRedeemPoints})
                  <input type="number" min={0} max={loyalty.points} value={points} onChange={(e) => setPoints(e.target.value)} />
                  {pointsN > 0 && (pointsOk ? <span className="ord-ok">{money(cur, pointsValue)} off when you pay</span> : <span className="ord-warn">Points can pay up to {money(cur, pointsCap)} of this order.</span>)}
                </label>
              )}
              {form.channel === 'DELIVERY' && (
                <>
                  <label>
                    Area
                    <select value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })}>
                      <option value="">Choose…</option>
                      {store.zones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name} ({money(cur, z.feeMinor)}){z.areas ? `: ${z.areas}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Address
                    <textarea autoComplete="street-address" maxLength={300} rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  </label>
                </>
              )}
              <label>
                Note (optional)
                <input maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </label>
              <input className="ord-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
              {CAPTCHA_SITE_KEY && <Turnstile siteKey={CAPTCHA_SITE_KEY} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} onError={() => setError('The robot check failed. Please try again.')} />}
              {service > 0 && (
                <p className="ord-total">
                  <span>Service charge {store.serviceCharge!.basisPoints / 100}%</span>
                  <strong>{money(cur, service)}</strong>
                </p>
              )}
              {fee > 0 && (
                <p className="ord-total">
                  <span>Delivery</span>
                  <strong>{money(cur, fee)}</strong>
                </p>
              )}
              <p className="ord-total">
                <span>To pay {form.channel === 'DELIVERY' ? 'on delivery' : 'when you collect'}</span>
                <strong>{money(cur, subtotal + service + fee)}</strong>
              </p>
              {error && <p className="ord-warn">{error}</p>}
              <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!ready || busy} onClick={() => void place()}>
                {busy ? 'Sending…' : 'Place order'}
              </button>
              <p className="ord-muted ord-small">The restaurant confirms your order and its final price.{(voucherCheck?.ok || pointsN > 0) && ' Your voucher and points are taken off when you pay.'}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
