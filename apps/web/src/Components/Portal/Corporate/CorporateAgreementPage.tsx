import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, Plus } from 'lucide-react';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { useHasFeature } from '../Modules/features';
import { Badge, DetailList, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs } from '../UI/ui';
import { day, dayTime, errorText, money, toMinor } from '../UI/format';
import { downloadCsv, todayLocal } from '../Vouchers/vouchers-api';
import { MODEL_TEXT, SETTLEMENT_TONE, TX_TEXT, UNUSED_TEXT, type AgreementDetail, type Employee, type Settlement, type Transaction } from './corporate-api';
import { useMyPermissions } from '../Roles/roles-api';
import '../Vouchers/Vouchers.scss';
import '../Customers/Customers.scss';

interface Allocation {
  id: string;
  period: string;
  amountMinor: number;
  carriedMinor: number;
  employeeName: string;
  employeeRef: string;
  displayCode: string | null;
  voucherStatus: string | null;
  balanceMinor: number | null;
  expiresOn: string | null;
}

type TabId = 'MONEY' | 'VOUCHERS' | 'STATEMENTS';

/**
 * One company agreement: its rules, the money figures kept apart (prepaid
 * held, used, billed, owed), vouchers for employees, and monthly statements.
 */
export const CorporateAgreementPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_CORPORATE} name="Corporate vouchers">
    <AgreementView />
  </FeatureGate>
);

function AgreementView() {
  const { id = '' } = useParams();
  const { tenantId, currency } = useTenantBranch();
  const employeesOn = useHasFeature(FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
  const perms = useMyPermissions();
  // Managers run the agreement; owners and accountants handle its money.
  const canManage = perms?.has(Permission.CORPORATE_MANAGE) ?? false;
  const canSettle = perms?.has(Permission.CORPORATE_SETTLE) ?? false;
  const [g, setG] = useState<AgreementDetail | null>(null);
  const [tab, setTab] = useState<TabId>('MONEY');
  const [tx, setTx] = useState<Transaction[] | null>(null);
  const [allocations, setAllocations] = useState<Allocation[] | null>(null);
  const [statements, setStatements] = useState<Settlement[] | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [money_, setMoney] = useState<{ type: 'DEPOSIT' | 'REFUND' | 'ADJUSTMENT' | 'RELEASE'; amount: string; negative: boolean; occurredOn: string; reference: string; note: string } | null>(null);
  const [runForm, setRunForm] = useState<{ period: string; campaignId: string } | null>(null);
  const [allocForm, setAllocForm] = useState<{ campaignId: string; amount: string; expiresOn: string; employeeIds: string[] } | null>(null);
  const [draft, setDraft] = useState<{ periodFrom: string; periodTo: string } | null>(null);
  const m = (n: number | null | undefined) => money(n ?? 0, currency);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<AgreementDetail>('get', `/corporate/agreements/${id}`, tenantId)
      .then(setG)
      .catch((e: unknown) => setError(errorText(e)));
    dfApi<Transaction[]>('get', `/corporate/agreements/${id}/transactions`, tenantId)
      .then(setTx)
      .catch(() => setTx([]));
    dfApi<Settlement[]>('get', `/corporate/settlements?agreementId=${id}`, tenantId)
      .then(setStatements)
      .catch(() => setStatements([]));
    if (employeesOn)
      dfApi<Allocation[]>('get', `/corporate/agreements/${id}/allocations`, tenantId)
        .then(setAllocations)
        .catch(() => setAllocations([]));
  }, [tenantId, id, employeesOn]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) setNotice(done);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!g) return <div className="ui-page">{error ? <ErrorBanner error={error} /> : <Loading />}</div>;
  const s = g.summary;
  const prepaid = g.model === 'PREPAID';
  const staffModel = g.model === 'MONTHLY_ALLOWANCE' || g.model === 'EMPLOYEE_ALLOCATION';
  const campaigns = g.campaigns.filter((c) => c.kind === 'STORED_VALUE' && c.status !== 'ENDED');

  const setStatus = (status: 'ACTIVE' | 'SUSPENDED' | 'ENDED') => {
    const reason = status === 'ACTIVE' ? null : window.prompt(status === 'SUSPENDED' ? 'Pause this agreement? Its vouchers stop working until it is started again. Reason:' : 'End this agreement? Its vouchers stop working. Reason:');
    if (status !== 'ACTIVE' && reason === null) return;
    void run(() => dfApi('post', `/corporate/agreements/${id}/status`, tenantId, { status, reason }), `Agreement is now ${status.toLowerCase()}.`);
  };

  const openAlloc = () => {
    setAllocForm({ campaignId: campaigns[0]?.id ?? '', amount: '', expiresOn: '', employeeIds: [] });
    void dfApi<Employee[]>('get', `/corporate/accounts/${g.accountId}/employees?status=ACTIVE`, tenantId)
      .then(setEmployees)
      .catch(() => setEmployees([]));
  };

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow={g.accountName}
        title={g.name}
        description={MODEL_TEXT[g.model]}
        actions={
          <>
            <Link className="btn btn-outline" to={`/corporate/accounts/${g.accountId}`}>
              Company
            </Link>
            {canManage && (g.status === 'DRAFT' || g.status === 'SUSPENDED') && (
              <button type="button" className="btn btn-primary" disabled={!g.rulesReviewed} title={g.rulesReviewed ? undefined : 'Check the money rules first'} onClick={() => setStatus('ACTIVE')}>
                Start agreement
              </button>
            )}
            {canManage && g.status === 'ACTIVE' && (
              <button type="button" className="btn btn-outline" onClick={() => setStatus('SUSPENDED')}>
                Pause
              </button>
            )}
            {canManage && g.status !== 'ENDED' && g.status !== 'DRAFT' && (
              <button type="button" className="btn btn-outline" onClick={() => setStatus('ENDED')}>
                End
              </button>
            )}
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      {!g.rulesReviewed && (
        <Notice tone="warning">
          Someone who handles money (owner or accountant) must check the money rules below before this agreement can start.{' '}
          {canSettle && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              const note = window.prompt('Rules checked. Add a note for the accounts (optional):', g.accountingNote ?? '');
              if (note !== null) void run(() => dfApi('post', `/corporate/agreements/${id}/review-rules`, tenantId, { accountingNote: note || null }), 'Rules marked as checked.');
            }}
          >
            Mark rules as checked
          </button>
          )}
        </Notice>
      )}

      <StatGrid>
        {prepaid && <StatCard label="Prepaid money held" value={m(s.prepaidHeldMinor)} hint="Paid in by the company and not used yet. Owed to the company (a liability), not income." />}
        <StatCard label="Used by employees" value={m(s.usedMinor)} hint={`${m(s.unbilledMinor)} not on a statement yet`} />
        <StatCard label="Billed" value={m(s.billedMinor)} hint={`${m(s.paidMinor)} paid`} />
        <StatCard label="Owed by the company" value={m(s.owedMinor)} hint={s.overdueMinor ? `${m(s.overdueMinor)} overdue` : 'Nothing overdue'} tone={s.overdueMinor ? 'danger' : undefined} />
        <StatCard label="Voucher value not used" value={m(s.outstandingVoucherValueMinor)} hint={`${s.vouchers} vouchers; ${m(s.expiredVoucherValueMinor)} expired`} />
      </StatGrid>
      {s.flaggedRedemptions > 0 && (
        <Notice tone="warning">
          {s.flaggedRedemptions} voucher uses need a decision. <Link to="/vouchers/uses">Open voucher uses</Link>
        </Notice>
      )}

      <Panel title="Money rules">
        <DetailList
          items={[
            { label: 'Status', value: <Badge tone={g.status === 'ACTIVE' ? 'success' : g.status === 'SUSPENDED' ? 'warning' : 'neutral'}>{g.status.toLowerCase()}</Badge> },
            { label: 'Dates', value: `${g.startsOn ? day(g.startsOn) : 'Now'} to ${g.endsOn ? day(g.endsOn) : 'no end'}` },
            { label: 'Bill the company for', value: g.billingBasis === 'FACE_VALUE' ? 'Full value of each voucher used' : 'What employees used' },
            { label: 'Days to pay', value: g.paymentTermsDays },
            { label: 'Expired value', value: UNUSED_TEXT[g.unusedValuePolicy] },
            ...(g.model === 'MONTHLY_ALLOWANCE' ? [{ label: 'Allowance', value: `${m(g.allowanceMinor)} a month${g.allowanceCarryOver ? ', unused moves on' : ', unused ends with the month'}` }] : []),
            ...(!prepaid ? [{ label: 'Credit limit', value: g.creditLimitMinor === null ? "Company's limit" : m(g.creditLimitMinor) }] : []),
            { label: 'Checked', value: g.rulesReviewedAt ? dayTime(g.rulesReviewedAt) : 'Not yet' },
            ...(g.accountingNote ? [{ label: 'Accounts note', value: g.accountingNote }] : []),
          ]}
        />
      </Panel>

      <Panel flush>
        <div className="ui-panel-body">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'MONEY', label: prepaid ? 'Prepaid money' : 'Money recorded' },
              { id: 'VOUCHERS', label: 'Vouchers' },
              { id: 'STATEMENTS', label: 'Statements', count: statements?.length },
            ]}
          />
        </div>

        {tab === 'MONEY' && (
          <>
            <div className="ui-panel-body">
              {!canSettle && <p className="cust-sub">Only someone who handles money (owner or accountant) can see and record the company&apos;s money.</p>}
              {canSettle && <button type="button" className="btn btn-outline" onClick={() => setMoney({ type: prepaid ? 'DEPOSIT' : 'ADJUSTMENT', amount: '', negative: false, occurredOn: todayLocal(), reference: '', note: '' })}>
                <Plus size={16} /> Record money
              </button>}
            </div>
            {!tx ? (
              <Loading />
            ) : tx.length === 0 ? (
              <EmptyState title="Nothing recorded yet" text={prepaid ? 'Record the money the company paid in.' : undefined} />
            ) : (
              <table className="ui-table" data-testid="corporate-transactions">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>What</th>
                    <th>Reference</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {tx.map((t) => (
                    <tr key={t.id}>
                      <td>{day(t.occurredOn)}</td>
                      <td>
                        {TX_TEXT[t.type] ?? t.type}
                        {t.note && <div className="cust-sub">{t.note}</div>}
                      </td>
                      <td>{t.reference ?? '—'}</td>
                      <td className="num">{m(t.amountMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {tab === 'VOUCHERS' && (
          <>
            <div className="ui-panel-body">
              <p className="cust-sub">
                Voucher campaigns for this agreement:{' '}
                {g.campaigns.length
                  ? g.campaigns.map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ', '}
                        <Link to={`/vouchers/campaigns/${c.id}`}>{c.name}</Link> ({c.status.toLowerCase()})
                      </span>
                    ))
                  : 'none yet. Create a voucher campaign used for "A company\'s employees" and choose this agreement, or issue vouchers below once one exists.'}
              </p>
              {canManage && staffModel && employeesOn && g.status === 'ACTIVE' && campaigns.length > 0 && (
                <div className="ui-toolbar">
                  {g.model === 'MONTHLY_ALLOWANCE' && (
                    <button type="button" className="btn btn-primary" onClick={() => setRunForm({ period: todayLocal().slice(0, 7), campaignId: campaigns[0]!.id })}>
                      Give this month&apos;s allowance
                    </button>
                  )}
                  <button type="button" className="btn btn-outline" onClick={openAlloc}>
                    Give an amount to employees
                  </button>
                </div>
              )}
            </div>
            {staffModel && allocations && (
              allocations.length === 0 ? (
                <EmptyState title="No employee vouchers yet" />
              ) : (
                <table className="ui-table" data-testid="corporate-allocations">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Employee</th>
                      <th>Voucher</th>
                      <th className="num">Given</th>
                      <th className="num">Left</th>
                      <th>Valid until</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allocations.map((a) => (
                      <tr key={a.id}>
                        <td>{a.period.startsWith('ONCE-') ? 'One-off' : a.period}</td>
                        <td>
                          {a.employeeName}
                          <div className="cust-sub">{a.employeeRef}</div>
                        </td>
                        <td>
                          <span className="mono">{a.displayCode ?? '—'}</span>
                          {a.voucherStatus && <div className="cust-sub">{a.voucherStatus.toLowerCase()}</div>}
                        </td>
                        <td className="num">
                          {m(a.amountMinor)}
                          {a.carriedMinor > 0 && <div className="cust-sub">incl. {m(a.carriedMinor)} carried</div>}
                        </td>
                        <td className="num">{a.balanceMinor === null ? '—' : m(a.balanceMinor)}</td>
                        <td>{a.expiresOn ? day(a.expiresOn) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
          </>
        )}

        {tab === 'STATEMENTS' && (
          <>
            <div className="ui-panel-body">
              {canSettle && g.status !== 'DRAFT' && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    const now = todayLocal();
                    const first = `${now.slice(0, 7)}-01`;
                    setDraft({ periodFrom: first, periodTo: now });
                  }}
                >
                  <Plus size={16} /> Make a statement
                </button>
              )}
            </div>
            {!statements ? (
              <Loading />
            ) : statements.length === 0 ? (
              <EmptyState title="No statements yet" />
            ) : (
              <table className="ui-table" data-testid="agreement-statements">
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Period</th>
                    <th className="num">Uses</th>
                    <th className="num">Billed</th>
                    <th className="num">From prepaid</th>
                    <th className="num">To pay</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {statements.map((st) => (
                    <tr key={st.id}>
                      <td className="strong">{st.number}</td>
                      <td>
                        {day(st.periodFrom)} to {day(st.periodTo)}
                      </td>
                      <td className="num">{st.redemptions}</td>
                      <td className="num">{m(st.billedMinor)}</td>
                      <td className="num">{m(st.prepaidAppliedMinor)}</td>
                      <td className="num">
                        {m(st.dueMinor)}
                        {st.dueOn && st.status === 'ISSUED' && <div className="cust-sub">due {day(st.dueOn)}</div>}
                      </td>
                      <td>
                        <Badge tone={SETTLEMENT_TONE[st.status]}>{st.status.toLowerCase()}</Badge>
                      </td>
                      <td>
                        <RowMenu
                          items={[
                            { label: 'Download CSV', icon: Download, onClick: () => tenantId && void downloadCsv(`/corporate/settlements/${st.id}/export.csv`, tenantId, `${st.number}.csv`).catch((e: unknown) => setError(errorText(e))) },
                            ...(canSettle && st.status === 'DRAFT' ? [{ label: 'Issue (send to the company)', onClick: () => window.confirm(`Issue ${st.number}? After this it cannot change.`) && void run(() => dfApi('post', `/corporate/settlements/${st.id}/issue`, tenantId), `${st.number} issued.`) }] : []),
                            ...(canSettle && st.status === 'ISSUED'
                              ? [
                                  {
                                    label: 'Mark paid',
                                    onClick: () => {
                                      const reference = window.prompt('Payment reference (cheque or bank transfer):');
                                      if (reference !== null) void run(() => dfApi('post', `/corporate/settlements/${st.id}/paid`, tenantId, { reference: reference || null, paidOn: todayLocal() }), `${st.number} marked paid.`);
                                    },
                                  },
                                ]
                              : []),
                            ...(canSettle && (st.status === 'DRAFT' || st.status === 'ISSUED')
                              ? [
                                  {
                                    label: 'Void',
                                    danger: true,
                                    onClick: () => {
                                      const reason = window.prompt(`Void ${st.number}? Its uses can go on a new statement. Reason:`);
                                      if (reason && reason.trim().length >= 3) void run(() => dfApi('post', `/corporate/settlements/${st.id}/void`, tenantId, { reason }), `${st.number} voided.`);
                                    },
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Panel>

      <Drawer
        open={money_ !== null}
        title="Record money"
        description="Money the restaurant received from or gave back to the company. Prepaid money is held for the company until employees use it."
        onClose={() => setMoney(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setMoney(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!money_ || !toMinor(money_.amount)}
              onClick={() =>
                money_ &&
                void run(
                  () =>
                    dfApi('post', `/corporate/agreements/${id}/transactions`, tenantId, {
                      type: money_.type,
                      amountMinor: toMinor(money_.amount),
                      negative: money_.type === 'ADJUSTMENT' ? money_.negative : undefined,
                      occurredOn: money_.occurredOn || null,
                      reference: money_.reference.trim() || null,
                      note: money_.note.trim() || null,
                    }),
                  'Recorded.',
                ).then(() => setMoney(null))
              }
            >
              Record
            </button>
          </>
        }
      >
        {money_ && (
          <>
            <Field label="What">
              <select aria-label="Money type" value={money_.type} onChange={(e) => setMoney({ ...money_, type: e.target.value as typeof money_.type })}>
                {prepaid && <option value="DEPOSIT">Money received from the company (prepaid)</option>}
                {prepaid && <option value="REFUND">Money refunded to the company</option>}
                <option value="ADJUSTMENT">Correction</option>
                {g.unusedValuePolicy === 'RELEASE_TO_INCOME' && <option value="RELEASE">Release unused prepaid value to income</option>}
              </select>
            </Field>
            <FieldRow>
              <Field label="Amount">
                <input inputMode="decimal" value={money_.amount} onChange={(e) => setMoney({ ...money_, amount: e.target.value })} />
              </Field>
              <Field label="Date">
                <input type="date" value={money_.occurredOn} onChange={(e) => setMoney({ ...money_, occurredOn: e.target.value })} />
              </Field>
            </FieldRow>
            {money_.type === 'ADJUSTMENT' && (
              <Field label="Direction">
                <select aria-label="Direction" value={money_.negative ? 'MINUS' : 'PLUS'} onChange={(e) => setMoney({ ...money_, negative: e.target.value === 'MINUS' })}>
                  <option value="PLUS">Add</option>
                  <option value="MINUS">Take off</option>
                </select>
              </Field>
            )}
            <Field label="Reference (cheque, transfer)">
              <input value={money_.reference} onChange={(e) => setMoney({ ...money_, reference: e.target.value })} />
            </Field>
            <Field label="Note">
              <input value={money_.note} onChange={(e) => setMoney({ ...money_, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>

      <Drawer
        open={runForm !== null}
        title="Give the monthly allowance"
        description={`One voucher of ${m(g.allowanceMinor)} for each active employee, valid to the end of the month. Safe to run again: employees who already have this month's voucher are skipped.`}
        onClose={() => setRunForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setRunForm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!runForm?.campaignId}
              onClick={() =>
                runForm &&
                void run(async () => {
                  const r = await dfApi<{ issued: number; alreadyDone: number; notDone: number; reason: string | null }>('post', `/corporate/agreements/${id}/allowance-runs`, tenantId, runForm);
                  setNotice(`${r.issued} vouchers given, ${r.alreadyDone} already had one.${r.notDone ? ` ${r.notDone} not given: the credit limit was reached.` : ''}`);
                  setRunForm(null);
                })
              }
            >
              Give allowance
            </button>
          </>
        }
      >
        {runForm && (
          <FieldRow>
            <Field label="Month">
              <input type="month" value={runForm.period} onChange={(e) => setRunForm({ ...runForm, period: e.target.value })} />
            </Field>
            <Field label="Voucher campaign">
              <select aria-label="Campaign" value={runForm.campaignId} onChange={(e) => setRunForm({ ...runForm, campaignId: e.target.value })}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </FieldRow>
        )}
      </Drawer>

      <Drawer
        open={allocForm !== null}
        wide
        title="Give an amount to employees"
        description="Each chosen employee gets a voucher of this value."
        onClose={() => setAllocForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setAllocForm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!allocForm || !allocForm.employeeIds.length || !toMinor(allocForm.amount) || !allocForm.campaignId}
              onClick={() =>
                allocForm &&
                void run(async () => {
                  const r = await dfApi<{ issued: number }>('post', `/corporate/agreements/${id}/allocations`, tenantId, {
                    campaignId: allocForm.campaignId,
                    employeeIds: allocForm.employeeIds,
                    amountMinor: toMinor(allocForm.amount),
                    expiresOn: allocForm.expiresOn || null,
                  });
                  setNotice(`${r.issued} vouchers given.`);
                  setAllocForm(null);
                })
              }
            >
              Give {allocForm?.employeeIds.length ?? 0} vouchers
            </button>
          </>
        }
      >
        {allocForm && (
          <>
            <FieldRow>
              <Field label="Amount each">
                <input inputMode="decimal" value={allocForm.amount} onChange={(e) => setAllocForm({ ...allocForm, amount: e.target.value })} />
              </Field>
              <Field label="Valid until (optional)">
                <input type="date" value={allocForm.expiresOn} onChange={(e) => setAllocForm({ ...allocForm, expiresOn: e.target.value })} />
              </Field>
              <Field label="Voucher campaign">
                <select aria-label="Allocation campaign" value={allocForm.campaignId} onChange={(e) => setAllocForm({ ...allocForm, campaignId: e.target.value })}>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldRow>
            <label>
              <input
                type="checkbox"
                checked={employees.length > 0 && allocForm.employeeIds.length === employees.length}
                onChange={(e) => setAllocForm({ ...allocForm, employeeIds: e.target.checked ? employees.map((x) => x.id) : [] })}
              />{' '}
              Everyone ({employees.length})
            </label>
            {employees.map((x) => (
              <label key={x.id} style={{ display: 'block' }}>
                <input
                  type="checkbox"
                  checked={allocForm.employeeIds.includes(x.id)}
                  onChange={(e) => setAllocForm({ ...allocForm, employeeIds: e.target.checked ? [...allocForm.employeeIds, x.id] : allocForm.employeeIds.filter((y) => y !== x.id) })}
                />{' '}
                {x.name} <span className="cust-sub">{x.employeeRef}</span>
              </label>
            ))}
          </>
        )}
      </Drawer>

      <Drawer
        open={draft !== null}
        title="Make a statement"
        description={`Every use of this agreement's vouchers in the period that is not on another statement.${prepaid ? ' The billed amount is taken from prepaid money first.' : ''} It stays a draft until you issue it.`}
        onClose={() => setDraft(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!draft?.periodFrom || !draft?.periodTo}
              onClick={() =>
                draft &&
                void run(async () => {
                  const st = await dfApi<Settlement>('post', `/corporate/agreements/${id}/settlements`, tenantId, draft);
                  setNotice(`${st.number} drafted: ${st.redemptions} uses, ${m(st.billedMinor)} billed, ${m(st.dueMinor)} to pay.`);
                  setDraft(null);
                  setTab('STATEMENTS');
                })
              }
            >
              Make draft
            </button>
          </>
        }
      >
        {draft && (
          <FieldRow>
            <Field label="From">
              <input type="date" value={draft.periodFrom} onChange={(e) => setDraft({ ...draft, periodFrom: e.target.value })} />
            </Field>
            <Field label="To">
              <input type="date" value={draft.periodTo} onChange={(e) => setDraft({ ...draft, periodTo: e.target.value })} />
            </Field>
          </FieldRow>
        )}
      </Drawer>
    </div>
  );
}
