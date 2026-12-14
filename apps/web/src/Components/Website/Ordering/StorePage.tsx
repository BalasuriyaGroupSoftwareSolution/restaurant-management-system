import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CAPTCHA_SITE_KEY } from '../../../constants';
import { Turnstile } from '../../Common/Auth/Turnstile';
import { Basket, MenuPicker } from './menu-basket';
import { basketTotal, money, orderApi, toChoices, type BasketLine, type PublicMenu } from './ordering-api';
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
  menu: PublicMenu;
}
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
  const fee = form.channel === 'DELIVERY' ? (zone?.feeMinor ?? 0) : 0;
  const min = Math.max(store.minOrderMinor, form.channel === 'DELIVERY' ? (zone?.minOrderMinor ?? 0) : 0);
  const ready =
    lines.length > 0 &&
    subtotal >= min &&
    form.name.trim() &&
    form.phone.replace(/\D/g, '').length >= 7 &&
    (form.channel === 'TAKEAWAY' || (zone && form.address.trim())) &&
    (!CAPTCHA_SITE_KEY || captchaToken);

  const place = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await orderApi<Placed>(`/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}/orders`, {
        method: 'POST',
        body: {
          channel: form.channel,
          lines: toChoices(lines),
          customerName: form.name,
          customerPhone: form.phone,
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
      </header>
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
                <input autoComplete="name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label>
                Phone
                <input autoComplete="tel" inputMode="tel" maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </label>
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
              {fee > 0 && (
                <p className="ord-total">
                  <span>Delivery</span>
                  <strong>{money(cur, fee)}</strong>
                </p>
              )}
              <p className="ord-total">
                <span>To pay {form.channel === 'DELIVERY' ? 'on delivery' : 'when you collect'}</span>
                <strong>{money(cur, subtotal + fee)}</strong>
              </p>
              {error && <p className="ord-warn">{error}</p>}
              <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!ready || busy} onClick={() => void place()}>
                {busy ? 'Sending…' : 'Place order'}
              </button>
              <p className="ord-muted ord-small">The restaurant confirms your order and its final price.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
