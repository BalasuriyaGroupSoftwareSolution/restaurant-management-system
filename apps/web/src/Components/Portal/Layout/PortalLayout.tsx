import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Boxes,
  FileText,
  LayoutDashboard,
  LogOut,
  Monitor,
  Receipt,
  Settings,
  Store,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { Avatar } from '../../Common/Avatar/Avatar';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import './PortalLayout.scss';

/** Sidebar entries, in the order they appear. Add a page here and it shows in the menu. */
const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: PORTAL_ROUTES.DASHBOARD, label: 'Dashboard', icon: LayoutDashboard },
  { to: PORTAL_ROUTES.ORDERS, label: 'Orders', icon: Receipt },
  { to: PORTAL_ROUTES.MENU, label: 'Menu', icon: BookOpen },
  { to: PORTAL_ROUTES.STOCK, label: 'Stock', icon: Boxes },
  { to: PORTAL_ROUTES.REPORTS, label: 'Sales & reports', icon: BarChart3 },
  { to: PORTAL_ROUTES.TAX_DOCUMENTS, label: 'Tax invoices', icon: FileText },
  { to: PORTAL_ROUTES.TILLS, label: 'Tills', icon: Monitor },
  { to: PORTAL_ROUTES.SETUP, label: 'Restaurant setup', icon: Store },
  { to: PORTAL_ROUTES.SETTINGS, label: 'Account settings', icon: Settings },
];

/**
 * The DineFlow Cloud frame: dark sidebar on the left, top bar with the page
 * name and today's date, and the page itself (<Outlet />) in the middle.
 */
export function PortalLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const current = NAV.find((n) => pathname.replace(/^\//, '').startsWith(n.to));
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <div className="portal-shell">
      <aside className="portal-sidebar">
        <div className="portal-logo">
          <div className="portal-logo-mark">
            <UtensilsCrossed size={20} />
          </div>
          <div>
            <div className="portal-logo-name">
              Dine<span>Flow</span> Cloud
            </div>
            <div className="portal-logo-sub">Back office</div>
          </div>
        </div>
        <nav className="portal-nav">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={`/${to}`} className={({ isActive }) => `portal-nav-link${isActive ? ' active' : ''}`}>
              <Icon size={19} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="portal-user">
          <Avatar src={user?.profilePicUrl} firstName={user?.firstName} lastName={user?.lastName} size="md" />
          <div className="portal-user-text">
            <div className="portal-user-name">
              {user?.firstName} {user?.lastName}
            </div>
            <div className="portal-user-mail">{user?.email}</div>
          </div>
          <button type="button" className="portal-logout" title="Sign out" aria-label="Sign out" onClick={() => void logout()}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <div className="portal-main">
        <header className="portal-topbar">
          <div>
            <div className="portal-topbar-title">{current?.label ?? 'DineFlow Cloud'}</div>
            <div className="portal-topbar-date">{today}</div>
          </div>
        </header>
        <div className="portal-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export default PortalLayout;
