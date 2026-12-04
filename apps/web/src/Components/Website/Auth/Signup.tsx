import { SignupForm } from '../../Common/Forms/Auth/SignupForm';
import { WEBSITE_ROUTES } from '../Routes/definitions/website-routes.def';

export const Signup = () => {
  return (
    <div className="container">
      <div className="card auth-card">
        <h2 className="auth-title">Website Signup</h2>
        <SignupForm
          loginPath={`/${WEBSITE_ROUTES.LOGIN}`}
          submitButtonText="Sign Up"
        />
      </div>
    </div>
  );
};

export default Signup;
