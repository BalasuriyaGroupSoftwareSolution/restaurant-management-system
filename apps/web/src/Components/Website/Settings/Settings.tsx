import { Header } from '../../Common/Header/Header';
import { Settings as CommonSettings } from '../../Common/Settings/Settings';
import { WEBSITE_ROUTES } from '../Routes/definitions/website-routes.def';
import './Settings.scss';

export const Settings = () => {
  return (
    <div>
      <Header
        brandTitle="Website Dashboard"
        dashboardPath={`/${WEBSITE_ROUTES.DASHBOARD}`}
        settingsPath={`/${WEBSITE_ROUTES.SETTINGS}`}
      />
      <CommonSettings dashboardPath={`/${WEBSITE_ROUTES.DASHBOARD}`} />
    </div>
  );
};

export default Settings;

