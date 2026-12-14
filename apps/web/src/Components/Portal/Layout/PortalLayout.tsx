import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { BadgePercent, BarChart3, BookOpen, Boxes, Building2, ChevronDown, Contact, CreditCard, Database, Download, FileText, HeartHandshake, LayoutDashboard, LogOut, Menu as MenuIcon, Monitor, Plus, Receipt, Settings, ShieldCheck, Store, Tags, TicketPercent, Users, UtensilsCrossed, type LucideIcon, UsersRound, Lightbulb, Award, Ticket, Blocks, Inbox, Gift, ShieldAlert, Briefcase, ChefHat, LayoutGrid, CalendarCheck, Truck, Percent, Clock, Wallet, Globe, Bike, LineChart, MessageSquareHeart, Megaphone, Soup, Sparkles, Network, Telescope } from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { Avatar } from '../../Common/Avatar/Avatar';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { usePlatformMe } from '../Platform/platform';
import { SubscriptionBanner } from '../Billing/SubscriptionBanner';
import { WorkspaceProvider } from '../Workspace/WorkspaceProvider';
import { useWorkspace } from '../Workspace/workspace-context';
import { dfApi } from '../../../API/dineflowApi';
import './PortalLayout.scss';

type NavItem = { to: string; label: string; icon: LucideIcon };
type NavGroup = { title: string | null; items: NavItem[] };

/** Sidebar entries, grouped. Add a page here and it shows in the menu. */
const NAV: NavGroup[] = [
  { title: null, items: [{ to: PORTAL_ROUTES.DASHBOARD, label: 'Dashboard', icon: LayoutDashboard }] },
  {
    title: 'Sell',
    items: [
      { to: PORTAL_ROUTES.ORDERS, label: 'Orders', icon: Receipt },
      { to: PORTAL_ROUTES.TILLS, label: 'Tills', icon: Monitor },
      { to: PORTAL_ROUTES.TABLES, label: 'Tables', icon: LayoutGrid },
      { to: PORTAL_ROUTES.RESERVATIONS, label: 'Reservations', icon: CalendarCheck },
      { to: PORTAL_ROUTES.ONLINE_ORDERS, label: 'Online orders', icon: Globe },
      { to: PORTAL_ROUTES.DELIVERY, label: 'Delivery', icon: Bike },
      { to: PORTAL_ROUTES.CATERING, label: 'Catering', icon: ChefHat },
      { to: PORTAL_ROUTES.MEAL_PLANS, label: 'Meal plans', icon: Soup },
    ],
  },
  {
    title: 'Customers',
    items: [
      { to: PORTAL_ROUTES.CUSTOMERS, label: 'Customer dashboard', icon: HeartHandshake },
      { to: PORTAL_ROUTES.CUSTOMERS_ALL, label: 'All customers', icon: Contact },
      { to: PORTAL_ROUTES.CUSTOMER_GROUPS, label: 'Customer groups', icon: UsersRound },
      { to: PORTAL_ROUTES.LOYALTY, label: 'Loyalty points', icon: Award },
    ],
  },
  {
    title: 'Promotions',
    items: [
      { to: PORTAL_ROUTES.PROMOTIONS, label: 'Promotion dashboard', icon: BadgePercent },
      { to: PORTAL_ROUTES.PROMOTIONS_ALL, label: 'All promotions', icon: TicketPercent },
      { to: PORTAL_ROUTES.PROMOTION_NEW, label: 'Create promotion', icon: Plus },
      { to: PORTAL_ROUTES.PROMOTION_SUGGESTIONS, label: 'Offer suggestions', icon: Lightbulb },
      { to: PORTAL_ROUTES.PROMOTION_COUPONS, label: 'Coupons', icon: Ticket },
      { to: PORTAL_ROUTES.MARKETING, label: 'Marketing', icon: Megaphone },
    ],
  },
  {
    title: 'Vouchers',
    items: [
      { to: PORTAL_ROUTES.VOUCHERS, label: 'Voucher campaigns', icon: Gift },
      { to: PORTAL_ROUTES.VOUCHER_USES, label: 'Voucher uses', icon: ShieldAlert },
      { to: PORTAL_ROUTES.CORPORATE, label: 'Corporate', icon: Briefcase },
      { to: PORTAL_ROUTES.VOUCHER_REPORTS, label: 'Voucher reports', icon: BarChart3 },
    ],
  },
  {
    title: 'Menu & stock',
    items: [
      { to: PORTAL_ROUTES.MENU, label: 'Menu', icon: BookOpen },
      { to: PORTAL_ROUTES.STOCK, label: 'Stock', icon: Boxes },
      { to: PORTAL_ROUTES.PURCHASING, label: 'Purchasing', icon: Truck },
      { to: PORTAL_ROUTES.FOOD_COST, label: 'Food cost', icon: Percent },
      { to: PORTAL_ROUTES.FINANCE, label: 'Finance', icon: Wallet },
      { to: PORTAL_ROUTES.KITCHEN, label: 'Kitchen', icon: ChefHat },
    ],
  },
  {
    title: 'Reports & tax',
    items: [
      { to: PORTAL_ROUTES.REPORTS, label: 'Sales reports', icon: BarChart3 },
      { to: PORTAL_ROUTES.ANALYTICS, label: 'Analytics', icon: LineChart },
      { to: PORTAL_ROUTES.FEEDBACK, label: 'Guest feedback', icon: MessageSquareHeart },
      { to: PORTAL_ROUTES.MARKET, label: 'Market insights', icon: Telescope },
      { to: PORTAL_ROUTES.ASSISTANT, label: 'Ask DineFlow', icon: Sparkles },
      { to: PORTAL_ROUTES.TAX_DOCUMENTS, label: 'Tax invoices', icon: FileText },
    ],
  },
  {
    title: 'Business',
    items: [
      { to: PORTAL_ROUTES.SETUP, label: 'Restaurant setup', icon: Store },
      { to: PORTAL_ROUTES.STAFF, label: 'Staff & PINs', icon: Users },
      { to: PORTAL_ROUTES.STAFF_ROLES, label: 'Roles & permissions', icon: ShieldCheck },
      { to: PORTAL_ROUTES.STAFF_TIME, label: 'Staff time', icon: Clock },
      { to: PORTAL_ROUTES.FRANCHISE, label: 'Franchise', icon: Network },
      { to: PORTAL_ROUTES.BILLING, label: 'Billing', icon: CreditCard },
      { to: PORTAL_ROUTES.MODULES, label: 'Modules & Add-ons', icon: Blocks },
    ],
  },
];

/** Stage 13: shown only to Balasuriya Group platform admins. */
const PLATFORM_NAV: NavItem[] = [
  { to: PORTAL_ROUTES.PLATFORM, label: 'Restaurants', icon: Building2 },
  { to: PORTAL_ROUTES.PLATFORM_PLANS, label: 'Plans', icon: Tags },
  { to: PORTAL_ROUTES.PLATFORM_FEATURES, label: 'Modules', icon: Blocks },
  { to: PORTAL_ROUTES.PLATFORM_FEATURE_REQUESTS, label: 'Add-on requests', icon: Inbox },
  { to: PORTAL_ROUTES.PLATFORM_ADMINS, label: 'Platform admins', icon: ShieldCheck },
  { to: PORTAL_ROUTES.PLATFORM_BACKUPS, label: 'Backups', icon: Database },
  { to: PORTAL_ROUTES.PLATFORM_UPDATES, label: 'POS updates', icon: Download },
];

/** Which menu entry is open: the longest path that matches, so "platform/plans" wins over "platform". */
function currentEntry(path: string, items: NavItem[]): NavItem | undefined {
  return items.filter((n) => path === n.to || path.startsWith(`${n.to}/`)).sort((a, b) => b.to.length - a.to.length)[0];
}

/**
 * The DineFlow Cloud frame: grouped sidebar on the left; a top bar with the
 * restaurant and branch switchers, tills online and the user menu; and the
 * page itself (<Outlet />). Pages draw their own title with <PageHeader>.
 */
export function PortalLayout() {
  return (
    <WorkspaceProvider>
      <Frame />
    </WorkspaceProvider>
  );
}

function Frame() {
  const { pathname } = useLocation();
  const platformMe = usePlatformMe();
  // The phone menu stays open only on the page where it was opened, so following a link closes it.
  const [mobileOpenOn, setMobileOpenOn] = useState<string | null>(null);
  const mobileOpen = mobileOpenOn === pathname;
  const setMobileOpen = (open: boolean) => setMobileOpenOn(open ? pathname : null);
  const path = pathname.replace(/^\//, '');
  const onPlatform = path === PORTAL_ROUTES.PLATFORM || path.startsWith(`${PORTAL_ROUTES.PLATFORM}/`);
  const [platformToggled, setPlatformOpen] = useState(false);
  const platformOpen = onPlatform || platformToggled;
  const allItems = [...NAV.flatMap((g) => g.items), ...(platformMe ? PLATFORM_NAV : [])];
  const current = currentEntry(path, allItems);

  const link = ({ to, label, icon: Icon }: NavItem) => (
    <NavLink key={to} to={`/${to}`} className={() => `portal-nav-link${current?.to === to ? ' active' : ''}`}>
      <Icon size={18} />
      {label}
    </NavLink>
  );

  return (
    <div className={`portal-shell${mobileOpen ? ' nav-open' : ''}`}>
      <aside className="portal-sidebar">
        <Link to={`/${PORTAL_ROUTES.DASHBOARD}`} className="portal-logo">
          <div className="portal-logo-mark">
            <UtensilsCrossed size={19} />
          </div>
          <div>
            <div className="portal-logo-name">
              Dine<span>Flow</span> Cloud
            </div>
            <div className="portal-logo-sub">{onPlatform ? 'Balasuriya Group' : 'Back office'}</div>
          </div>
        </Link>
        <nav className="portal-nav" aria-label="Main">
          {NAV.map((g) => (
            <div key={g.title ?? 'top'} className="portal-nav-group">
              {g.title && <div className="portal-nav-section">{g.title}</div>}
              {g.items.map(link)}
            </div>
          ))}
          {platformMe && (
            <div className="portal-nav-group">
              <button type="button" className="portal-nav-section portal-nav-toggle" aria-expanded={platformOpen} onClick={() => setPlatformOpen((o) => !o)}>
                Balasuriya Group
                <ChevronDown size={14} className={platformOpen ? 'open' : ''} />
              </button>
              {platformOpen && PLATFORM_NAV.map(link)}
            </div>
          )}
        </nav>
        <div className="portal-brand-credit">
          <span>Powered by</span>
          <strong>Balasuriya Group</strong>
          <small>Software &amp; Solutions</small>
        </div>
      </aside>
      <button type="button" className="portal-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
      <div className="portal-main">
        <TopBar onMenu={() => setMobileOpen(true)} showSwitchers={!onPlatform} />
        <div className="portal-content">
          <SubscriptionBanner />
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function TopBar({ onMenu, showSwitchers }: { onMenu: () => void; showSwitchers: boolean }) {
  const ws = useWorkspace();
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <header className="portal-topbar">
      <button type="button" className="portal-burger" aria-label="Open menu" onClick={onMenu}>
        <MenuIcon size={20} />
      </button>
      {showSwitchers && ws.memberships.length > 0 && (
        <div className="portal-switchers">
          <label className="portal-switch">
            <span>Restaurant</span>
            <select aria-label="Restaurant" value={ws.tenantId ?? ''} onChange={(e) => ws.setTenantId(e.target.value)}>
              {ws.memberships.map((m) => (
                <option key={m.tenant.id} value={m.tenant.id}>
                  {m.tenant.name}
                </option>
              ))}
            </select>
          </label>
          {ws.branches.length > 0 && (
            <label className="portal-switch">
              <span>Branch</span>
              <select aria-label="Branch" value={ws.branchId} onChange={(e) => ws.setBranchId(e.target.value)}>
                {ws.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="portal-topbar-right">
        {showSwitchers && <TillsOnline />}
        <span className="portal-topbar-date">{today}</span>
        <UserMenu />
      </div>
    </header>
  );
}

interface TillSeen {
  status: string;
  lastSeenAt: string | null;
}

/** "2 of 3 tills online": tills in use that talked to the cloud in the last 10 minutes. Refreshes every minute. */
function TillsOnline() {
  const { tenantId, branchId } = useWorkspace();
  const [tills, setTills] = useState<TillSeen[] | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    const load = () =>
      dfApi<TillSeen[]>('get', `/terminals?branchId=${encodeURIComponent(branchId)}`, tenantId)
        .then((t) => {
          if (!live) return;
          setTills(t);
          setNow(Date.now());
        })
        .catch(() => live && setTills(null));
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [tenantId, branchId]);
  const inUse = tills?.filter((t) => t.status === 'ACTIVE') ?? [];
  if (inUse.length === 0) return null;
  const online = inUse.filter((t) => t.lastSeenAt && now - new Date(t.lastSeenAt).getTime() < 10 * 60_000).length;
  return (
    <Link to={`/${PORTAL_ROUTES.TILLS}`} className={`portal-tills ${online === inUse.length ? 'ok' : 'warn'}`}>
      <span className="dot" />
      {online} of {inUse.length} tills online
    </Link>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  // Open only on the page where it was opened: choosing "Account settings" closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (next: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof next === 'function' ? next(open) : next) ? pathname : null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpenOn(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="portal-user" ref={ref}>
      <button type="button" className="portal-user-btn" aria-label="Your account" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Avatar src={user?.profilePicUrl} firstName={user?.firstName} lastName={user?.lastName} size="sm" />
        <span className="portal-user-name">{user?.firstName}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="portal-user-menu" role="menu">
          <div className="portal-user-head">
            <strong>
              {user?.firstName} {user?.lastName}
            </strong>
            <span>{user?.email}</span>
          </div>
          <Link to={`/${PORTAL_ROUTES.SETTINGS}`} role="menuitem">
            <Settings size={16} />
            Account settings
          </Link>
          <button type="button" role="menuitem" onClick={() => void logout()}>
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default PortalLayout;
