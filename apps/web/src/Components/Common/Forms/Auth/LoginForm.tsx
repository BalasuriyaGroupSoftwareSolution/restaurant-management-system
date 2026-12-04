import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../../Context/useAuth';
import { APIManager } from '../../../../API/ApiManager';
import { COMMON_ROUTES } from '../../Routes/definitions/common-routes.def';
import { OAuthButtons } from '../../Auth/OAuthButtons';
import { Turnstile } from '../../Auth/Turnstile';
import { CAPTCHA_SITE_KEY } from '../../../../constants';
import './AuthForms.scss';

export interface LoginFormProps {
  dashboardPath?: string;
  forgotPasswordPath?: string;
  signupPath?: string;
  submitButtonText?: string;
  onSuccess?: () => void;
}

export const LoginForm = ({
  dashboardPath = `/${COMMON_ROUTES.DASHBOARD}`,
  forgotPasswordPath = `/${COMMON_ROUTES.FORGOT_PASSWORD}`,
  signupPath = `/${COMMON_ROUTES.SIGNUP}`,
  submitButtonText = 'Sign In',
  onSuccess,
}: LoginFormProps) => {
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [requireCaptcha, setRequireCaptcha] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Resend verification state
  const [showResend, setShowResend] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendSuccess, setResendSuccess] = useState<string | null>(null);

  const { login } = useAuth();
  const navigate = useNavigate();

  // An OAuth error comes back in the URL; show it until the user submits the form.
  const oauthErrorMessage = describeOAuthError(searchParams.get('error'));
  const shownError = error ?? oauthErrorMessage;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setShowResend(false);
    setResendSuccess(null);

    if (requireCaptcha && !captchaToken && CAPTCHA_SITE_KEY) {
      setError('Please complete the captcha challenge.');
      return;
    }

    setSubmitting(true);

    const result = await login({
      userEmail: email,
      password,
      ...(captchaToken ? { captchaToken } : {}),
    });
    setSubmitting(false);

    if (result.success) {
      if (onSuccess) {
        onSuccess();
      } else {
        navigate(dashboardPath, { replace: true });
      }
    } else {
      const errMsg = result.message || 'Login failed';
      setError(errMsg);
      if (errMsg.toLowerCase().includes('captcha')) {
        setRequireCaptcha(true);
      }
      if (errMsg.toLowerCase().includes('pending verification')) {
        setShowResend(true);
      }
    }
  };

  const handleResendVerification = async () => {
    if (!email) return;
    setResending(true);
    setResendSuccess(null);
    try {
      const res = await APIManager.resendVerification({ email });
      setResending(false);
      if (res.ok) {
        setResendSuccess('Verification link dispatched! Please check your inbox.');
      } else {
        setError('Failed to resend verification email.');
      }
    } catch {
      setResending(false);
      setError('Network connection error.');
    }
  };

  return (
    <div>
      {shownError && <div className="alert alert-error">{shownError}</div>}
      {resendSuccess && <div className="alert alert-success">{resendSuccess}</div>}

      {showResend && !resendSuccess && (
        <div className="alert alert-info" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Your account is pending email verification.</span>
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            disabled={resending}
            onClick={handleResendVerification}
          >
            {resending ? 'Sending...' : 'Resend Email'}
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="form-group">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </div>

        {requireCaptcha && CAPTCHA_SITE_KEY && (
          <Turnstile
            siteKey={CAPTCHA_SITE_KEY}
            onSuccess={(token) => setCaptchaToken(token)}
            onExpire={() => setCaptchaToken(null)}
            onError={() => setError('Captcha verification error. Please try again.')}
          />
        )}

        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={submitting}
        >
          {submitting ? 'Signing in...' : submitButtonText}
        </button>
      </form>

      <OAuthButtons labelPrefix="Sign in" />

      <div className="auth-links">
        <Link to={forgotPasswordPath}>Forgot password?</Link>
        <Link to={signupPath}>Create account</Link>
      </div>
    </div>
  );
};

export default LoginForm;

function describeOAuthError(code: string | null): string | null {
  if (!code) return null;
  if (code === 'access_denied') return 'Social sign-in was cancelled or access was denied.';
  if (code === 'oauth_failed') {
    return 'Social sign-in failed. Please try again or use your email and password.';
  }
  return `Authentication error: ${code}`;
}
