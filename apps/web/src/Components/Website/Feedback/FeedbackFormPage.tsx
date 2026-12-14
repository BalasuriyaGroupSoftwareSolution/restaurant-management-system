import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CAPTCHA_SITE_KEY } from '../../../constants';
import { Turnstile } from '../../Common/Auth/Turnstile';
import { orderApi } from '../Ordering/ordering-api';
import '../Ordering/Ordering.scss';

const TOPICS = [
  ['FOOD', 'Food'],
  ['SERVICE', 'Service'],
  ['SPEED', 'Waiting time'],
  ['CLEANLINESS', 'Cleanliness'],
  ['VALUE', 'Value for money'],
  ['OTHER', 'Something else'],
] as const;

/** A guest's feedback form, opened from the QR code on a receipt (?r=receipt number) or the restaurant's link. */
export function FeedbackFormPage() {
  const { slug = '', branch = '' } = useParams();
  const [params] = useSearchParams();
  const [place, setPlace] = useState<{ restaurant: string; branch: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [form, setForm] = useState({ rating: 0, topic: '' as string, comment: '', guestName: '', guestPhone: '', mayContact: false, website: '' });

  useEffect(() => {
    orderApi<{ restaurant: string; branch: string }>(`/public/feedback/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}`)
      .then(setPlace)
      .catch(() => setError('This feedback page is not open.'));
  }, [slug, branch]);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await orderApi(`/public/feedback/${encodeURIComponent(slug)}/${encodeURIComponent(branch)}`, {
        method: 'POST',
        body: {
          rating: form.rating,
          topic: form.topic || null,
          comment: form.comment || null,
          guestName: form.guestName || null,
          guestPhone: form.guestPhone || null,
          mayContact: form.mayContact,
          receiptNo: params.get('r') || null,
          website: form.website,
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const low = form.rating > 0 && form.rating <= 3;
  return (
    <div className="ord-page">
      <div className="ord-card ord-narrow">
        {!place && error && <p>{error}</p>}
        {place && done && (
          <>
            <h1>Thank you</h1>
            <p className="ord-ok">{form.mayContact ? 'We have your feedback and will call you back.' : 'We have your feedback. It helps us do better.'}</p>
          </>
        )}
        {place && !done && (
          <>
            <h1>How was your visit?</h1>
            <p className="ord-muted">
              {place.restaurant}, {place.branch}
            </p>
            <div className="ord-stars" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={form.rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= form.rating ? 'is-on' : ''} onClick={() => setForm({ ...form, rating: n })}>
                  ★
                </button>
              ))}
            </div>
            {form.rating > 0 && (
              <>
                <p className="ord-small">{low ? 'Sorry to hear that. What went wrong?' : 'What did you like most?'}</p>
                <div className="ord-chips">
                  {TOPICS.map(([id, label]) => (
                    <button key={id} type="button" className={form.topic === id ? 'is-on' : ''} onClick={() => setForm({ ...form, topic: form.topic === id ? '' : id })}>
                      {label}
                    </button>
                  ))}
                </div>
                <label>
                  Tell us more (optional)
                  <textarea rows={3} maxLength={1000} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} />
                </label>
                <label>
                  Your name (optional)
                  <input maxLength={120} value={form.guestName} onChange={(e) => setForm({ ...form, guestName: e.target.value })} />
                </label>
                <label>
                  Phone (optional)
                  <input inputMode="tel" maxLength={30} value={form.guestPhone} onChange={(e) => setForm({ ...form, guestPhone: e.target.value })} />
                </label>
                <label className="ord-check">
                  <input type="checkbox" checked={form.mayContact} onChange={(e) => setForm({ ...form, mayContact: e.target.checked })} /> The manager may call me about this
                </label>
                <input className="ord-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
                {CAPTCHA_SITE_KEY && <Turnstile siteKey={CAPTCHA_SITE_KEY} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} onError={() => setError('The robot check failed. Please try again.')} />}
                {error && <p className="ord-warn">{error}</p>}
                <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={sending || (form.mayContact && !form.guestPhone.trim()) || (!!CAPTCHA_SITE_KEY && !captchaToken)} onClick={() => void send()}>
                  {sending ? 'Sending…' : 'Send feedback'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
