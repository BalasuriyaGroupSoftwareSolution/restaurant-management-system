import { useEffect, useRef, useState } from 'react';
import { Search, UserPlus, UserRound } from 'lucide-react';
import type { CustomerRecord, CustomerSummary } from '@dineflow/shared-types';
import { Dialog, Notice, cn } from '../ui';

const btn = 'df-btn';
const digits = (s: string) => s.replace(/\D/g, '');
const shortDate = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/**
 * Find a saved customer by phone (or name / customer number), or add a new
 * one, without leaving the order. Works offline from the till's own copy of
 * the customer list. Choosing a customer is optional: walk-in sales need none.
 *
 * With a customer already on the order it shows who they are and, for staff
 * allowed to see it, what they usually buy.
 */
export function CustomerDialog({
  current,
  money,
  onSelect,
  onRemove,
  onClose,
}: {
  current: CustomerRecord | null;
  money: (minor: number) => string;
  onSelect: (customer: CustomerRecord) => void;
  onRemove: (() => void) | null;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'view' | 'find'>(current ? 'view' : 'find');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerRecord[]>([]);
  const [searched, setSearched] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === 'find') setTimeout(() => input.current?.focus(), 0);
  }, [mode]);

  useEffect(() => {
    let live = true;
    const q = query.trim();
    const timer = window.setTimeout(() => {
      if (q.length < 2) {
        setResults([]);
        setSearched('');
        return;
      }
      void window.dineflow.customers.search(q).then((rows) => {
        if (!live) return;
        setResults(rows);
        setSearched(q);
      });
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const looksLikePhone = digits(query).length >= 7 && /^[\d\s+()-]+$/.test(query.trim());
  const exact = results.some((r) => digits(r.phone).endsWith(digits(query).replace(/^0+/, '')) && digits(query).length >= 9);
  const canAdd = looksLikePhone && searched === query.trim() && !exact;

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const result = await window.dineflow.customers.save({ name: name.trim(), phone: query.trim(), email: email.trim() || null, marketingConsent: consent });
    setSaving(false);
    if (!result.ok) return setMessage(result.message);
    onSelect(result.customer);
  };

  if (mode === 'view' && current) {
    return (
      <Dialog title="Customer" width="w-[34rem] max-w-[96vw]">
        <CustomerCard customer={current} money={money} />
        <div className="flex gap-2">
          <button type="button" className={`${btn} df-btn-light flex-1`} onClick={() => setMode('find')}>
            Change customer
          </button>
          {onRemove && (
            <button type="button" className={`${btn} df-btn-light text-red-600`} onClick={onRemove}>
              Remove from order
            </button>
          )}
          <button type="button" className={`${btn} df-btn-primary`} autoFocus onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Find customer" width="w-[34rem] max-w-[96vw]">
      <div className="relative">
        <Search size={18} className="absolute top-3.5 left-3 text-gray-400" />
        <input
          ref={input}
          aria-label="Customer phone or name"
          className="df-input h-12 pl-10 text-lg"
          inputMode="tel"
          placeholder="Phone number, name or C00012"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'Enter' && results.length === 1) onSelect(results[0]!);
          }}
        />
      </div>
      {results.length > 0 && (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200 bg-white" role="listbox" aria-label="Saved customers">
          {results.map((c) => (
            <button key={c.id} type="button" role="option" aria-selected={current?.id === c.id} className="flex w-full items-center gap-3 border-b border-gray-100 px-3 py-2.5 text-left last:border-0 hover:bg-gray-50" onClick={() => onSelect(c)}>
              <UserRound size={20} className="shrink-0 text-gray-400" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{c.name}</span>
                <span className="block truncate text-xs text-gray-500">
                  {c.phone}
                  {c.code ? ` · ${c.code}` : ' · not synced yet'}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {searched && results.length === 0 && !looksLikePhone && <p className="text-sm text-gray-500">No saved customer matches. Type their phone number to add them.</p>}
      {canAdd && (
        <div className="space-y-2 rounded-xl border border-dashed border-gray-300 p-3" data-testid="new-customer">
          <div className="flex items-center gap-2 font-semibold">
            <UserPlus size={18} />
            New customer {query.trim()}
          </div>
          <input aria-label="New customer name" className="df-input" placeholder="Customer name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <input aria-label="New customer e-mail" className="df-input" placeholder="E-mail (optional)" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>The customer agrees to receive offers (ask them first).</span>
          </label>
          <button type="button" className={`${btn} df-btn-primary w-full disabled:opacity-40`} disabled={saving || !name.trim()} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save and add to order'}
          </button>
        </div>
      )}
      {message && (
        <Notice tone="red" alert>
          {message}
        </Notice>
      )}
      <div className="flex gap-2">
        {current && (
          <button type="button" className={`${btn} df-btn-light`} onClick={() => setMode('view')}>
            Back
          </button>
        )}
        <button type="button" className={`${btn} df-btn-light flex-1`} onClick={onClose}>
          {current ? 'Keep current customer' : 'Cancel (walk-in)'}
        </button>
      </div>
    </Dialog>
  );
}

/** Who the customer is and, if this staff member may see it, how they buy. */
function CustomerCard({ customer, money }: { customer: CustomerRecord; money: (minor: number) => string }) {
  const [summary, setSummary] = useState<CustomerSummary | null | 'hidden'>(null);
  useEffect(() => {
    let live = true;
    void window.dineflow.customers.summary(customer.id).then((r) => live && setSummary(r.ok ? r.summary : 'hidden'));
    return () => {
      live = false;
    };
  }, [customer.id]);
  return (
    <div className="space-y-3 rounded-xl bg-gray-50 p-3" data-testid="customer-card">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-amber-100 text-lg font-bold text-amber-800">{customer.name.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0">
          <div className="truncate text-lg font-bold">{customer.name}</div>
          <div className="text-sm text-gray-500">
            {customer.phone}
            {customer.code ? ` · ${customer.code}` : ''}
            {customer.marketingConsent ? ' · offers OK' : ''}
          </div>
        </div>
      </div>
      {summary === null && <p className="text-sm text-gray-400">Loading purchase summary…</p>}
      {summary && summary !== 'hidden' && (
        <>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Visits', String(summary.orders)],
              ['Spent', money(summary.totalSpendMinor)],
              ['Last visit', summary.lastPurchaseAt ? shortDate(summary.lastPurchaseAt) : 'First visit'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-white p-2">
                <dt className="text-xs text-gray-500">{label}</dt>
                <dd className="truncate text-sm font-bold">{value}</dd>
              </div>
            ))}
          </dl>
          {summary.favouriteProducts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-gray-500">Usually has</span>
              {summary.favouriteProducts.map((p) => (
                <span key={p.id} className="rounded-full bg-white px-2 py-0.5 font-semibold">
                  {p.name}
                </span>
              ))}
            </div>
          )}
          {summary.segments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {summary.segments.map((s) => (
                <span key={s} className={cn('rounded-full px-2 py-0.5 text-xs font-bold', s.toLowerCase() === 'vip' ? 'bg-ink text-gold' : 'bg-sky-100 text-sky-900')}>
                  {s}
                </span>
              ))}
            </div>
          )}
          {summary.source === 'THIS_TILL' && <p className="text-xs text-gray-500">Offline: from this till&apos;s orders only.</p>}
        </>
      )}
    </div>
  );
}
