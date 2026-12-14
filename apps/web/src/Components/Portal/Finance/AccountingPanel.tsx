import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { dayKey } from '../BackOffice/reports.types';
import { downloadCsv } from '../Vouchers/vouchers-api';
import { EmptyState, Panel, Toolbar } from '../UI/ui';

interface Account {
  key: string;
  help: string;
  code: string;
  name: string;
  saved: boolean;
}
interface Journal {
  entries: { date: string; branchCode: string; journal: string; description: string; lines: { key: string; code: string; account: string; debitMinor: number; creditMinor: number }[] }[];
  totals: { debitMinor: number; creditMinor: number };
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const JOURNAL: Record<string, string> = { SALES: 'Sales', EXPENSES: 'Expenses', PETTY_CASH: 'Petty cash', CARD_SETTLEMENT: 'Card money received' };

/** Phase 7: the journal for the accountant, with the restaurant's own account codes. */
export function AccountingPanel({ tenantId, branchId, money, onError }: { tenantId: string; branchId: string; money: (minor: number) => string; onError: (e: string) => void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [edits, setEdits] = useState<Record<string, { code: string; name: string }>>({});
  const [from, setFrom] = useState(`${dayKey().slice(0, 8)}01`);
  const [to, setTo] = useState(dayKey());
  const [journal, setJournal] = useState<Journal | null>(null);
  const q = `from=${from}&to=${to}${branchId ? `&branchId=${branchId}` : ''}`;

  useEffect(() => {
    dfApi<Account[]>('get', '/accounting/accounts', tenantId)
      .then(setAccounts)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  const loadJournal = useCallback(() => {
    if (!from || !to || from > to) return;
    dfApi<Journal>('get', `/accounting/journal?${q}`, tenantId)
      .then(setJournal)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, q, from, to, onError]);
  useEffect(loadJournal, [loadJournal]);

  const save = async () => {
    const rows = Object.entries(edits).map(([key, v]) => ({ key, ...v }));
    try {
      setAccounts(await dfApi<Account[]>('put', '/accounting/accounts', tenantId, { accounts: rows }));
      setEdits({});
      loadJournal();
    } catch (e) {
      onError(errText(e));
    }
  };
  const value = (a: Account) => edits[a.key] ?? { code: a.code, name: a.name };
  const set = (a: Account, patch: Partial<{ code: string; name: string }>) => setEdits({ ...edits, [a.key]: { ...value(a), ...patch } });

  return (
    <>
      <Panel
        title="Journal"
        description="One balanced entry per day and branch for sales, expenses, petty cash and card money received. Import the CSV into your accounting software as manual journals. Nothing here changes your records."
        actions={
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void downloadCsv(`/accounting/journal.csv?${q}`, tenantId, 'dineflow-journal.csv').catch((e: unknown) => onError(errText(e)))}>
            <Download size={14} /> Export CSV
          </button>
        }
        flush
      >
        <Toolbar>
          <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" aria-label="To" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          {journal && (
            <span className="muted">
              Debits {money(journal.totals.debitMinor)} · Credits {money(journal.totals.creditMinor)}
            </span>
          )}
        </Toolbar>
        {journal && journal.entries.length === 0 ? (
          <EmptyState title="Nothing recorded in these dates" />
        ) : (
          <table className="ui-table" data-testid="journal-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Entry</th>
                <th>Account</th>
                <th className="num">Debit</th>
                <th className="num">Credit</th>
              </tr>
            </thead>
            <tbody>
              {journal?.entries.slice(0, 60).flatMap((e, i) =>
                e.lines.map((l, j) => (
                  <tr key={`${i}-${j}`} className={j === 0 ? 'journal-first' : undefined}>
                    <td className="muted">{j === 0 ? `${e.date} ${e.branchCode}` : ''}</td>
                    <td>{j === 0 ? <strong>{JOURNAL[e.journal] ?? e.journal}</strong> : <span className="muted">{j === 1 ? e.description : ''}</span>}</td>
                    <td>
                      <span className="muted">{l.code}</span> {l.account}
                    </td>
                    <td className="num">{l.debitMinor ? money(l.debitMinor) : ''}</td>
                    <td className="num">{l.creditMinor ? money(l.creditMinor) : ''}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
        {journal && journal.entries.length > 60 && <p className="muted" style={{ padding: '0.5rem 1rem' }}>Showing the first 60 entries. The CSV has all {journal.entries.length}.</p>}
      </Panel>
      <Panel
        title="Account codes"
        description="Use the codes from your own chart of accounts. Only the owner, an admin or the accountant can change them."
        actions={
          <button type="button" className="btn btn-primary btn-sm" disabled={!Object.keys(edits).length} onClick={() => void save()}>
            Save codes
          </button>
        }
        flush
      >
        <table className="ui-table">
          <thead>
            <tr>
              <th>What</th>
              <th style={{ width: 120 }}>Code</th>
              <th>Account name</th>
            </tr>
          </thead>
          <tbody>
            {accounts?.map((a) => (
              <tr key={a.key}>
                <td className="muted">{a.help}</td>
                <td>
                  <input aria-label={`Code for ${a.name}`} maxLength={30} value={value(a).code} onChange={(e) => set(a, { code: e.target.value })} style={{ width: '100%' }} />
                </td>
                <td>
                  <input aria-label={`Name for ${a.key}`} maxLength={80} value={value(a).name} onChange={(e) => set(a, { name: e.target.value })} style={{ width: '100%' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}
