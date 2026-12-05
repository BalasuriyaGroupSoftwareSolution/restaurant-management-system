import { Link } from 'react-router-dom';
import { useAuth } from '../../../Context/useAuth';
import { Header } from '../../Common/Header/Header';
import { MediaManager } from '../../Common/MediaManager/MediaManager';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './Dashboard.scss';

export const Dashboard = () => {
  const { user } = useAuth();

  return (
    <div>
      <Header
        brandTitle="Portal Dashboard"
        dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`}
        settingsPath={`/${PORTAL_ROUTES.SETTINGS}`}
      />

      <main className="container">
        <div className="card">
          <h2 className="dashboard-title">Welcome, {user?.firstName || 'User'}!</h2>
          <p className="dashboard-subtitle">
            You are securely authenticated in the Portal application domain.
          </p>

          <p style={{ margin: '16px 0', color: '#475569', fontSize: '14px', lineHeight: '1.6' }}>
            Account metadata, profile photo management, credential security, and active device sessions are accessible from your account settings.
          </p>

          <Link to={`/${PORTAL_ROUTES.SETUP}`} className="btn btn-primary">
            Restaurant setup
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.MENU}`} className="btn btn-primary">
            Manage the menu
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.ORDERS}`} className="btn btn-primary">
            Orders from tills
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.TAX_DOCUMENTS}`} className="btn btn-primary">
            Tax invoices
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="btn btn-primary">
            Reports
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.STOCK}`} className="btn btn-primary">
            Stock
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.TILLS}`} className="btn btn-primary">
            Tills
          </Link>{' '}
          <Link to={`/${PORTAL_ROUTES.SETTINGS}`} className="btn btn-outline">
            Open Account Settings
          </Link>
        </div>

        {/* Authenticated Media & Document Management */}
        <MediaManager />

        <div className="card" style={{ marginTop: '24px' }}>
          <h3 className="section-title">2-Domain Architecture & Cookie Separation</h3>
          <p className="section-desc">
            The API uses dedicated cookie namespaces (<code>portal_accessToken</code> & <code>portal_refreshToken</code> for Portal,
            and <code>web_accessToken</code> & <code>web_refreshToken</code> for Website).
            Requests sent via <code>ApiMethods</code> include <code>credentials: 'include'</code>, preserving isolation
            and preventing cookie collisions between domains.
          </p>
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
