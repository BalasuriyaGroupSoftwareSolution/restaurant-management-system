
import { getOAuthLoginUrl } from './oauth-login-url';
import './Auth.scss';

export interface OAuthButtonsProps {
  labelPrefix?: string;
}

export const OAuthButtons = ({ labelPrefix = 'Sign in' }: OAuthButtonsProps) => {
  // OAuth providers will be enabled individually when credentials are configured.
  const providers: Array<'google' | 'facebook' | 'github'> = [];

  if (providers.length === 0) {
    return null;
  }

  const handleOAuthClick = (provider: 'google' | 'facebook' | 'github') => {
    window.location.assign(getOAuthLoginUrl(provider));
  };

  return (
    <div className="oauth-buttons-container">
      <div className="oauth-divider">
        <span>or continue with</span>
      </div>

      <div className="oauth-buttons-group">
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            className="btn btn-outline btn-oauth"
            onClick={() => handleOAuthClick(provider)}
            title={`${labelPrefix} with ${provider}`}
          >
            {provider.charAt(0).toUpperCase() + provider.slice(1)}
          </button>
        ))}
      </div>
    </div>
  );
};

export default OAuthButtons;
