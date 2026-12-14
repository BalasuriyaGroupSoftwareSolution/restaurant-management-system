import { useState } from 'react';
import { CAPTCHA_SITE_KEY } from '../../../constants';
import { Turnstile } from '../../Common/Auth/Turnstile';
import { orderApi } from './ordering-api';

/** Sign in with a code sent by email. New customers give a name and phone number once. */
export function SignIn({ slug, onDone, onCancel }: { slug: string; onDone: (token: string) => void; onCancel: () => void }) {
  const [step, setStep] = useState<'email' | 'code' | 'new'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/public/order/account/${encodeURIComponent(slug)}`;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await orderApi(`${base}/code`, { method: 'POST', body: { email, ...(captchaToken ? { captchaToken } : {}) } });
      setStep('code');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await orderApi<{ token: string }>(`${base}/verify`, { method: 'POST', body: { email, code, ...(step === 'new' ? { name, phone, marketingConsent: consent } : {}) } });
      onDone(r.token);
    } catch (e) {
      if ((e as Error & { status?: number }).status === 428) setStep('new');
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ord-form">
      {step === 'email' && (
        <>
          <label>
            Email
            <input type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {CAPTCHA_SITE_KEY && <Turnstile siteKey={CAPTCHA_SITE_KEY} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} onError={() => setError('The robot check failed. Please try again.')} />}
          <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (!!CAPTCHA_SITE_KEY && !captchaToken)} onClick={() => void send()}>
            Email me a code
          </button>
        </>
      )}
      {step !== 'email' && (
        <label>
          The 6-digit code we emailed to {email}
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </label>
      )}
      {step === 'new' && (
        <>
          <p className="ord-muted ord-small">Welcome! Tell us who you are, once.</p>
          <label>
            Your name
            <input autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Phone
            <input autoComplete="tel" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="ord-check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Send me offers by email
          </label>
        </>
      )}
      {step !== 'email' && (
        <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={busy || code.length !== 6 || (step === 'new' && (!name.trim() || phone.replace(/\D/g, '').length < 7))} onClick={() => void verify()}>
          Sign in
        </button>
      )}
      {error && <p className="ord-warn">{error}</p>}
      <button type="button" className="ord-btn ord-wide" onClick={onCancel}>
        Order without signing in
      </button>
    </div>
  );
}
