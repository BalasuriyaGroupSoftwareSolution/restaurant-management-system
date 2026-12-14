import { useCallback, useEffect, useState } from 'react';
import { Download, Palmtree, Plus } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { dayKey } from '../BackOffice/reports.types';
import { downloadCsv } from '../Vouchers/vouchers-api';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Panel, RowMenu, StatCard, StatGrid, Toolbar } from '../UI/ui';

type Kind = 'ANNUAL' | 'CASUAL' | 'SICK' | 'UNPAID' | 'OTHER';
interface LeaveRequest {
  id: string;
  staffMemberId: string;
  name: string;
  kind: Kind;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  decisionNote: string | null;
  decidedBy: string | null;
}
interface PayrollRow {
  staffMemberId: string;
  name: string;
  shiftsPlanned: number;
  plannedMinutes: number;
  workedMinutes: number;
  differenceMinutes: number;
  overtimeMinutes: number;
  mealsMinor: number;
  mealAllowanceMinor: number;
  mealsOverAllowanceMinor: number;
  daysWorked: number;
  openEntries: number;
  leave: Record<Kind, number>;
}

type Props = { tenantId: string; branchId: string; onError: (e: string) => void };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const KIND: Record<Kind, string> = { ANNUAL: 'Annual', CASUAL: 'Casual', SICK: 'Sick', UNPAID: 'Unpaid', OTHER: 'Other' };
const STATUS: Record<LeaveRequest['status'], { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  PENDING: { label: 'Waiting', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Not approved', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
const hours = (min: number) => `${min < 0 ? '-' : ''}${Math.floor(Math.abs(min) / 60)}h ${String(Math.abs(min) % 60).padStart(2, '0')}m`;
const span = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1;
const monthStart = () => `${dayKey().slice(0, 8)}01`;

function useStaff(tenantId: string, branchId: string) {
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    dfApi<{ id: string; displayName: string; branchId: string | null; active: boolean }[]>('get', '/staff', tenantId)
      .then((rows) => setStaff(rows.filter((s) => s.active && (!s.branchId || s.branchId === branchId)).map((s) => ({ id: s.id, name: s.displayName }))))
      .catch(() => setStaff([]));
  }, [tenantId, branchId]);
  return staff;
}

/** Time off: a manager records the request, then approves or turns it down with a reason. */
export function LeavePanel({ tenantId, branchId, onError }: Props) {
  const staff = useStaff(tenantId, branchId);
  const [data, setData] = useState<{ requests: LeaveRequest[]; pending: number } | null>(null);
  const [form, setForm] = useState<{ staffMemberId: string; kind: Kind; fromDate: string; toDate: string; days: string; reason: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<{ requests: LeaveRequest[]; pending: number }>('get', `/branches/${branchId}/leave`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);

  const decide = async (r: LeaveRequest, status: 'APPROVED' | 'REJECTED' | 'CANCELLED') => {
    let note: string | null = null;
    if (status !== 'APPROVED') {
      note = window.prompt(status === 'REJECTED' ? `Why can ${r.name} not have this leave?` : `Why cancel ${r.name}'s leave?`);
      if (!note?.trim()) return;
    }
    try {
      await dfApi('post', `/leave/${r.id}/decision`, tenantId, { status, note });
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const save = async () => {
    if (!form) return;
    setProblem(null);
    try {
      await dfApi('post', `/branches/${branchId}/leave`, tenantId, { staffMemberId: form.staffMemberId, kind: form.kind, fromDate: form.fromDate, toDate: form.toDate, days: Number(form.days), reason: form.reason || null });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const fullDays = form && form.fromDate && form.toDate && form.toDate >= form.fromDate ? span(form.fromDate, form.toDate) : null;
  return (
    <>
      <Panel
        title="Leave"
        description="Waiting requests and leave in the last 30 and next 60 days. Approved leave shows in the payroll export."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ staffMemberId: staff[0]?.id ?? '', kind: 'ANNUAL', fromDate: dayKey(), toDate: dayKey(), days: '1', reason: '' })}>
            <Plus size={14} /> Leave request
          </button>
        }
        flush
      >
        {data && data.requests.length === 0 ? (
          <EmptyState icon={Palmtree} title="No leave yet" />
        ) : (
          <table className="ui-table" data-testid="leave-table">
            <thead>
              <tr>
                <th>Who</th>
                <th>Kind</th>
                <th>Dates</th>
                <th className="num">Days</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.requests.map((r) => (
                <tr key={r.id} className={r.status === 'CANCELLED' || r.status === 'REJECTED' ? 'muted' : undefined}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.reason && <div className="muted">{r.reason}</div>}
                  </td>
                  <td>{KIND[r.kind]}</td>
                  <td>{r.fromDate === r.toDate ? r.fromDate : `${r.fromDate} to ${r.toDate}`}</td>
                  <td className="num">{r.days}</td>
                  <td>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    {r.decisionNote && <div className="muted">{r.decisionNote}</div>}
                  </td>
                  <td className="num">
                    {r.status === 'PENDING' && (
                      <>
                        <button type="button" className="btn btn-success btn-sm" onClick={() => void decide(r, 'APPROVED')}>
                          Approve
                        </button>{' '}
                      </>
                    )}
                    {(r.status === 'PENDING' || r.status === 'APPROVED') && (
                      <RowMenu
                        items={[...(r.status === 'PENDING' ? [{ label: 'Do not approve', onClick: () => void decide(r, 'REJECTED') }] : []), { label: 'Cancel leave', danger: true, onClick: () => void decide(r, 'CANCELLED') }]}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Drawer
        open={!!form}
        title="Leave request"
        description="Staff ask a manager, who records it here."
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.staffMemberId || !fullDays || !(Number(form?.days) > 0)} onClick={() => void save()}>
            Save as waiting
          </button>
        }
      >
        {form && (
          <>
            {problem && <p className="muted" style={{ color: '#b91c1c' }}>{problem}</p>}
            <FieldRow>
              <Field label="Who">
                <select value={form.staffMemberId} onChange={(e) => setForm({ ...form, staffMemberId: e.target.value })}>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kind">
                <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}>
                  {(Object.keys(KIND) as Kind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND[k]}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="From">
                <input type="date" value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value, toDate: form.toDate < e.target.value ? e.target.value : form.toDate, days: String(span(e.target.value, form.toDate < e.target.value ? e.target.value : form.toDate)) })} />
              </Field>
              <Field label="To">
                <input type="date" value={form.toDate} min={form.fromDate} onChange={(e) => setForm({ ...form, toDate: e.target.value, days: e.target.value >= form.fromDate ? String(span(form.fromDate, e.target.value)) : form.days })} />
              </Field>
              <Field label="Working days off" hint={fullDays ? `Up to ${fullDays}; use 0.5 for a half day.` : undefined}>
                <input inputMode="decimal" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Reason (optional)" wide>
              <input maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </>
  );
}

/** Hours and leave per person for a pay period, as a table and a CSV for the payroll the restaurant runs. */
export function PayrollPanel({ tenantId, branchId, onError, money }: Props & { money: (minor: number) => string }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(dayKey());
  const [rows, setRows] = useState<PayrollRow[] | null>(null);
  useEffect(() => {
    if (!from || !to || from > to) return;
    dfApi<{ rows: PayrollRow[] }>('get', `/branches/${branchId}/payroll?from=${from}&to=${to}`, tenantId)
      .then((r) => setRows(r.rows))
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, from, to, onError]);
  const total = (f: (r: PayrollRow) => number) => (rows ?? []).reduce((s, r) => s + f(r), 0);
  const leaveText = (l: Record<Kind, number>) =>
    (Object.keys(KIND) as Kind[])
      .filter((k) => l[k])
      .map((k) => `${KIND[k]} ${l[k]}`)
      .join(', ') || '–';
  return (
    <>
      <StatGrid>
        <StatCard label="Hours clocked" value={hours(total((r) => r.workedMinutes))} />
        <StatCard label="Hours planned" value={hours(total((r) => r.plannedMinutes))} hint="Published rosters only" />
        <StatCard label="Overtime" value={hours(total((r) => r.overtimeMinutes))} hint="By your rules on the Rules tab" />
        <StatCard label="Not clocked out" value={String(total((r) => r.openEntries))} hint="Fix these on the Attendance tab first" />
      </StatGrid>
      <Panel
        title="Payroll hours"
        description="DineFlow does not work out pay. Export this and use it in the payroll you already run."
        actions={
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void downloadCsv(`/branches/${branchId}/payroll.csv?from=${from}&to=${to}`, tenantId, 'payroll-hours.csv').catch((e: unknown) => onError(errText(e)))}>
            <Download size={14} /> Export CSV
          </button>
        }
        flush
      >
        <Toolbar>
          <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" aria-label="To" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Toolbar>
        {rows && rows.length === 0 ? (
          <EmptyState icon={Palmtree} title="No hours or leave in this period" />
        ) : (
          <table className="ui-table" data-testid="payroll-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th className="num">Planned</th>
                <th className="num">Clocked</th>
                <th className="num">Difference</th>
                <th className="num">Overtime</th>
                <th className="num">Days worked</th>
                <th className="num">Staff meals</th>
                <th>Leave (days)</th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((r) => (
                <tr key={r.staffMemberId}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.openEntries > 0 && <Badge tone="warning">{r.openEntries} not clocked out</Badge>}
                  </td>
                  <td className="num">{hours(r.plannedMinutes)}</td>
                  <td className="num">{hours(r.workedMinutes)}</td>
                  <td className="num">{hours(r.differenceMinutes)}</td>
                  <td className="num">{r.overtimeMinutes ? hours(r.overtimeMinutes) : '–'}</td>
                  <td className="num">{r.daysWorked}</td>
                  <td className="num">
                    {r.mealsMinor ? money(r.mealsMinor) : '–'}
                    {r.mealsOverAllowanceMinor > 0 && <div><Badge tone="warning">{`${money(r.mealsOverAllowanceMinor)} over allowance`}</Badge></div>}
                  </td>
                  <td>{leaveText(r.leave)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

interface StaffMeal {
  id: string;
  name: string;
  date: string;
  valueMinor: number;
  note: string | null;
  reversalOf: string | null;
  reversed: boolean;
}

/** Staff meals at menu value. A mistake is put right with a reversing line, never deleted. */
export function StaffMealsPanel({ tenantId, branchId, onError, money }: Props & { money: (minor: number) => string }) {
  const staff = useStaff(tenantId, branchId);
  const [rows, setRows] = useState<StaffMeal[] | null>(null);
  const [form, setForm] = useState<{ staffMemberId: string; date: string; value: string; note: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<StaffMeal[]>('get', `/branches/${branchId}/staff-meals?from=${monthStart()}&to=${dayKey()}`, tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);
  const save = async () => {
    if (!form) return;
    try {
      await dfApi('post', `/branches/${branchId}/staff-meals`, tenantId, { staffMemberId: form.staffMemberId, date: form.date, valueMinor: Math.round(Number(form.value) * 100), note: form.note || null });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const reverse = async (id: string) => {
    const reason = window.prompt('Why is this staff meal wrong?');
    if (!reason) return;
    try {
      await dfApi('post', `/staff-meals/${id}/reverse`, tenantId, { reason });
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel
      title="Staff meals this month"
      description="Meals staff take, at menu value. The payroll tab compares them with the daily allowance on the Rules tab."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setProblem(null); setForm({ staffMemberId: '', date: dayKey(), value: '', note: '' }); }}>
          <Plus size={14} /> Record a meal
        </button>
      }
      flush
    >
      {rows && rows.length === 0 ? (
        <EmptyState icon={Palmtree} title="No staff meals this month" />
      ) : (
        <table className="ui-table" data-testid="staff-meals">
          <thead>
            <tr>
              <th>Date</th>
              <th>Staff</th>
              <th className="num">Value</th>
              <th>Note</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows?.map((m) => (
              <tr key={m.id}>
                <td>{m.date}</td>
                <td>{m.name}</td>
                <td className="num">{money(m.valueMinor)}</td>
                <td>
                  {m.reversalOf && <Badge tone="neutral">Reversal</Badge>} {m.note}
                  {m.reversed && <Badge tone="neutral">Reversed</Badge>}
                </td>
                <td className="num">
                  {!m.reversalOf && !m.reversed && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void reverse(m.id)}>
                      Reverse
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title="Record a staff meal"
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!form?.staffMemberId || !(Number(form?.value) > 0)} onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            <FieldRow>
              <Field label="Staff">
                <select aria-label="Staff" value={form.staffMemberId} onChange={(e) => setForm({ ...form, staffMemberId: e.target.value })}>
                  <option value="">Choose…</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Date">
                <input type="date" aria-label="Date" value={form.date} max={dayKey()} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Menu value">
                <input aria-label="Menu value" inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </Field>
              <Field label="Note">
                <input aria-label="Note" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

interface Policy {
  dailyOvertimeAfterMinutes: number | null;
  weeklyOvertimeAfterMinutes: number | null;
  mealAllowancePerDayMinor: number;
}

/** The restaurant's own overtime limits and staff meal allowance. */
export function RulesPanel({ tenantId, onError }: { tenantId: string; onError: (e: string) => void }) {
  const [form, setForm] = useState<{ daily: string; weekly: string; meal: string } | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    dfApi<Policy>('get', '/staff-policy', tenantId)
      .then((p) => setForm({ daily: p.dailyOvertimeAfterMinutes === null ? '' : String(p.dailyOvertimeAfterMinutes / 60), weekly: p.weeklyOvertimeAfterMinutes === null ? '' : String(p.weeklyOvertimeAfterMinutes / 60), meal: String(p.mealAllowancePerDayMinor / 100) }))
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  const save = async () => {
    if (!form) return;
    try {
      await dfApi('put', '/staff-policy', tenantId, {
        dailyOvertimeAfterMinutes: form.daily.trim() ? Math.round(Number(form.daily) * 60) : null,
        weeklyOvertimeAfterMinutes: form.weekly.trim() ? Math.round(Number(form.weekly) * 60) : null,
        mealAllowancePerDayMinor: Math.round(Number(form.meal || 0) * 100),
      });
      setSaved(true);
    } catch (e) {
      onError(errText(e));
    }
  };
  if (!form) return null;
  return (
    <Panel title="Overtime and meal rules" description="Use the hours in your staff contracts. DineFlow does not assume a legal limit. In each week, overtime is the larger of the daily rule and the weekly rule, so no minute counts twice.">
      <FieldRow>
        <Field label="Overtime after (hours a day)" hint="Leave empty for no daily rule">
          <input aria-label="Daily hours" inputMode="decimal" value={form.daily} onChange={(e) => { setSaved(false); setForm({ ...form, daily: e.target.value }); }} />
        </Field>
        <Field label="Overtime after (hours a week)" hint="Monday to Sunday; empty for no weekly rule">
          <input aria-label="Weekly hours" inputMode="decimal" value={form.weekly} onChange={(e) => { setSaved(false); setForm({ ...form, weekly: e.target.value }); }} />
        </Field>
        <Field label="Meal allowance per day worked">
          <input aria-label="Meal allowance" inputMode="decimal" value={form.meal} onChange={(e) => { setSaved(false); setForm({ ...form, meal: e.target.value }); }} />
        </Field>
      </FieldRow>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()}>
        Save rules
      </button>
      {saved && <span className="muted"> Saved.</span>}
    </Panel>
  );
}
