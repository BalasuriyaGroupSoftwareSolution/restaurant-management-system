import type { ReactNode } from 'react';
import { CheckCircle2, UtensilsCrossed } from 'lucide-react';
import './PortalAuth.scss';

const POINTS = ['Orders and sales from every till, live', 'Menu, stock and staff in one place', 'Sri Lanka VAT invoices issued by the cloud'];

/** The sign-in, sign-up and password pages: DineFlow on the left, the form on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-brand">
        <div className="auth-logo">
          <span className="auth-logo-mark">
            <UtensilsCrossed size={20} />
          </span>
          <span>
            Dine<em>Flow</em> Cloud
          </span>
        </div>
        <div className="auth-brand-text">
          <h2>Run every branch from one back office.</h2>
          <ul>
            {POINTS.map((p) => (
              <li key={p}>
                <CheckCircle2 size={18} />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <div className="auth-brand-foot">
          <img src="/balasuriya-group-logo.png" alt="Balasuriya Group Software & Solutions" />
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-panel">
          <h1 className="auth-title">{title}</h1>
          {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          {children}
          <div className="auth-powered-by">
            <img src="/balasuriya-group-logo.png" alt="Balasuriya Group Software & Solutions" />
            <span>Powered by Balasuriya Group Software &amp; Solutions</span>
          </div>
        </div>
      </main>
    </div>
  );
}
