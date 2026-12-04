import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../../Context/AuthContext';
import { COMMON_ROUTES } from '../../Routes/definitions/common-routes.def';
import { OAuthButtons } from '../../Auth/OAuthButtons';
import './AuthForms.scss';

export interface SignupFormProps {
  loginPath?: string;
  submitButtonText?: string;
  onSuccess?: () => void;
}

export const SignupForm = ({
  loginPath = `/${COMMON_ROUTES.LOGIN}`,
  submitButtonText = 'Sign Up',
  onSuccess,
}: SignupFormProps) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const { signup } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const result = await signup({ firstName, lastName, email, password });
    setSubmitting(false);

    if (result.success) {
      setSuccess(true);
      if (onSuccess) {
        onSuccess();
      } else {
        setTimeout(() => {
          navigate(loginPath);
        }, 3000);
      }
    } else {
      setError(result.message || 'Signup failed');
    }
  };

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {success && (
        <div className="alert alert-success">
          Account created successfully! Please check your email inbox to verify your account before logging in.
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="firstName">First Name</label>
          <input
            id="firstName"
            type="text"
            required
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="John"
          />
        </div>

        <div className="form-group">
          <label htmlFor="lastName">Last Name</label>
          <input
            id="lastName"
            type="text"
            required
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Doe"
          />
        </div>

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
            placeholder="Min. 8 characters"
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={submitting || success}
        >
          {submitting ? 'Creating account...' : submitButtonText}
        </button>
      </form>

      <OAuthButtons labelPrefix="Sign up" />

      <div className="auth-links auth-links-center">
        <span>Already have an account? <Link to={loginPath}>Sign in</Link></span>
      </div>
    </div>
  );
};

export default SignupForm;
