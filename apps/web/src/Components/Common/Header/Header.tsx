import { Link } from 'react-router-dom';
import { useAuth } from '../../../Context/AuthContext';
import { Avatar } from '../Avatar/Avatar';
import { COMMON_ROUTES } from '../Routes/definitions/common-routes.def';
import './Header.scss';

export interface HeaderProps {
  brandTitle?: string;
  dashboardPath?: string;
  settingsPath?: string;
}

export const Header = ({
  brandTitle = 'Dashboard',
  dashboardPath = `/${COMMON_ROUTES.DASHBOARD}`,
  settingsPath = `/${COMMON_ROUTES.SETTINGS}`,
}: HeaderProps) => {
  const { user } = useAuth();

  return (
    <header className="dashboard-header">
      <Link to={dashboardPath} className="dashboard-brand-link">
        <div className="dashboard-brand">{brandTitle}</div>
      </Link>
      <div className="dashboard-nav">
        <span className="dashboard-user-name">
          {user?.firstName} {user?.lastName}
        </span>
        <Avatar
          src={user?.profilePicUrl}
          firstName={user?.firstName}
          lastName={user?.lastName}
          size="sm"
        />
        <Link to={settingsPath} className="btn btn-outline btn-settings">
          Settings
        </Link>
      </div>
    </header>
  );
};

export default Header;

