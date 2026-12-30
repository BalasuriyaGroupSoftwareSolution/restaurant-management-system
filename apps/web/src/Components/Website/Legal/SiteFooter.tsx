import { Link } from 'react-router-dom';
import { portalHref } from '../portal-link';
import { COMPANY } from './company';

/** Address, phone, email and registration number; each only when it is set. */
export function CompanyDetails() {
  return (
    <address className="site-company">
      {COMPANY.registration && <span>Company registration {COMPANY.registration}</span>}
      {COMPANY.address && <span>{COMPANY.address}</span>}
      {COMPANY.phone && <a href={`tel:${COMPANY.phone.replace(/[^+\d]/g, '')}`}>{COMPANY.phone}</a>}
      {COMPANY.email && <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>}
    </address>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-wrap site-footer-row">
        <div>
          Dine<em>Flow</em> by {COMPANY.name}
          <CompanyDetails />
        </div>
        <span>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/refunds">Refunds</Link>
          <a href={portalHref('login')}>Sign in</a>
        </span>
      </div>
    </footer>
  );
}
