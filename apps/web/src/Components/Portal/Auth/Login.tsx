import { LoginForm } from '../../Common/Forms/Auth/LoginForm';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './PortalAuth.scss';

export const Login = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Portal Login</h2>
        <LoginForm
          dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`}
          forgotPasswordPath={`/${PORTAL_ROUTES.FORGOT_PASSWORD}`}
          signupPath={`/${PORTAL_ROUTES.SIGNUP}`}
          submitButtonText="Sign In"
        />
      </div>
    </div>
  );
};

export default Login;
