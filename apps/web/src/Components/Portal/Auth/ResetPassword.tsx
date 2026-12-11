import { ResetPasswordForm } from '../../Common/Forms/Auth/ResetPasswordForm';
import { AuthShell } from './AuthShell';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const ResetPassword = () => {
  return (
    <AuthShell title="Set a new password">
      <ResetPasswordForm
        loginPath={`/${PORTAL_ROUTES.LOGIN}`}
        submitButtonText="Update Password"
      />
    </AuthShell>
  );
};

export default ResetPassword;
