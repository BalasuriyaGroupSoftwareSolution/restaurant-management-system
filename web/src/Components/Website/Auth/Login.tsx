import { LoginForm } from '../../Common/Forms/Auth/LoginForm';
import { WEBSITE_ROUTES } from '../Routes/definitions/website-routes.def';
import './WebsiteAuth.scss';

export const Login = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Website Login</h2>
        <LoginForm
          dashboardPath={`/${WEBSITE_ROUTES.DASHBOARD}`}
          forgotPasswordPath={`/${WEBSITE_ROUTES.FORGOT_PASSWORD}`}
          signupPath={`/${WEBSITE_ROUTES.SIGNUP}`}
          submitButtonText="Sign In"
        />
      </div>
    </div>
  );
};

export default Login;
