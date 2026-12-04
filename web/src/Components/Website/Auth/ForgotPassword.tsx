import { ForgotPasswordForm } from '../../Common/Forms/Auth/ForgotPasswordForm';
import { WEBSITE_ROUTES } from '../Routes/definitions/website-routes.def';

export const ForgotPassword = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Website Forgot Password</h2>
        <ForgotPasswordForm
          loginPath={`/${WEBSITE_ROUTES.LOGIN}`}
          resetPasswordPath={`/${WEBSITE_ROUTES.RESET_PASSWORD}`}
          submitButtonText="Send Reset Link"
        />
      </div>
    </div>
  );
};

export default ForgotPassword;
