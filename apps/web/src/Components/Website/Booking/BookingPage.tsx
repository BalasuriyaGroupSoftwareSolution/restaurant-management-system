import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { dfApi } from '../../../API/dineflowApi';
import { CAPTCHA_SITE_KEY } from '../../../constants';
import { Turnstile } from '../../Common/Auth/Turnstile';
import './Booking.scss';

interface Info {
  restaurant: string;
  branch: string;
  timeZone: string;
  today: string;
  maxPartySize: number;
  horizonDays: number;
  guestNote: string | null;
}
interface Booked {
  reference: string | null;
  restaurant?: string;
  branch?: string;
  date?: string;
  time?: string;
  partySize?: number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The public booking page for one branch: /book/<restaurant>/<branch code>.
 * Guests pick a day, party size and a free time, then leave a name and phone.
 */
export function BookingPage() {
  const { slug = '', branch = '' } = useParams();
  const base = `/public/reservations/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}`;
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [party, setParty] = useState(2);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', note: '', website: '' });
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Booked | null>(null);

  useEffect(() => {
    dfApi<Info>('get', base)
      .then((i) => {
        setInfo(i);
        setDate(i.today);
      })
      .catch((e: unknown) => setError(message(e)));
  }, [base]);

  useEffect(() => {
    if (!date) return;
    let live = true;
    dfApi<string[]>('get', `${base}/slots?date=${date}&party=${party}`)
      .then((s) => {
        if (!live) return;
        setSlots(s);
        setTime((t) => (s.includes(t) ? t : ''));
      })
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [base, date, party]);

  const book = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(await dfApi<Booked>('post', base, null, { date, time, partySize: party, guestName: form.name, guestPhone: form.phone, note: form.note || null, website: form.website, ...(captchaToken ? { captchaToken } : {}) }));
    } catch (e) {
      setError(message(e));
      const s = await dfApi<string[]>('get', `${base}/slots?date=${date}&party=${party}`).catch(() => null);
      if (s) setSlots(s);
    } finally {
      setBusy(false);
    }
  };

  if (!info)
    return (
      <main className="booking">
        <div className="booking-card">{error ? <p className="booking-error">{error}</p> : <p>Loading…</p>}</div>
      </main>
    );

  if (done?.reference)
    return (
      <main className="booking">
        <div className="booking-card" data-testid="booking-done">
          <h1>You are booked</h1>
          <p>
            {done.restaurant}, {done.branch}
          </p>
          <p className="booking-big">
            {longDate(done.date!)} at {done.time}, {done.partySize} {done.partySize === 1 ? 'guest' : 'guests'}
          </p>
          <p>
            Your booking reference is <strong>{done.reference}</strong>. Quote it if you call to change the booking.
          </p>
        </div>
      </main>
    );

  const canBook = !!time && form.name.trim().length > 0 && form.phone.replace(/\D/g, '').length >= 7 && (!CAPTCHA_SITE_KEY || !!captchaToken) && !busy;
  return (
    <main className="booking">
      <div className="booking-card">
        <h1>Book a table</h1>
        <p className="booking-sub">
          {info.restaurant}, {info.branch}
        </p>
        {info.guestNote && <p className="booking-note">{info.guestNote}</p>}

        <div className="booking-row">
          <label>
            Day
            <input type="date" value={date} min={info.today} max={addDays(info.today, info.horizonDays)} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Guests
            <select value={party} onChange={(e) => setParty(Number(e.target.value))}>
              {Array.from({ length: info.maxPartySize }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="booking-hint">For more than {info.maxPartySize} guests, please call the restaurant.</p>

        <h2>Time</h2>
        {slots === null ? (
          <p>Looking for free tables…</p>
        ) : slots.length === 0 ? (
          <p className="booking-hint">No free tables that day for {party}. Try another day.</p>
        ) : (
          <div className="booking-slots" role="radiogroup" aria-label="Time">
            {slots.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={s === time} className={s === time ? 'is-on' : ''} onClick={() => setTime(s)}>
                {s}
              </button>
            ))}
          </div>
        )}

        {time && (
          <>
            <h2>Your details</h2>
            <label>
              Name
              <input autoComplete="name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              Phone
              <input autoComplete="tel" inputMode="tel" maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label>
              Anything we should know? (optional)
              <textarea maxLength={500} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
            {/* Hidden from people; bots fill it in. */}
            <input className="booking-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            {CAPTCHA_SITE_KEY && <Turnstile siteKey={CAPTCHA_SITE_KEY} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} onError={() => setError('The robot check failed. Please try again.')} />}
            {error && <p className="booking-error">{error}</p>}
            <button type="button" className="booking-submit" disabled={!canBook} onClick={() => void book()}>
              {busy ? 'Booking…' : `Book for ${party} at ${time}`}
            </button>
          </>
        )}
        {!time && error && <p className="booking-error">{error}</p>}
      </div>
    </main>
  );
}
