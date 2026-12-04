import { useEffect, useState } from 'react';
import { formatMinor } from '@dineflow/tax-core';
import { TENANT_HEADER } from '@dineflow/shared-types';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { APIMethods } from '../../../API/ApiMethods';
import { API_URL } from '../../../constants';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { Branch, Membership } from '../Menu/menu.types';
import '../Menu/Menu.scss';

const TENANT_KEY = 'dineflow.tenantId';

interface DocRow {
  id: string;
  type: 'TAX_INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'COMMERCIAL_INVOICE';
  documentNumber: string;
  issueDate: string;
  receiptNo: string;
  buyerName: string;
  buyerTin: string | null;
  totalMinor: number;
  taxMinor: number;
  relatesToNumber: string | null;
  filingStatus: string;
  filingError: string | null;
}

interface RequestRow {
  id: string;
  receiptNo: string;
  kind: string;
  source: string;
  buyerName: string;
  buyerTin: string | null;
  status: 'WAITING' | 'BLOCKED';
  problem: string | null;
  orderStatus: string;
  totalMinor: number;
  ageDays: number;
  level: 'OK' | 'WARN' | 'ESCALATE' | 'OVERDUE';
  issueLimitDays: number | null;
}

interface Summary {
  link: { name: string; connected: boolean } | null;
  pending: number;
  oldestPendingAt: string | null;
  dueForManualFiling: number;
  manualFilingAfterHours: number;
  accepted: number;
  rejected: number;
  filedManually: number;
  openExceptions: number;
}

const TYPE_TEXT: Record<DocRow['type'], string> = {
  TAX_INVOICE: 'Tax invoice',
  CREDIT_NOTE: 'Credit note',
  DEBIT_NOTE: 'Debit note',
  COMMERCIAL_INVOICE: 'Invoice (not a tax invoice)',
};
const FILING_TEXT: Record<string, string> = {
  NOT_REQUIRED: 'Not filed (not a tax document)',
  PENDING: 'Waiting to be filed',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  FILED_MANUALLY: 'Filed manually',
};
const LEVEL_TEXT = { OK: '', WARN: 'Waiting 3+ days', ESCALATE: 'Waiting 7+ days: act now', OVERDUE: 'Past the legal time limit' };

const monthStart = () => new Date().toLocaleDateString('en-CA').slice(0, 8) + '01';
const today = () => new Date().toLocaleDateString('en-CA');

/**
 * Stage 10 dashboard screen: VAT tax invoices, credit notes and invoices the
 * cloud issued for a branch, requests still waiting, and filing with the tax
 * authority (RAMIS). Issued documents are never edited: a mistake is
 * corrected with a credit note.
 */
export const TaxDocumentsPage = () => {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));

  useEffect(() => {
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        setMemberships(mine);
        setTenantId((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
      })
      .catch(fail);
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    localStorage.setItem(TENANT_KEY, tenantId);
    dfApi<Branch[]>('get', '/branches', tenantId)
      .then((b) => {
        setBranches(b);
        setBranchId((current) => (current && b.some((x) => x.id === current) ? current : (b[0]?.id ?? '')));
      })
      .catch(fail);
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    Promise.all([
      dfApi<DocRow[]>('get', `/branches/${branchId}/tax-documents?from=${from}&to=${to}`, tenantId),
      dfApi<RequestRow[]>('get', `/branches/${branchId}/invoice-requests`, tenantId),
      dfApi<Summary>('get', '/tax-filing/summary', tenantId),
    ])
      .then(([d, r, s]) => {
        if (!live) return;
        setDocs(d);
        setRequests(r);
        setSummary(s);
        setError(null);
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, from, to, tick]);

  const currency = memberships.find((m) => m.tenant.id === tenantId)?.tenant.currencyCode ?? '';
  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const refresh = () => setTick((t) => t + 1);

  const creditNote = async (d: DocRow) => {
    const reason = window.prompt(`Credit note for ${d.documentNumber}. This cancels the whole invoice and is sent to the tax authority. Reason:`);
    if (!reason) return;
    try {
      const note = await dfApi<{ documentNumber: string }>('post', `/tax-documents/${d.id}/credit-note`, tenantId, { reason });
      setNotice(`Credit note ${note.documentNumber} issued.`);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const retry = async (r: RequestRow) => {
    try {
      const result = await dfApi<{ status: string; problem: string | null }>('post', `/invoice-requests/${r.id}/retry`, tenantId);
      setNotice(result.status === 'ISSUED' ? `Invoice for ${r.receiptNo} issued.` : `Still not issued: ${result.problem ?? result.status}`);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const exportCsv = async () => {
    try {
      const response = await APIMethods.get(`${API_URL}/tax-filing/export.csv?status=PENDING`, { [TENANT_HEADER]: tenantId ?? '' });
      if (!response.ok) throw new Error(`Export failed (${response.status})`);
      const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `dineflow-filing-export-${today()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      fail(e);
    }
  };

  const markFiled = async () => {
    const pending = docs.filter((d) => d.filingStatus === 'PENDING');
    if (!pending.length) return;
    const reference = window.prompt(
      `Mark ${pending.length} waiting documents shown here as filed through the CSV upload or the e-Service? Enter the acknowledgement or reference you got from IRD:`,
    );
    if (!reference) return;
    try {
      await dfApi('post', '/tax-filing/filed-manually', tenantId, { documentIds: pending.map((d) => d.id), reference });
      setNotice(`${pending.length} documents recorded as filed manually (logged in the exception register).`);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div>
      <Header brandTitle="DineFlow" dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} settingsPath={`/${PORTAL_ROUTES.SETTINGS}`} />
      <main className="container menu-page">
        <div className="card menu-toolbar">
          <label>
            Restaurant
            <select value={tenantId ?? ''} onChange={(e) => setTenantId(e.target.value)}>
              {memberships.map((m) => (
                <option key={m.tenant.id} value={m.tenant.id}>
                  {m.tenant.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Branch
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}: {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}
        {notice && <div className="card">{notice}</div>}

        {summary && (
          <div className="card">
            <h3>Filing with the tax authority</h3>
            <p>
              Link: <strong>{summary.link?.name ?? 'none'}</strong>
              {summary.link && !summary.link.connected && ' Documents are not sent automatically. Export them and file by CSV upload or the e-Service.'}
            </p>
            <p>
              {summary.pending} waiting{summary.oldestPendingAt && ` (oldest ${new Date(summary.oldestPendingAt).toLocaleString()})`}, {summary.accepted} accepted,{' '}
              {summary.rejected} rejected, {summary.filedManually} filed manually, {summary.openExceptions} open exceptions.
            </p>
            {summary.dueForManualFiling > 0 && (
              <p className="menu-error" role="alert">
                {summary.dueForManualFiling} documents have waited more than {summary.manualFilingAfterHours} hours. File them by CSV upload or the e-Service.
              </p>
            )}
            <button type="button" className="btn btn-outline" onClick={() => void exportCsv()}>
              Export waiting documents (CSV)
            </button>{' '}
            <button type="button" className="btn btn-outline" onClick={() => void markFiled()}>
              Mark shown waiting documents as filed
            </button>
            <p style={{ fontSize: '13px', color: '#64748b' }}>
              The CSV uses DineFlow&apos;s own layout, not IRD&apos;s upload template: copy the columns into IRD&apos;s template. DineFlow does not claim IRD approval.
            </p>
          </div>
        )}

        <div className="card">
          <h3>Invoice requests not issued yet</h3>
          <table className="menu-table">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Kind</th>
                <th>Customer</th>
                <th>Age</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className={r.level === 'OK' ? '' : 'menu-error'}>
                  <td>{r.receiptNo}</td>
                  <td>{r.kind === 'TAX_INVOICE' ? 'Tax invoice' : 'Invoice'}</td>
                  <td>
                    {r.buyerName}
                    {r.buyerTin && ` (TIN ${r.buyerTin})`}
                  </td>
                  <td>
                    {r.ageDays} days {LEVEL_TEXT[r.level] && `: ${LEVEL_TEXT[r.level]}`}
                  </td>
                  <td>{r.status === 'BLOCKED' ? `Blocked: ${r.problem}` : r.orderStatus === 'PAID' ? 'Waiting' : `Waiting for the sale to be paid (${r.orderStatus.toLowerCase()})`}</td>
                  <td>
                    <button type="button" className="btn btn-outline" onClick={() => void retry(r)}>
                      Try again
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {requests.length === 0 && <p>Nothing waiting.</p>}
        </div>

        <div className="card">
          <h3>Issued documents</h3>
          <table className="menu-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Type</th>
                <th>Date</th>
                <th>Receipt</th>
                <th>Customer</th>
                <th>VAT</th>
                <th>Total</th>
                <th>Filing</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td>{d.documentNumber}</td>
                  <td>
                    {TYPE_TEXT[d.type]}
                    {d.relatesToNumber && ` for ${d.relatesToNumber}`}
                  </td>
                  <td>{d.issueDate}</td>
                  <td>{d.receiptNo}</td>
                  <td>
                    {d.buyerName}
                    {d.buyerTin && ` (TIN ${d.buyerTin})`}
                  </td>
                  <td>{money(d.taxMinor)}</td>
                  <td>{money(d.totalMinor)}</td>
                  <td title={d.filingError ?? ''}>{FILING_TEXT[d.filingStatus] ?? d.filingStatus}</td>
                  <td>
                    {d.type === 'TAX_INVOICE' && !docs.some((x) => x.type === 'CREDIT_NOTE' && x.relatesToNumber === d.documentNumber) && (
                      <button type="button" className="btn btn-outline" onClick={() => void creditNote(d)}>
                        Credit note
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {docs.length === 0 && <p>No documents issued in these dates.</p>}
        </div>
      </main>
    </div>
  );
};
