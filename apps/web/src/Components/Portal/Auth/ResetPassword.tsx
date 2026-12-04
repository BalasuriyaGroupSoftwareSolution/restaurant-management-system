import { ResetPasswordForm } from '../../Common/Forms/Auth/ResetPasswordForm';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const ResetPassword = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Portal Reset Password</h2>
        <ResetPasswordForm
          loginPath={`/${PORTAL_ROUTES.LOGIN}`}
          submitButtonText="Update Password"
        />
      </div>
    </div>
  );
};

export default ResetPassword;
