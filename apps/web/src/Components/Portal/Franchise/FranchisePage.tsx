import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, Plus } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { useHasFeature } from '../Modules/features';
import { downloadCsv } from '../Vouchers/vouchers-api';
import { CentralMenuReceiver, CentralMenuSender } from './CentralMenu';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Toolbar } from '../UI/ui';

interface Agreement {
  id: string;
  franchiseeName: string;
  linkedRestaurant: string | null;
  royaltyBp: number;
  marketingBp: number;
  monthlyFeeMinor: number;
  startsOn: string;
  status: 'INVITED' | 'ACTIVE' | 'ENDED';
}
interface Statement {
  id: string;
  period: string;
  franchiseeName: string | null;
  orders: number;
  netSalesMinor: number;
  royaltyBp: number;
  marketingBp: number;
  royaltyMinor: number;
  marketingMinor: number;
  monthlyFeeMinor: number;
  totalMinor: number;
  status: 'DRAFT' | 'ISSUED';
}
interface Mine {
  agreement: { franchisor: string; royaltyBp: number; marketingBp: number; monthlyFeeMinor: number; startsOn: string } | null;
  statements: Statement[];
}
type Form = { id: string | null; franchiseeName: string; royalty: string; marketing: string; fee: string; startsOn: string };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;
const lastMonth = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Phase 7: franchise. The franchisor manages agreements and royalties; a franchisee joins with a code and sees what it owes. */
export const FranchisePage = () => {
  const { tenantId, currency } = useTenantBranch();
  const isFranchisor = useHasFeature('franchise.basic');
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const [agreements, setAgreements] = useState<Agreement[] | null>(null);
  const [period, setPeriod] = useState(lastMonth());
  const [statements, setStatements] = useState<{ statements: Statement[]; totals: { netSalesMinor: number; totalMinor: number } } | null>(null);
  const [mine, setMine] = useState<Mine | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<{ name: string; code: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Mine>('get', '/franchise/mine', tenantId)
      .then(setMine)
      .catch((e: unknown) => setError(errText(e)));
    if (!isFranchisor) return;
    dfApi<Agreement[]>('get', '/franchise/agreements', tenantId)
      .then(setAgreements)
      .catch((e: unknown) => setError(errText(e)));
    dfApi<typeof statements>('get', `/franchise/statements?period=${period}`, tenantId)
      .then(setStatements)
      .catch((e: unknown) => setError(errText(e)));
  }, [tenantId, isFranchisor, period]);
  useEffect(load, [load]);

  const act = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | null> => {
    try {
      const r = await fn();
      if (done) setNotice(done);
      load();
      return r;
    } catch (e) {
      setError(errText(e));
      return null;
    }
  };
  const bp = (v: string) => Math.round(Number(v || 0) * 100);
  const save = async () => {
    if (!form || !tenantId) return;
    const body = { franchiseeName: form.franchiseeName, royaltyBp: bp(form.royalty), marketingBp: bp(form.marketing), monthlyFeeMinor: Math.round(Number(form.fee || 0) * 100), startsOn: form.startsOn };
    if (form.id) {
      if (await act(() => dfApi('put', `/franchise/agreements/${form.id}`, tenantId, body), 'Terms saved. They apply to months worked out from now on.')) setForm(null);
      return;
    }
    const r = await act(() => dfApi<{ inviteCode: string }>('post', '/franchise/agreements', tenantId, body));
    if (r) {
      setForm(null);
      setInvite({ name: body.franchiseeName, code: r.inviteCode });
    }
  };
  const newCode = async (a: Agreement) => {
    const r = await act(() => dfApi<{ inviteCode: string }>('post', `/franchise/agreements/${a.id}/new-code`, tenantId!));
    if (r) setInvite({ name: a.franchiseeName, code: r.inviteCode });
  };
  const join = async () => {
    const r = await act(() => dfApi<{ franchisor: string }>('post', '/franchise/join', tenantId!, { code }));
    if (r) {
      setCode('');
      setNotice(`You joined ${r.franchisor}. They now see your monthly sales totals for royalties, nothing else.`);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Franchise"
        description={isFranchisor ? 'Your franchisees, their terms and the royalty each owes every month.' : 'Join a franchise with the code your franchisor gave you.'}
        actions={
          isFranchisor ? (
            <button type="button" className="btn btn-primary" onClick={() => setForm({ id: null, franchiseeName: '', royalty: '6', marketing: '2', fee: '0', startsOn: new Date().toISOString().slice(0, 10) })}>
              <Plus size={16} /> Invite a franchisee
            </button>
          ) : undefined
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      {invite && (
        <Notice tone="info" onClose={() => setInvite(null)}>
          Invite code for <strong>{invite.name}</strong>: <code style={{ fontSize: '1.1em' }}>{invite.code}</code>{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(invite.code)}>
            <Copy size={14} /> Copy
          </button>
          <div className="muted">Send it to their owner. They enter it under Franchise in their own DineFlow. It is shown only now.</div>
        </Notice>
      )}

      {isFranchisor && (
        <>
          <Panel title="Franchisees" flush>
            {agreements && agreements.length === 0 ? (
              <EmptyState title="No franchisees yet" text="Invite one with its royalty terms. Each franchisee keeps its own DineFlow account." />
            ) : (
              <table className="ui-table" data-testid="agreements">
                <thead>
                  <tr>
                    <th>Franchisee</th>
                    <th className="num">Royalty</th>
                    <th className="num">Marketing fund</th>
                    <th className="num">Monthly fee</th>
                    <th>Since</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {agreements?.map((a) => (
                    <tr key={a.id} className={a.status === 'ENDED' ? 'muted' : undefined}>
                      <td>
                        <strong>{a.franchiseeName}</strong>
                        {a.linkedRestaurant && <div className="muted">{a.linkedRestaurant}</div>}
                      </td>
                      <td className="num">{pct(a.royaltyBp)}</td>
                      <td className="num">{pct(a.marketingBp)}</td>
                      <td className="num">{money(a.monthlyFeeMinor)}</td>
                      <td className="muted">{a.startsOn}</td>
                      <td>{a.status === 'ACTIVE' ? <Badge tone="success">Active</Badge> : a.status === 'INVITED' ? <Badge tone="warning">Invited</Badge> : <Badge>Ended</Badge>}</td>
                      <td className="num">
                        {a.status !== 'ENDED' && (
                          <RowMenu
                            items={[
                              { label: 'Edit terms', onClick: () => setForm({ id: a.id, franchiseeName: a.franchiseeName, royalty: String(a.royaltyBp / 100), marketing: String(a.marketingBp / 100), fee: String(a.monthlyFeeMinor / 100), startsOn: a.startsOn }) },
                              ...(a.status === 'INVITED' ? [{ label: 'New invite code', onClick: () => void newCode(a) }] : []),
                              { label: 'End agreement', danger: true, onClick: () => window.confirm(`End the agreement with ${a.franchiseeName}? Issued statements stay.`) && void act(() => dfApi('post', `/franchise/agreements/${a.id}/end`, tenantId!), 'Agreement ended.') },
                            ]}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <StatGrid>
            <StatCard label="Franchisee sales without VAT" value={money(statements?.totals.netSalesMinor ?? 0)} hint={period} />
            <StatCard label="Due to you" value={money(statements?.totals.totalMinor ?? 0)} hint="Royalty, marketing fund and fees" />
          </StatGrid>
          <Panel
            title="Royalty statements"
            description="Work out a month from each franchisee's paid sales. Issue it once the month is over; an issued statement never changes and the franchisee sees it."
            actions={
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => void act(() => dfApi('post', '/franchise/statements', tenantId!, { period }), `Worked out ${period}.`)}>
                  Work out {period}
                </button>{' '}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => void downloadCsv(`/franchise/statements.csv?period=${period}`, tenantId!, `royalties-${period}.csv`).catch((e: unknown) => setError(errText(e)))}>
                  <Download size={14} /> CSV
                </button>
              </>
            }
            flush
          >
            <Toolbar>
              <input type="month" aria-label="Month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
            </Toolbar>
            {statements && statements.statements.length === 0 ? <EmptyState title={`Nothing worked out for ${period} yet`} /> : <StatementTable rows={statements?.statements ?? []} money={money} onIssue={(s) => window.confirm(`Issue ${s.period} for ${s.franchiseeName}? It cannot be changed afterwards.`) && void act(() => dfApi('post', `/franchise/statements/${s.id}/issue`, tenantId!), 'Statement issued.')} />}
          </Panel>
          <CentralMenuSender tenantId={tenantId!} onError={setError} onNotice={setNotice} />
        </>
      )}

      {mine?.agreement ? (
        <Panel title={`Part of ${mine.agreement.franchisor}`} description={`Royalty ${pct(mine.agreement.royaltyBp)} of sales without VAT, marketing fund ${pct(mine.agreement.marketingBp)}, monthly fee ${money(mine.agreement.monthlyFeeMinor)}. Your franchisor sees only your monthly sales totals.`} flush>
          {mine.statements.length === 0 ? <EmptyState title="No statements issued to you yet" /> : <StatementTable rows={mine.statements} money={money} />}
        </Panel>
      ) : null}
      {mine?.agreement && tenantId && <CentralMenuReceiver tenantId={tenantId} onError={setError} onNotice={setNotice} />}
      {mine?.agreement ? null : (
        mine &&
        !isFranchisor && (
          <Panel title="Join a franchise" description="Only the owner or an admin can do this. Your franchisor will see your monthly sales totals, never your orders, customers or staff.">
            <FieldRow>
              <Field label="Invite code">
                <input value={code} maxLength={20} placeholder="FR-XXXX-XXXX" onChange={(e) => setCode(e.target.value)} />
              </Field>
            </FieldRow>
            <button type="button" className="btn btn-primary" disabled={code.trim().length < 8} onClick={() => void join()}>
              Join
            </button>
          </Panel>
        )
      )}

      <Drawer
        open={!!form}
        title={form?.id ? 'Franchise terms' : 'Invite a franchisee'}
        description={form?.id ? 'New terms apply to months worked out from now on. Issued statements keep theirs.' : 'You get a code to send to the franchisee. Nothing is shared until they accept.'}
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.franchiseeName.trim() || !form.startsOn} onClick={() => void save()}>
            {form?.id ? 'Save terms' : 'Create invite'}
          </button>
        }
      >
        {form && (
          <>
            <Field label="Franchisee">
              <input maxLength={120} value={form.franchiseeName} onChange={(e) => setForm({ ...form, franchiseeName: e.target.value })} placeholder="Kottu King Kandy" />
            </Field>
            <FieldRow>
              <Field label="Royalty (% of sales without VAT)">
                <input type="number" min={0} max={50} step="0.01" value={form.royalty} onChange={(e) => setForm({ ...form, royalty: e.target.value })} />
              </Field>
              <Field label="Marketing fund (%)">
                <input type="number" min={0} max={50} step="0.01" value={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={`Monthly fee (${currency})`}>
                <input type="number" min={0} step="0.01" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
              </Field>
              <Field label="Royalties start on">
                <input type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </div>
  );
};

function StatementTable({ rows, money, onIssue }: { rows: Statement[]; money: (m: number) => string; onIssue?: (s: Statement) => void }) {
  return (
    <table className="ui-table" data-testid="statements">
      <thead>
        <tr>
          <th>{onIssue ? 'Franchisee' : 'Month'}</th>
          <th className="num">Orders</th>
          <th className="num">Sales without VAT</th>
          <th className="num">Royalty</th>
          <th className="num">Marketing</th>
          <th className="num">Fee</th>
          <th className="num">Total</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td>
              <strong>{onIssue ? s.franchiseeName : s.period}</strong>
            </td>
            <td className="num">{s.orders}</td>
            <td className="num">{money(s.netSalesMinor)}</td>
            <td className="num">
              {money(s.royaltyMinor)} <span className="muted">{pct(s.royaltyBp)}</span>
            </td>
            <td className="num">{money(s.marketingMinor)}</td>
            <td className="num">{money(s.monthlyFeeMinor)}</td>
            <td className="num">
              <strong>{money(s.totalMinor)}</strong>
            </td>
            <td className="num">
              {s.status === 'ISSUED' ? (
                <Badge tone="success">Issued</Badge>
              ) : onIssue ? (
                <button type="button" className="btn btn-success btn-sm" onClick={() => onIssue(s)}>
                  Issue
                </button>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
