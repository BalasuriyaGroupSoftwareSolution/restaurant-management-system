import { ResetPasswordForm } from '../../Common/Forms/Auth/ResetPasswordForm';
import { WEBSITE_ROUTES } from '../Routes/definitions/website-routes.def';

export const ResetPassword = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Website Reset Password</h2>
        <ResetPasswordForm
          loginPath={`/${WEBSITE_ROUTES.LOGIN}`}
          submitButtonText="Update Password"
        />
      </div>
    </div>
  );
};

export default ResetPassword;
