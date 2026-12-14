import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Copy, Plus, Send } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { formatMinor } from '@dineflow/tax-core';
import { LeavePanel, PayrollPanel, RulesPanel, StaffMealsPanel } from './LeavePayroll';

interface AttendanceEntry {
  id: string;
  staffMemberId: string;
  name: string;
  date: string;
  clockInAt: string;
  clockOutAt: string | null;
  minutes: number | null;
  source: 'TILL' | 'MANUAL';
  corrected: boolean;
  correctionReason: string | null;
  voided: boolean;
}
interface Attendance {
  entries: AttendanceEntry[];
  totals: { staffMemberId: string; name: string; minutes: number; entries: number; open: number }[];
  onShiftNow: { id: string; staffMemberId: string; name: string; clockInAt: string }[];
}
interface RosterShift {
  id: string;
  staffMemberId: string;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  note: string | null;
  published: boolean;
  minutes: number;
}
interface Roster {
  weekStart: string;
  days: string[];
  published: boolean;
  staff: { id: string; name: string; role: string; plannedMinutes: number; workedMinutes: number }[];
  shifts: RosterShift[];
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** A datetime-local value (local time) to ISO. */
const localToIso = (v: string) => (v ? new Date(v).toISOString() : '');
const isoToLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

interface EntryForm {
  id: string | null;
  staffMemberId: string;
  clockIn: string;
  clockOut: string;
  reason: string;
}

function AttendancePanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const [days, setDays] = useState<'7' | '14' | '31'>('7');
  const [data, setData] = useState<Attendance | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<EntryForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<Attendance>('get', `/branches/${branchId}/attendance?from=${dayKey(Number(days) - 1)}&to=${dayKey()}`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, days, onError]);
  useEffect(load, [load]);
  useEffect(() => {
    dfApi<{ id: string; displayName: string; branchId: string | null; active: boolean }[]>('get', '/staff', tenantId)
      .then((rows) => setStaff(rows.filter((s) => s.active && (!s.branchId || s.branchId === branchId)).map((s) => ({ id: s.id, name: s.displayName }))))
      .catch(() => setStaff([]));
  }, [tenantId, branchId]);

  const save = async () => {
    if (!form) return;
    setProblem(null);
    try {
      const body = { staffMemberId: form.staffMemberId, clockInAt: localToIso(form.clockIn), clockOutAt: form.clockOut ? localToIso(form.clockOut) : null, reason: form.reason };
      if (form.id) await dfApi('patch', `/attendance/${form.id}`, tenantId, body);
      else await dfApi('post', `/branches/${branchId}/attendance`, tenantId, body);
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const remove = async (e: AttendanceEntry) => {
    const reason = window.prompt(`Remove ${e.name}'s entry for ${e.date}? Say why (kept in the audit log).`);
    if (!reason?.trim()) return;
    try {
      await dfApi('post', `/attendance/${e.id}/void`, tenantId, { reason });
      load();
    } catch (err) {
      onError(errText(err));
    }
  };

  const total = data?.totals.reduce((s, t) => s + t.minutes, 0) ?? 0;
  return (
    <>
      <StatGrid>
        <StatCard label="On shift now" value={String(data?.onShiftNow.length ?? 0)} hint={data?.onShiftNow.map((o) => `${o.name} since ${time(o.clockInAt)}`).join(', ') || 'Nobody clocked in'} />
        <StatCard label="Hours worked" value={hours(total)} hint={`Last ${days} days, finished shifts`} />
        <StatCard label="People" value={String(data?.totals.length ?? 0)} />
      </StatGrid>
      <Panel
        title="Hours by person"
        description="Staff clock in and out on the till sign-in screen (Clock in or out). Add time someone forgot, or correct it; every change keeps who made it and why."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ id: null, staffMemberId: staff[0]?.id ?? '', clockIn: '', clockOut: '', reason: '' })}>
            <Plus size={16} /> Add time
          </button>
        }
        flush
      >
        <Toolbar>
          <Tabs<'7' | '14' | '31'>
            items={[
              { id: '7', label: '7 days' },
              { id: '14', label: '14 days' },
              { id: '31', label: '31 days' },
            ]}
            value={days}
            onChange={setDays}
          />
        </Toolbar>
        {data && data.totals.length === 0 ? (
          <EmptyState icon={Clock} title="No hours yet" text="When staff clock in on a till, their hours show here." />
        ) : (
          <table className="ui-table" data-testid="attendance-totals">
            <thead>
              <tr>
                <th>Person</th>
                <th className="num">Shifts</th>
                <th className="num">Hours</th>
              </tr>
            </thead>
            <tbody>
              {data?.totals.map((t) => (
                <tr key={t.staffMemberId}>
                  <td>
                    <strong>{t.name}</strong>
                    {t.open > 0 && <Badge tone="success"> on shift</Badge>}
                  </td>
                  <td className="num">{t.entries}</td>
                  <td className="num">{hours(t.minutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      {data && data.entries.length > 0 && (
        <Panel title="Every clock in and out" flush>
          <table className="ui-table" data-testid="attendance-entries">
            <thead>
              <tr>
                <th>Day</th>
                <th>Person</th>
                <th>In</th>
                <th>Out</th>
                <th className="num">Hours</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id} className={e.voided ? 'muted' : undefined}>
                  <td>{weekday(e.date)}</td>
                  <td>
                    {e.name}
                    {e.source === 'MANUAL' && <Badge tone="neutral"> added</Badge>}
                    {e.corrected && e.source === 'TILL' && <Badge tone="warning"> corrected</Badge>}
                    {e.voided && <Badge tone="danger"> removed</Badge>}
                    {e.correctionReason && <div className="muted">{e.correctionReason}</div>}
                  </td>
                  <td>{time(e.clockInAt)}</td>
                  <td>{e.clockOutAt ? time(e.clockOutAt) : '–'}</td>
                  <td className="num">{e.minutes === null ? '–' : hours(e.minutes)}</td>
                  <td className="num">
                    {!e.voided && (
                      <RowMenu
                        items={[
                          { label: 'Correct times', onClick: () => setForm({ id: e.id, staffMemberId: e.staffMemberId, clockIn: isoToLocal(e.clockInAt), clockOut: isoToLocal(e.clockOutAt), reason: '' }) },
                          { label: 'Remove', danger: true, onClick: () => void remove(e) },
                        ]}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <Drawer
        open={!!form}
        title={form?.id ? 'Correct times' : 'Add time'}
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!form?.staffMemberId || !form.clockIn || !form.reason.trim()} onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            {!form.id && (
              <Field label="Person" wide>
                <select aria-label="Person" value={form.staffMemberId} onChange={(e) => setForm({ ...form, staffMemberId: e.target.value })}>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <FieldRow>
              <Field label="Clock in">
                <input aria-label="Clock in" type="datetime-local" value={form.clockIn} onChange={(e) => setForm({ ...form, clockIn: e.target.value })} />
              </Field>
              <Field label="Clock out" hint="Leave empty if still at work">
                <input aria-label="Clock out" type="datetime-local" value={form.clockOut} onChange={(e) => setForm({ ...form, clockOut: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Why" wide>
              <input aria-label="Why" maxLength={300} placeholder="For example: forgot to clock out" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </>
  );
}

interface ShiftForm {
  id: string | null;
  staffMemberId: string;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: string;
  note: string;
}

function RosterPanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const [week, setWeek] = useState(dayKey());
  const [data, setData] = useState<Roster | null>(null);
  const [form, setForm] = useState<ShiftForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<Roster>('get', `/branches/${branchId}/roster?week=${week}`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, week, onError]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const save = async () => {
    if (!form) return;
    setProblem(null);
    try {
      const body = { staffMemberId: form.staffMemberId, date: form.date, startTime: form.startTime, endTime: form.endTime, breakMinutes: Number(form.breakMinutes || 0), note: form.note || null };
      if (form.id) await dfApi('put', `/branches/${branchId}/roster/shifts/${form.id}`, tenantId, body);
      else await dfApi('post', `/branches/${branchId}/roster/shifts`, tenantId, body);
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  const newShift = (staffMemberId: string, date: string) => setForm({ id: null, staffMemberId, date, startTime: '09:00', endTime: '17:00', breakMinutes: '30', note: '' });

  const drafts = data?.shifts.filter((s) => !s.published).length ?? 0;
  return (
    <Panel
      title="Roster"
      description="Plan who works when. Staff see the week once it is published; planned hours sit next to the hours they clocked."
      actions={
        <>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void act(() => dfApi('post', `/branches/${branchId}/roster/copy`, tenantId, { from: addDays(data?.weekStart ?? week, -7), to: data?.weekStart ?? week }))}>
            <Copy size={14} /> Copy last week
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={drafts === 0} onClick={() => void act(() => dfApi('post', `/branches/${branchId}/roster/publish?week=${data?.weekStart ?? week}`, tenantId))}>
            <Send size={14} /> Publish{drafts ? ` (${drafts})` : ''}
          </button>
        </>
      }
      flush
    >
      <Toolbar>
        <button type="button" className="btn btn-outline btn-sm" aria-label="Previous week" onClick={() => setWeek(addDays(data?.weekStart ?? week, -7))}>
          <ChevronLeft size={16} />
        </button>
        <strong>{data ? `Week of ${weekday(data.weekStart)}` : ''}</strong>
        <button type="button" className="btn btn-outline btn-sm" aria-label="Next week" onClick={() => setWeek(addDays(data?.weekStart ?? week, 7))}>
          <ChevronRight size={16} />
        </button>
        {data?.published && <Badge tone="success">Published</Badge>}
      </Toolbar>
      {data && data.staff.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No staff for this branch" text="Add staff under Staff & PINs first." />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="ui-table" data-testid="roster">
            <thead>
              <tr>
                <th>Person</th>
                {data?.days.map((d) => (
                  <th key={d}>{weekday(d)}</th>
                ))}
                <th className="num">Planned</th>
                <th className="num">Worked</th>
              </tr>
            </thead>
            <tbody>
              {data?.staff.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <div className="muted">{p.role}</div>
                  </td>
                  {data.days.map((d) => {
                    const mine = data.shifts.filter((s) => s.staffMemberId === p.id && s.date === d);
                    return (
                      <td key={d}>
                        {mine.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            className={`btn btn-sm ${s.published ? 'btn-primary' : 'btn-outline'}`}
                            title={s.note ?? (s.published ? 'Published' : 'Draft')}
                            onClick={() => setForm({ id: s.id, staffMemberId: s.staffMemberId, date: s.date, startTime: s.startTime, endTime: s.endTime, breakMinutes: String(s.breakMinutes), note: s.note ?? '' })}
                          >
                            {s.startTime}–{s.endTime}
                            {!s.published && ' ·'}
                          </button>
                        ))}
                        <button type="button" className="btn btn-outline btn-sm" aria-label={`Add shift for ${p.name} on ${d}`} onClick={() => newShift(p.id, d)}>
                          <Plus size={12} />
                        </button>
                      </td>
                    );
                  })}
                  <td className="num">{hours(p.plannedMinutes)}</td>
                  <td className="num">{hours(p.workedMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Drawer
        open={!!form}
        title={form?.id ? 'Change shift' : 'New shift'}
        onClose={() => setForm(null)}
        footer={
          <>
            {form?.id && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const id = form.id!;
                  setForm(null);
                  void act(() => dfApi('delete', `/roster/shifts/${id}`, tenantId));
                }}
              >
                Delete
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        {form && (
          <>
            <ErrorBanner error={problem} />
            <p className="muted">
              {data?.staff.find((s) => s.id === form.staffMemberId)?.name} on {weekday(form.date)}. An end before the start runs past midnight.
            </p>
            <FieldRow>
              <Field label="Start">
                <input aria-label="Start" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
              </Field>
              <Field label="End">
                <input aria-label="End" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
              </Field>
              <Field label="Break (minutes)">
                <input aria-label="Break" inputMode="numeric" value={form.breakMinutes} onChange={(e) => setForm({ ...form, breakMinutes: e.target.value.replace(/\D/g, '') })} />
              </Field>
            </FieldRow>
            <Field label="Note" wide>
              <input aria-label="Note" maxLength={120} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

type Tab = 'attendance' | 'roster' | 'leave' | 'payroll' | 'meals' | 'rules';

/** Phase 4: hours worked (clock in and out on the tills) and weekly rosters. */
export const StaffTimePage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  const [tab, setTab] = useState<Tab>('attendance');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  return (
    <div className="ui-page">
      <PageHeader title="Staff time" description="Who worked when, who is planned to work, time off, and the hours for payroll." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'attendance', label: 'Attendance' },
          { id: 'roster', label: 'Roster' },
          { id: 'leave', label: 'Leave' },
          { id: 'payroll', label: 'Payroll hours' },
          { id: 'meals', label: 'Staff meals' },
          { id: 'rules', label: 'Rules' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId && !branchId && <EmptyState icon={CalendarDays} title="Choose a branch" text="Hours and rosters belong to a branch: pick one in the top bar." />}
      {tenantId && branchId && tab === 'attendance' && (
        <FeatureGate feature="hr.attendance" name="Attendance">
          <AttendancePanel tenantId={tenantId} branchId={branchId} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && branchId && tab === 'roster' && (
        <FeatureGate feature="hr.rostering" name="Rosters">
          <RosterPanel tenantId={tenantId} branchId={branchId} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && branchId && tab === 'leave' && (
        <FeatureGate feature="hr.basic" name="Staff">
          <LeavePanel tenantId={tenantId} branchId={branchId} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && branchId && tab === 'payroll' && (
        <FeatureGate feature="hr.attendance" name="Attendance">
          <PayrollPanel tenantId={tenantId} branchId={branchId} onError={onError} money={money} />
        </FeatureGate>
      )}
      {tenantId && branchId && tab === 'meals' && (
        <FeatureGate feature="hr.attendance" name="Attendance">
          <StaffMealsPanel tenantId={tenantId} branchId={branchId} onError={onError} money={money} />
        </FeatureGate>
      )}
      {tenantId && tab === 'rules' && (
        <FeatureGate feature="hr.attendance" name="Attendance">
          <RulesPanel tenantId={tenantId} onError={onError} />
        </FeatureGate>
      )}
    </div>
  );
};
