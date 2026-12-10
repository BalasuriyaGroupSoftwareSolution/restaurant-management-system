import { useEffect, useState, type ReactNode } from 'react';
import { UtensilsCrossed } from 'lucide-react';

/** Join class names, skipping false/null/undefined. */
export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** The current time, refreshed every `ms` milliseconds (for clocks and ticket ages). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** The DineFlow logo block used in the sidebar and on the set-up screens. */
export function Logo({ sub, dark = true }: { sub?: string; dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-gold text-ink">
        <UtensilsCrossed size={20} />
      </div>
      <div>
        <div className={cn('leading-4 font-bold tracking-tight', dark ? 'text-white' : 'text-ink')}>
          Dine<span className="text-gold">Flow</span> POS
        </div>
        {sub && <div className="text-[11px] text-gray-500">{sub}</div>}
      </div>
    </div>
  );
}

/** A centred white card on the page background: set-up, blocked and sign-in screens. */
export function CenterCard({ children, width = 'max-w-md' }: { children: ReactNode; width?: string }) {
  return <main className={cn('df-card mx-auto mt-20 w-full p-8', width)}>{children}</main>;
}

/** Modal dialog. `label` is what screen readers (and the smoke test) call it. */
export function Dialog({ label, title, width = 'w-[28rem]', children }: { label?: string; title?: ReactNode; width?: string; children: ReactNode }) {
  return (
    <div className="df-dialog-backdrop" role="dialog" aria-label={label ?? (typeof title === 'string' ? title : undefined)}>
      <div className={cn('df-dialog', width)}>
        {title && <h2 className="text-xl font-bold">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

/** Yellow / red / green message strip. */
export function Notice({ tone = 'amber', children, testId, alert }: { tone?: 'amber' | 'red' | 'green' | 'blue'; children: ReactNode; testId?: string; alert?: boolean }) {
  const tones = { amber: 'bg-amber-50 text-amber-900', red: 'bg-red-50 text-red-800', green: 'bg-emerald-50 text-emerald-900', blue: 'bg-sky-50 text-sky-900' };
  return (
    <p role={alert ? 'alert' : undefined} data-testid={testId} className={cn('rounded-xl p-3 text-sm', tones[tone])}>
      {children}
    </p>
  );
}

/** Two or three capital letters for the avatar circle. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
