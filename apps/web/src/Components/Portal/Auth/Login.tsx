import { LoginForm } from '../../Common/Forms/Auth/LoginForm';
import { AuthShell } from './AuthShell';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const Login = () => {
  return (
    <AuthShell title="Sign in" subtitle="Welcome back. Sign in to your back office.">
      <LoginForm
        dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`}
        forgotPasswordPath={`/${PORTAL_ROUTES.FORGOT_PASSWORD}`}
        signupPath={`/${PORTAL_ROUTES.SIGNUP}`}
        submitButtonText="Sign In"
      />
    </AuthShell>
  );
};

export default Login;
