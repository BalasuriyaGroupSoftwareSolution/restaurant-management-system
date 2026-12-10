import { ForgotPasswordForm } from '../../Common/Forms/Auth/ForgotPasswordForm';
import { AuthShell } from './AuthShell';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const ForgotPassword = () => {
  return (
    <AuthShell title="Forgot your password?" subtitle="We'll email you a link to set a new one.">
      <ForgotPasswordForm
        loginPath={`/${PORTAL_ROUTES.LOGIN}`}
        resetPasswordPath={`/${PORTAL_ROUTES.RESET_PASSWORD}`}
        submitButtonText="Send Reset Link"
      />
    </AuthShell>
  );
};

export default ForgotPassword;
