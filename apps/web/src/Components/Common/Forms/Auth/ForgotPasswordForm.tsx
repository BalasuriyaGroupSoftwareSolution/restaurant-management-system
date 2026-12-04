import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { APIManager } from '../../../../API/ApiManager';
import { usePasswordReset } from '../../../../Context/PasswordResetContext';
import { COMMON_ROUTES } from '../../Routes/definitions/common-routes.def';
import { Turnstile } from '../../Auth/Turnstile';
import { CAPTCHA_SITE_KEY } from '../../../../constants';
import './AuthForms.scss';

export interface ForgotPasswordFormProps {
  loginPath?: string;
  resetPasswordPath?: string;
  submitButtonText?: string;
  onSuccess?: (resetToken?: string) => void;
}

export const ForgotPasswordForm = ({
  loginPath = `/${COMMON_ROUTES.LOGIN}`,
  resetPasswordPath = `/${COMMON_ROUTES.RESET_PASSWORD}`,
  submitButtonText = 'Send Reset Link',
  onSuccess,
}: ForgotPasswordFormProps) => {
  const [email, setEmail] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const { storeResetToken } = usePasswordReset();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await APIManager.forgotPassword({
        email,
        ...(captchaToken ? { captchaToken } : {}),
      });
      setSubmitting(false);

      if (response.ok) {
        setSuccess(true);
        const data = (await response.json().catch(() => ({}))) as { resetToken?: string };
        if (data.resetToken) {
          storeResetToken(data.resetToken);
        }
        if (onSuccess) {
          onSuccess(data.resetToken);
        }
      } else {
        const errorData = (await response.json().catch(() => ({}))) as { message?: string | string[] };
        const message = Array.isArray(errorData.message)
          ? errorData.message.join(', ')
          : errorData.message || 'Failed to send reset instructions';
        setError(message);
      }
    } catch {
      setSubmitting(false);
      setError('Network connection failed');
    }
  };

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {success && (
        <div className="alert alert-success">
          If an account with that email exists, password reset instructions have been sent.
        </div>
      )}

      {!success ? (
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

          {CAPTCHA_SITE_KEY && (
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
            {submitting ? 'Sending...' : submitButtonText}
          </button>
        </form>
      ) : (
        <div className="auth-action-center">
          <Link to={resetPasswordPath} className="btn btn-outline">
            Enter Reset Code / Token
          </Link>
        </div>
      )}

        <div className="auth-links auth-links-center">
        <Link to={loginPath}>Back to Login</Link>
      </div>
    </div>
  );
};

export default ForgotPasswordForm;
