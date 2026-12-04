import { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../Context/AuthContext';
import { LoadingIndicator } from '../LoadingIndicator';
import { COMMON_ROUTES } from '../Routes/definitions/common-routes.def';

export interface AuthCallbackProps {
  dashboardPath?: string;
  loginPath?: string;
}

export const AuthCallback = ({
  dashboardPath = `/${COMMON_ROUTES.DASHBOARD}`,
  loginPath = `/${COMMON_ROUTES.LOGIN}`,
}: AuthCallbackProps) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { checkAuth } = useAuth();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const processedRef = useRef(false);

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    const status = searchParams.get('status');
    const error = searchParams.get('error');

    if (error) {
      navigate(`${loginPath}?error=${encodeURIComponent(error)}`, { replace: true });
      return;
    }

    if (status === 'success') {
      checkAuth()
        .then(() => {
          navigate(dashboardPath, { replace: true });
        })
        .catch(() => {
          setErrorMessage('Session synchronization failed. Redirecting to login...');
          setTimeout(() => {
            navigate(`${loginPath}?error=auth_sync_failed`, { replace: true });
          }, 1500);
        });
      return;
    }

    // Fallback if neither status nor error is present
    navigate(loginPath, { replace: true });
  }, [searchParams, navigate, checkAuth, dashboardPath, loginPath]);

  if (errorMessage) {
    return (
      <div className="container" style={{ maxWidth: '440px', marginTop: '48px' }}>
        <div className="alert alert-error">{errorMessage}</div>
      </div>
    );
  }

  return (
    <div className="container" style={{ textAlign: 'center', marginTop: '64px' }}>
      <LoadingIndicator />
      <p style={{ marginTop: '12px', color: '#64748b' }}>
        Completing social sign-in...
      </p>
    </div>
  );
};

export default AuthCallback;
