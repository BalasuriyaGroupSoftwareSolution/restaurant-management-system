import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Inbox, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import './ui.scss';

/**
 * The building blocks every back-office page uses, so all pages look and
 * behave the same. Styles are in ui.scss (SCSS, like the rest of the website).
 */

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** Title of a page, a short help line, and the page's buttons on the right. */
export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="ui-page-header">
      <div className="ui-page-header-text">
        {eyebrow && <div className="ui-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="ui-page-header-actions">{actions}</div>}
    </header>
  );
}

/** A white box with an optional title row. Use flush for tables that run edge to edge. */
export function Panel({
  title,
  description,
  actions,
  children,
  flush,
  className,
  testId,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <section className={cx('ui-panel', className)} data-testid={testId}>
      {(title || actions) && (
        <div className="ui-panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="ui-panel-actions">{actions}</div>}
        </div>
      )}
      <div className={flush ? 'ui-panel-flush' : 'ui-panel-body'}>{children}</div>
    </section>
  );
}

/** A row of filters or tabs above a table. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="ui-toolbar">{children}</div>;
}

export type Tone = 'neutral' | 'success' | 'info' | 'warning' | 'danger' | 'gold';

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`ui-badge ui-badge-${tone}`}>{children}</span>;
}

/** Change against an earlier period, e.g. +12% vs yesterday. null = nothing to compare with. */
export interface Delta {
  percent: number | null;
  /** Shown after the number, e.g. "vs yesterday". */
  label: string;
  /** Is a rise good news? Defaults to true (sales); false for e.g. refunds. */
  upIsGood?: boolean;
}

/** A number on the dashboard or at the top of a page. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  delta,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  delta?: Delta;
}) {
  return (
    <div className="ui-stat">
      <div className="ui-stat-top">
        <span>{label}</span>
        {Icon && (
          <span className={`ui-stat-icon ui-badge-${tone ?? 'gold'}`}>
            <Icon size={17} />
          </span>
        )}
      </div>
      <div className="ui-stat-value">{value}</div>
      {delta && <DeltaText delta={delta} />}
      {hint && <div className="ui-stat-hint">{hint}</div>}
    </div>
  );
}

function DeltaText({ delta }: { delta: Delta }) {
  if (delta.percent === null) return <div className="ui-stat-delta">No earlier figures {delta.label}</div>;
  const rounded = Math.round(delta.percent);
  const good = rounded === 0 ? null : (rounded > 0) === (delta.upIsGood ?? true);
  return (
    <div className="ui-stat-delta">
      <span className={good === null ? 'flat' : good ? 'up' : 'down'}>
        {rounded > 0 ? '▲' : rounded < 0 ? '▼' : '•'} {Math.abs(rounded)}%
      </span>{' '}
      {delta.label}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="ui-stat-grid">{children}</div>;
}

/** Shown in place of an empty table or list. */
export function EmptyState({ icon: Icon = Inbox, title, text, action }: { icon?: LucideIcon; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-empty">
      <span className="ui-empty-icon">
        <Icon size={22} />
      </span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

/** A red message with the server's error. */
export function ErrorBanner({ error, onClose }: { error: string | null; onClose?: () => void }) {
  if (!error) return null;
  return (
    <div className="ui-alert ui-alert-error" role="alert">
      <AlertCircle size={18} />
      <span>{error}</span>
      {onClose && (
        <button type="button" aria-label="Dismiss" onClick={onClose}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', children, onClose }: { tone?: 'info' | 'success' | 'warning'; children: ReactNode; onClose?: () => void }) {
  return (
    <div className={`ui-alert ui-alert-${tone}`} role="status">
      <span>{children}</span>
      {onClose && (
        <button type="button" aria-label="Dismiss" onClick={onClose}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="ui-loading">
      <span className="ui-spinner" />
      {text}
    </div>
  );
}

/** Pill-shaped tabs, e.g. menu categories or "Open / Paid". */
export function Tabs<T extends string>({ items, value, onChange }: { items: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="ui-tabs" role="tablist">
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={t.id === value} className={cx('ui-tab', t.id === value && 'active')} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count !== undefined && <span className="ui-tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export interface MenuAction {
  label: string;
  onClick: () => void;
  danger?: boolean;
  hidden?: boolean;
  icon?: LucideIcon;
}

/** The "···" button at the end of a table row, with that row's actions. */
export function RowMenu({ items, label = 'Actions' }: { items: MenuAction[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const shown = items.filter((i) => !i.hidden);
  if (shown.length === 0) return null;
  return (
    <div className="ui-menu" ref={ref}>
      <button type="button" className="ui-icon-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div className="ui-menu-list" role="menu">
          {shown.map(({ label: text, onClick, danger, icon: Icon }) => (
            <button
              key={text}
              type="button"
              role="menuitem"
              className={cx(danger && 'danger')}
              onClick={() => {
                setOpen(false);
                onClick();
              }}
            >
              {Icon && <Icon size={16} />}
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A panel that slides in from the right, for adding or editing one thing.
 * Closes with Escape or a click outside. Put the Save button in footer.
 */
export function Drawer({
  open,
  title,
  description,
  onClose,
  footer,
  children,
  wide,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ui-drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className={cx('ui-drawer', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ui-drawer-head">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="ui-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="ui-drawer-body">{children}</div>
        {footer && <div className="ui-drawer-foot">{footer}</div>}
      </aside>
    </div>
  );
}

/** A label above a form control, with an optional hint below. */
export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className={cx('ui-field', wide && 'wide')}>
      <span className="ui-field-label">{label}</span>
      {children}
      {hint && <span className="ui-field-hint">{hint}</span>}
    </label>
  );
}

/** Two form fields side by side. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="ui-field-row">{children}</div>;
}

/** Label / value pairs, e.g. plan details. */
export function DetailList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="ui-details">
      {items.map((i) => (
        <div key={i.label}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A simple bar chart: one bar per item, tallest = 100%. Good for sales by day or by hour. */
export function Bars({
  items,
  height = 160,
}: {
  items: { key: string; label: string; value: number; title?: string; valueText?: string }[];
  height?: number;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) return <EmptyState title="No sales in this period" />;
  return (
    <div className="ui-bars" style={{ height }}>
      {items.map((i) => (
        <div key={i.key} className="ui-bar" title={i.title}>
          {i.valueText && <span className="ui-bar-value">{i.valueText}</span>}
          <div className="ui-bar-fill" style={{ height: `${Math.max(2, (i.value / max) * 100)}%` }} />
          <span className="ui-bar-label">{i.label}</span>
        </div>
      ))}
    </div>
  );
}

/** A thin horizontal bar showing a share, e.g. cash vs card. */
export function ShareBar({ value, max }: { value: number; max: number }) {
  return (
    <div className="ui-share">
      <div style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}
