import { Route } from 'react-router-dom';
import { Login } from '../Auth/Login';
import { Signup } from '../Auth/Signup';
import { ForgotPassword } from '../Auth/ForgotPassword';
import { ResetPassword } from '../Auth/ResetPassword';
import { VerifyEmail } from '../../Common/Auth/VerifyEmail';
import { AuthCallback } from '../../Common/Auth/AuthCallback';
import { ProtectedRoute } from '../../../ProtectedRoute';
import { WEBSITE_ROUTES } from './definitions/website-routes.def';

export function AuthRoutes() {
  return [
    <Route
      key="website-login"
      path={WEBSITE_ROUTES.LOGIN}
      element={
        <ProtectedRoute isAuthPage>
          <Login />
        </ProtectedRoute>
      }
    />,
    <Route
      key="website-signup"
      path={WEBSITE_ROUTES.SIGNUP}
      element={
        <ProtectedRoute isAuthPage>
          <Signup />
        </ProtectedRoute>
      }
    />,
    <Route
      key="website-forgot-password"
      path={WEBSITE_ROUTES.FORGOT_PASSWORD}
      element={
        <ProtectedRoute isAuthPage>
          <ForgotPassword />
        </ProtectedRoute>
      }
    />,
    <Route
      key="website-reset-password"
      path={WEBSITE_ROUTES.RESET_PASSWORD}
      element={
        <ProtectedRoute isAuthPage>
          <ResetPassword />
        </ProtectedRoute>
      }
    />,
    <Route
      key="website-verify-email"
      path={WEBSITE_ROUTES.VERIFY_EMAIL}
      element={<VerifyEmail loginPath={`/${WEBSITE_ROUTES.LOGIN}`} />}
    />,
    <Route
      key="website-auth-callback"
      path={WEBSITE_ROUTES.AUTH_CALLBACK}
      element={
        <AuthCallback
          dashboardPath={`/${WEBSITE_ROUTES.DASHBOARD}`}
          loginPath={`/${WEBSITE_ROUTES.LOGIN}`}
        />
      }
    />,
  ];
}
