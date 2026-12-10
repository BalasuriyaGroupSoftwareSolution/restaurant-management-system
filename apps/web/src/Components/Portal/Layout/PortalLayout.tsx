import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  CreditCard,
  Database,
  Download,
  FileText,
  LayoutDashboard,
  LogOut,
  Monitor,
  Receipt,
  Settings,
  ShieldCheck,
  Store,
  Tags,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { Avatar } from '../../Common/Avatar/Avatar';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { usePlatformMe } from '../Platform/platform';
import { SubscriptionBanner } from '../Billing/SubscriptionBanner';
import './PortalLayout.scss';

type NavItem = { to: string; label: string; icon: LucideIcon };

/** Sidebar entries, in the order they appear. Add a page here and it shows in the menu. */
const NAV: NavItem[] = [
  { to: PORTAL_ROUTES.DASHBOARD, label: 'Dashboard', icon: LayoutDashboard },
  { to: PORTAL_ROUTES.ORDERS, label: 'Orders', icon: Receipt },
  { to: PORTAL_ROUTES.MENU, label: 'Menu', icon: BookOpen },
  { to: PORTAL_ROUTES.STOCK, label: 'Stock', icon: Boxes },
  { to: PORTAL_ROUTES.REPORTS, label: 'Sales & reports', icon: BarChart3 },
  { to: PORTAL_ROUTES.TAX_DOCUMENTS, label: 'Tax invoices', icon: FileText },
  { to: PORTAL_ROUTES.TILLS, label: 'Tills', icon: Monitor },
  { to: PORTAL_ROUTES.SETUP, label: 'Restaurant setup', icon: Store },
  { to: PORTAL_ROUTES.BILLING, label: 'Billing', icon: CreditCard },
  { to: PORTAL_ROUTES.SETTINGS, label: 'Account settings', icon: Settings },
];

/** Stage 13: shown only to Balasuriya Group platform admins. More specific paths first (for the page title). */
const PLATFORM_NAV: NavItem[] = [
  { to: PORTAL_ROUTES.PLATFORM_UPDATES, label: 'POS updates', icon: Download },
  { to: PORTAL_ROUTES.PLATFORM_BACKUPS, label: 'Backups', icon: Database },
  { to: PORTAL_ROUTES.PLATFORM_PLANS, label: 'Plans', icon: Tags },
  { to: PORTAL_ROUTES.PLATFORM_ADMINS, label: 'Platform admins', icon: ShieldCheck },
  { to: PORTAL_ROUTES.PLATFORM, label: 'Restaurants', icon: Building2 },
];

/**
 * The DineFlow Cloud frame: dark sidebar on the left, top bar with the page
 * name and today's date, and the page itself (<Outlet />) in the middle.
 */
export function PortalLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const platformMe = usePlatformMe();
  const platformNav = platformMe ? PLATFORM_NAV : [];
  const path = pathname.replace(/^\//, '');
  const current = [...platformNav, ...NAV].find((n) => path.startsWith(n.to));
  const link = ({ to, label, icon: Icon }: NavItem) => (
    <NavLink key={to} to={`/${to}`} className={`portal-nav-link${current?.to === to ? ' active' : ''}`}>
      <Icon size={19} />
      {label}
    </NavLink>
  );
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
            <div className="portal-logo-sub">{path.startsWith(PORTAL_ROUTES.PLATFORM) ? 'Platform' : 'Back office'}</div>
          </div>
        </div>
        <nav className="portal-nav">
          {NAV.map(link)}
          {platformNav.length > 0 && (
            <>
              <div className="portal-nav-section">Balasuriya Group</div>
              {[...platformNav].reverse().map(link)}
            </>
          )}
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
          <SubscriptionBanner />
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export default PortalLayout;
