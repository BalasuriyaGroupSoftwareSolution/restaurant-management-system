import { SignupForm } from '../../Common/Forms/Auth/SignupForm';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';

export const Signup = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Portal Signup</h2>
        <SignupForm
          loginPath={`/${PORTAL_ROUTES.LOGIN}`}
          submitButtonText="Sign Up"
        />
      </div>
    </div>
  );
};

export default Signup;
