import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { APIManager } from '../../../../API/ApiManager';
import { usePasswordReset } from '../../../../Context/PasswordResetContext';
import { COMMON_ROUTES } from '../../Routes/definitions/common-routes.def';
import './AuthForms.scss';

export interface ResetPasswordFormProps {
  loginPath?: string;
  submitButtonText?: string;
  onSuccess?: () => void;
}

export const ResetPasswordForm = ({
  loginPath = `/${COMMON_ROUTES.LOGIN}`,
  submitButtonText = 'Update Password',
  onSuccess,
}: ResetPasswordFormProps) => {
  const [searchParams] = useSearchParams();
  const { resetToken, storeResetToken } = usePasswordReset();
  const navigate = useNavigate();

  const [token, setToken] = useState(() => searchParams.get('token') || resetToken || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setSubmitting(true);

    try {
      const response = await APIManager.resetPassword({ token, newPassword });
      setSubmitting(false);

      if (response.ok) {
        setSuccess(true);
        storeResetToken(null);
        if (onSuccess) {
          onSuccess();
        } else {
          setTimeout(() => {
            navigate(loginPath);
          }, 1500);
        }
      } else {
        const errorData = (await response.json().catch(() => ({}))) as { message?: string | string[] };
        const message = Array.isArray(errorData.message)
          ? errorData.message.join(', ')
          : errorData.message || 'Failed to reset password';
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
          Password reset successfully! Redirecting to login...
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="token">Reset Token</label>
          <input
            id="token"
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste token or check your email link"
          />
        </div>

        <div className="form-group">
          <label htmlFor="newPassword">New Password</label>
          <input
            id="newPassword"
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password"
          />
        </div>

        <div className="form-group">
          <label htmlFor="confirmPassword">Confirm Password</label>
          <input
            id="confirmPassword"
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={submitting || success}
        >
          {submitting ? 'Updating...' : submitButtonText}
        </button>
      </form>

      <div className="auth-links auth-links-center">
        <Link to={loginPath}>Back to Login</Link>
      </div>
    </div>
  );
};

export default ResetPasswordForm;
