import { Link } from 'react-router-dom';
import { BarChart3, BookOpen, Boxes, FileText, Monitor, Receipt, Settings, Store, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { MediaManager } from '../../Common/MediaManager/MediaManager';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './Dashboard.scss';

/** The tiles on the dashboard: where each one goes and what it is for. */
const TILES: { to: string; title: string; text: string; icon: LucideIcon; tone: string }[] = [
  { to: PORTAL_ROUTES.ORDERS, title: 'Orders', text: 'Every sale the tills have uploaded.', icon: Receipt, tone: 'blue' },
  { to: PORTAL_ROUTES.MENU, title: 'Menu', text: 'Categories, items, sizes and prices.', icon: BookOpen, tone: 'gold' },
  { to: PORTAL_ROUTES.REPORTS, title: 'Sales & reports', text: 'Daily sales, payments and tax totals.', icon: BarChart3, tone: 'green' },
  { to: PORTAL_ROUTES.STOCK, title: 'Stock', text: 'Ingredients, stock counts and alerts.', icon: Boxes, tone: 'orange' },
  { to: PORTAL_ROUTES.TAX_DOCUMENTS, title: 'Tax invoices', text: 'VAT and commercial invoices, credit notes.', icon: FileText, tone: 'purple' },
  { to: PORTAL_ROUTES.TILLS, title: 'Tills', text: 'Pair, disable and check your POS tills.', icon: Monitor, tone: 'blue' },
  { to: PORTAL_ROUTES.SETUP, title: 'Restaurant setup', text: 'Branches, tax details and staff.', icon: Store, tone: 'gold' },
  { to: PORTAL_ROUTES.SETTINGS, title: 'Account settings', text: 'Your profile, password and devices.', icon: Settings, tone: 'gray' },
];

export const Dashboard = () => {
  const { user } = useAuth();

  return (
    <main className="container">
      <div className="dashboard-hero">
        <div>
          <h2 className="dashboard-title">Welcome, {user?.firstName || 'User'}!</h2>
          <p className="dashboard-subtitle">Run your restaurant from here. Pick what you want to work on.</p>
        </div>
        <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="btn btn-gold">
          <BarChart3 size={18} />
          Today&apos;s sales
        </Link>
      </div>

      <div className="dashboard-tiles">
        {TILES.map(({ to, title, text, icon: Icon, tone }) => (
          <Link key={to} to={`/${to}`} className="dashboard-tile">
            <span className={`dashboard-tile-icon tone-${tone}`}>
              <Icon size={22} />
            </span>
            <span className="dashboard-tile-title">{title}</span>
            <span className="dashboard-tile-text">{text}</span>
          </Link>
        ))}
      </div>

      {/* Authenticated media & document management */}
      <MediaManager />
    </main>
  );
};

export default Dashboard;
