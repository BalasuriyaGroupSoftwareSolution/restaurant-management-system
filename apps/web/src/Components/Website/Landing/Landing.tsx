import {
  ArrowRight,
  BarChart3,
  Boxes,
  Building2,
  ChefHat,
  FileText,
  KeyRound,
  Monitor,
  UtensilsCrossed,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { portalHref } from '../portal-link';
import './Landing.scss';

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: WifiOff, title: 'Tills that keep selling offline', text: 'The Windows till saves every order on the PC and uploads when the internet is back. No lost sales during an outage.' },
  { icon: ChefHat, title: 'Kitchen screen', text: 'Orders go straight to the kitchen and bar by station. Staff mark them ready; you see how long it takes.' },
  { icon: UtensilsCrossed, title: 'Menu and branch prices', text: 'One menu for every branch, with branch prices and items you can switch on or off per branch.' },
  { icon: Boxes, title: 'Stock', text: 'Recipes take stock off as you sell. Counts, deliveries and low-stock warnings in one place.' },
  { icon: BarChart3, title: 'Sales reports', text: 'Sales by day and hour, best sellers, payment types and cash-up for every shift, for one branch or all.' },
  { icon: FileText, title: 'Sri Lanka VAT invoices', text: 'Tills print receipts. VAT tax invoices, credit notes and filing are handled by the cloud, from one numbered series per branch.' },
  { icon: Building2, title: 'Many branches, one back office', text: 'Switch between restaurants and branches from the top bar. Owners see everything; managers see their branch.' },
  { icon: KeyRound, title: 'Staff PINs and roles', text: 'Cashiers, waiters and kitchen staff sign in to the till with a PIN. Each role only sees what it needs.' },
];

const STEPS = [
  { title: 'Create your account', text: 'Sign up, add your restaurant, tax details and first branch.' },
  { title: 'Add the menu, pair a till', text: 'Enter your menu, install the DineFlow till on a Windows PC and pair it with a code.' },
  { title: 'Start selling', text: 'Take orders at the till; watch sales, kitchen and stock from the back office anywhere.' },
];

const HOURS = [18, 32, 64, 78, 40, 22, 30, 58, 86, 92, 60, 26];

/** The public DineFlow front page. Signing in and everything after it happens in the back office. */
export const Landing = () => {
  const { isAuthenticated, user } = useAuth();
  const signedIn = isAuthenticated && !!user;

  return (
    <div className="site">
      <header className="site-nav">
        <div className="site-wrap site-nav-row">
          <a href="#top" className="site-logo">
            <span className="site-logo-mark">
              <UtensilsCrossed size={18} />
            </span>
            <span>
              Dine<em>Flow</em>
            </span>
          </a>
          <nav className="site-links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
          </nav>
          <div className="site-actions">
            {signedIn ? (
              <a className="btn btn-gold" href={portalHref('dashboard')}>
                Open back office <ArrowRight size={16} />
              </a>
            ) : (
              <>
                <a className="btn btn-ghost" href={portalHref('login')}>
                  Sign in
                </a>
                <a className="btn btn-gold" href={portalHref('signup')}>
                  Start free trial
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="site-hero" id="top">
        <div className="site-wrap site-hero-row">
          <div className="site-hero-text">
            <span className="site-eyebrow">Restaurant POS and back office</span>
            <h1>Run every till, kitchen and branch from one place.</h1>
            <p>
              DineFlow is a Windows till that keeps working offline, a kitchen screen, and a cloud back office for menu, stock, staff,
              sales and Sri Lanka VAT invoices.
            </p>
            <div className="site-hero-cta">
              {signedIn ? (
                <a className="btn btn-gold btn-lg" href={portalHref('dashboard')}>
                  Open back office <ArrowRight size={18} />
                </a>
              ) : (
                <>
                  <a className="btn btn-gold btn-lg" href={portalHref('signup')}>
                    Start free trial <ArrowRight size={18} />
                  </a>
                  <a className="btn btn-light btn-lg" href={portalHref('login')}>
                    Sign in
                  </a>
                </>
              )}
            </div>
            {signedIn && <p className="site-hello">Signed in as {user?.firstName || user?.email}.</p>}
          </div>

          {/* A drawing of the back office, not live figures. */}
          <div className="site-preview" aria-hidden="true">
            <div className="site-preview-bar">
              <span />
              <span />
              <span />
            </div>
            <div className="site-preview-body">
              <div className="site-preview-side">
                {Array.from({ length: 7 }, (_, i) => (
                  <i key={i} className={i === 0 ? 'on' : ''} />
                ))}
              </div>
              <div className="site-preview-main">
                <div className="site-preview-cards">
                  {['Sales', 'Orders', 'Average', 'Tills'].map((t) => (
                    <div key={t}>
                      <small>{t}</small>
                      <b />
                    </div>
                  ))}
                </div>
                <div className="site-preview-chart">
                  {HOURS.map((h, i) => (
                    <span key={i} style={{ height: `${h}%` }} />
                  ))}
                </div>
                <div className="site-preview-rows">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>
            <div className="site-preview-till">
              <Monitor size={16} /> Till online · works offline too
            </div>
          </div>
        </div>
      </section>

      <section className="site-section" id="features">
        <div className="site-wrap">
          <h2>Everything a restaurant needs every day</h2>
          <p className="site-lead">One system for the counter, the kitchen and the office.</p>
          <div className="site-features">
            {FEATURES.map((f) => (
              <article key={f.title}>
                <span className="site-feature-icon">
                  <f.icon size={20} />
                </span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-section-alt" id="how">
        <div className="site-wrap">
          <h2>Up and running in an afternoon</h2>
          <ol className="site-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="site-step-no">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="site-cta">
        <div className="site-wrap site-cta-row">
          <div>
            <h2>{signedIn ? 'Your back office is ready.' : 'Try DineFlow in your restaurant.'}</h2>
            <p>{signedIn ? 'Pick up where you left off.' : 'Create an account and set up your first branch. No card needed for the trial.'}</p>
          </div>
          <a className="btn btn-gold btn-lg" href={portalHref(signedIn ? 'dashboard' : 'signup')}>
            {signedIn ? 'Open back office' : 'Start free trial'} <ArrowRight size={18} />
          </a>
        </div>
      </section>

      <footer className="site-footer">
        <div className="site-wrap site-footer-row">
          <span>
            Dine<em>Flow</em> by Balasuriya Group Software Solutions
          </span>
          <span>
            <a href={portalHref('login')}>Sign in</a>
            <a href="#features">Features</a>
          </span>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
