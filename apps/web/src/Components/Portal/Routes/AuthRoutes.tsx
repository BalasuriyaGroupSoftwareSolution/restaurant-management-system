import { Route } from 'react-router-dom';
import { Login } from '../Auth/Login';
import { Signup } from '../Auth/Signup';
import { ForgotPassword } from '../Auth/ForgotPassword';
import { ResetPassword } from '../Auth/ResetPassword';
import { VerifyEmail } from '../../Common/Auth/VerifyEmail';
import { AuthCallback } from '../../Common/Auth/AuthCallback';
import { ProtectedRoute } from '../../../ProtectedRoute';
import { PORTAL_ROUTES } from './definitions/portal-routes.def';

export function AuthRoutes() {
  return [
    <Route
      key="portal-login"
      path={PORTAL_ROUTES.LOGIN}
      element={
        <ProtectedRoute isAuthPage>
          <Login />
        </ProtectedRoute>
      }
    />,
    <Route
      key="portal-signup"
      path={PORTAL_ROUTES.SIGNUP}
      element={
        <ProtectedRoute isAuthPage>
          <Signup />
        </ProtectedRoute>
      }
    />,
    <Route
      key="portal-forgot-password"
      path={PORTAL_ROUTES.FORGOT_PASSWORD}
      element={
        <ProtectedRoute isAuthPage>
          <ForgotPassword />
        </ProtectedRoute>
      }
    />,
    <Route
      key="portal-reset-password"
      path={PORTAL_ROUTES.RESET_PASSWORD}
      element={
        <ProtectedRoute isAuthPage>
          <ResetPassword />
        </ProtectedRoute>
      }
    />,
    <Route
      key="portal-verify-email"
      path={PORTAL_ROUTES.VERIFY_EMAIL}
      element={<VerifyEmail loginPath={`/${PORTAL_ROUTES.LOGIN}`} />}
    />,
    <Route
      key="portal-auth-callback"
      path={PORTAL_ROUTES.AUTH_CALLBACK}
      element={
        <AuthCallback
          dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`}
          loginPath={`/${PORTAL_ROUTES.LOGIN}`}
        />
      }
    />,
  ];
}
