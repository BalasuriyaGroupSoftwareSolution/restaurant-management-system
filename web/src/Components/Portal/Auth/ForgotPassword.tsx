import { ForgotPasswordForm } from '../../Common/Forms/Auth/ForgotPasswordForm';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const ForgotPassword = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Portal Forgot Password</h2>
        <ForgotPasswordForm
          loginPath={`/${PORTAL_ROUTES.LOGIN}`}
          resetPasswordPath={`/${PORTAL_ROUTES.RESET_PASSWORD}`}
          submitButtonText="Send Reset Link"
        />
      </div>
    </div>
  );
};

export default ForgotPassword;
