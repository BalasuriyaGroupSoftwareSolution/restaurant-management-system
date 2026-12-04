import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './Context/AuthContext';
import { LoadingIndicator } from './Components/Common/LoadingIndicator';
import { COMMON_ROUTES } from './Components/Common/Routes/definitions/common-routes.def';

interface ProtectedRouteProps {
  children: ReactNode;
  isAuthPage?: boolean;
}

export const ProtectedRoute = ({ children, isAuthPage = false }: ProtectedRouteProps) => {
  const { loading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingIndicator />;
  }

  if (!isAuthenticated && isAuthPage) {
    return <>{children}</>;
  }

  if (!isAuthenticated && !isAuthPage) {
    return <Navigate to={`/${COMMON_ROUTES.LOGIN}`} state={{ from: location }} replace />;
  }

  if (isAuthenticated && isAuthPage) {
    const intendedPath = (location.state as { from?: { pathname: string } })?.from?.pathname;
    return <Navigate to={intendedPath ?? `/${COMMON_ROUTES.DASHBOARD}`} replace />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
