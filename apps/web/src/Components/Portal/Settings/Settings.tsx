import { Settings as CommonSettings } from '../../Common/Settings/Settings';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './Settings.scss';

export const Settings = () => {
  return (
    <div>
      <CommonSettings dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} />
    </div>
  );
};

export default Settings;

