import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { UtensilsCrossed } from 'lucide-react';
import { COMPANY, POLICY_DATE } from './company';
import type { Policy } from './policies';
import { CompanyDetails, SiteFooter } from './SiteFooter';
import '../Landing/Landing.scss';
import './Legal.scss';

/** Terms, Privacy or Refund policy. */
export function PolicyPage({ policy }: { policy: Policy }) {
  useEffect(() => {
    const before = document.title;
    document.title = `${policy.title} | DineFlow`;
    window.scrollTo(0, 0);
    return () => {
      document.title = before;
    };
  }, [policy]);
  return (
    <div className="site">
      <header className="site-nav">
        <div className="site-wrap site-nav-row">
          <Link to="/" className="site-logo">
            <span className="site-logo-mark">
              <UtensilsCrossed size={18} />
            </span>
            <span>
              Dine<em>Flow</em>
            </span>
          </Link>
        </div>
      </header>
      <main className="site-wrap legal">
        <h1>{policy.title}</h1>
        <p className="legal-date">In force from {POLICY_DATE}</p>
        <p>{policy.intro}</p>
        {policy.sections.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.text && <p>{s.text}</p>}
            {s.points && (
              <ul>
                {s.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <section id="contact">
          <h2>Contact</h2>
          <p>{COMPANY.name}</p>
          <CompanyDetails />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
