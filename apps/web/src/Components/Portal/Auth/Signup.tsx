import { SignupForm } from '../../Common/Forms/Auth/SignupForm';
import { AuthShell } from './AuthShell';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const Signup = () => {
  return (
    <AuthShell title="Create your account" subtitle="Then set up your restaurant, menu and tills.">
      <SignupForm
        loginPath={`/${PORTAL_ROUTES.LOGIN}`}
        submitButtonText="Sign Up"
      />
    </AuthShell>
  );
};

export default Signup;
