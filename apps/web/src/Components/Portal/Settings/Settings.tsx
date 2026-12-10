import { Settings as CommonSettings } from '../../Common/Settings/Settings';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './Settings.scss';

/** Account settings inside the back office. The page itself is shared with the website; Settings.scss fits it to the back-office look. */
export const Settings = () => {
  return (
    <div className="portal-settings">
      <CommonSettings dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} />
    </div>
  );
};

export default Settings;
