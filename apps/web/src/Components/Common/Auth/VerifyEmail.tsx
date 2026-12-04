import { useEffect, useState, useRef, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { APIManager } from '../../../API/ApiManager';
import { COMMON_ROUTES } from '../Routes/definitions/common-routes.def';

export interface VerifyEmailProps {
  loginPath?: string;
}

export const VerifyEmail = ({
  loginPath = `/${COMMON_ROUTES.LOGIN}`,
}: VerifyEmailProps) => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  // Verification starts as soon as the page opens with a token.
  const [verifying, setVerifying] = useState(Boolean(token));
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(
    token ? null : 'No verification token provided in the URL.',
  );

  // Resend state
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const attemptedRef = useRef(false);

  useEffect(() => {
    if (!token) return;

    if (attemptedRef.current) return;
    attemptedRef.current = true;

    APIManager.verifyEmail({ token })
      .then(async (response) => {
        setVerifying(false);
        if (response.ok) {
          setSuccess(true);
        } else {
          const errData = (await response.json().catch(() => ({}))) as {
            message?: string | string[];
          };
          const msg = Array.isArray(errData.message)
            ? errData.message.join(', ')
            : errData.message || 'Verification token is invalid or has expired.';
          setError(msg);
        }
      })
      .catch(() => {
        setVerifying(false);
        setError('Network error while verifying email.');
      });
  }, [token]);

  const handleResend = async (e: FormEvent) => {
    e.preventDefault();
    setResendMessage(null);
    setResending(true);

    try {
      const response = await APIManager.resendVerification({ email: resendEmail });
      setResending(false);
      if (response.ok) {
        setResendMessage({
          text: 'If that email is registered and unverified, a new verification link has been dispatched.',
          type: 'success',
        });
      } else {
        setResendMessage({
          text: 'Failed to request verification email. Please try again.',
          type: 'error',
        });
      }
    } catch {
      setResending(false);
      setResendMessage({
        text: 'Network connection error.',
        type: 'error',
      });
    }
  };

  return (
    <div className="container" style={{ maxWidth: '440px', marginTop: '48px' }}>
      <div className="card">
        <h2 className="auth-title">Email Verification</h2>

        {verifying && (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <p>Verifying your email token...</p>
          </div>
        )}

        {success && (
          <div>
            <div className="alert alert-success">
              Your account has been verified successfully! You may now sign in.
            </div>
            <div className="auth-action-center">
              <Link to={loginPath} className="btn btn-primary btn-full">
                Proceed to Sign In
              </Link>
            </div>
          </div>
        )}

        {error && !verifying && (
          <div>
            <div className="alert alert-error">{error}</div>

            <div style={{ marginTop: '20px' }}>
              <h4 style={{ marginBottom: '8px', fontSize: '15px' }}>
                Need a new verification link?
              </h4>
              <p style={{ color: '#64748b', fontSize: '13px', marginBottom: '12px' }}>
                Enter your email address below to receive another verification email.
              </p>

              {resendMessage && (
                <div className={`alert alert-${resendMessage.type}`}>
                  {resendMessage.text}
                </div>
              )}

              <form onSubmit={handleResend}>
                <div className="form-group">
                  <input
                    type="email"
                    required
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-outline btn-full"
                  disabled={resending}
                >
                  {resending ? 'Sending link...' : 'Resend Verification Link'}
                </button>
              </form>
            </div>

            <div className="auth-links auth-links-center" style={{ marginTop: '20px' }}>
              <Link to={loginPath}>Back to Sign In</Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VerifyEmail;

