import { API_URL } from '../../../constants';
import './Auth.scss';

export interface OAuthButtonsProps {
  labelPrefix?: string;
}

export function getOAuthLoginUrl(provider: 'google' | 'facebook' | 'github'): string {
  const origin = window.location.origin;
  const isDev = import.meta.env.VITE_DEV_MODE === 'true';
  const entryPath = isDev
    ? window.location.pathname.startsWith('/_Pages/Portal')
      ? '/_Pages/Portal'
      : '/_Pages/Website'
    : '';

  const params = new URLSearchParams();
  params.set('origin', origin);
  if (entryPath) {
    params.set('entryPath', entryPath);
  }

  return `${API_URL}/auth/${provider}?${params.toString()}`;
}

export const OAuthButtons = ({ labelPrefix = 'Sign in' }: OAuthButtonsProps) => {
  const handleOAuthClick = (provider: 'google' | 'facebook' | 'github') => {
    window.location.href = getOAuthLoginUrl(provider);
  };

  return (
    <div className="oauth-buttons-container">
      <div className="oauth-divider">
        <span>or continue with</span>
      </div>

      <div className="oauth-buttons-group">
        {/* Google */}
        <button
          type="button"
          className="btn btn-outline btn-oauth"
          onClick={() => handleOAuthClick('google')}
          title={`${labelPrefix} with Google`}
        >
          <svg className="oauth-icon" viewBox="0 0 24 24" width="18" height="18">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.15z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
            />
          </svg>
          Google
        </button>

        {/* GitHub */}
        <button
          type="button"
          className="btn btn-outline btn-oauth"
          onClick={() => handleOAuthClick('github')}
          title={`${labelPrefix} with GitHub`}
        >
          <svg className="oauth-icon" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
          </svg>
          GitHub
        </button>

        {/* Facebook */}
        <button
          type="button"
          className="btn btn-outline btn-oauth"
          onClick={() => handleOAuthClick('facebook')}
          title={`${labelPrefix} with Facebook`}
        >
          <svg className="oauth-icon" viewBox="0 0 24 24" width="18" height="18" fill="#1877F2">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
          Facebook
        </button>
      </div>
    </div>
  );
};

export default OAuthButtons;

