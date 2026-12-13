import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Clock, Plus, Settings2, Users } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { WEBSITE_URL } from '../../../constants';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, type Tone } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { useWorkspace } from '../Workspace/workspace-context';
import './Reservations.scss';

type Status = 'BOOKED' | 'SEATED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
interface Booking {
  id: string;
  reference: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  date: string;
  time: string;
  durationMinutes: number;
  tableIds: string[];
  tables: string[];
  status: Status;
  source: 'STAFF' | 'ONLINE';
  note: string | null;
  depositMinor: number;
  depositStatus: 'NONE' | 'PAID' | 'REFUNDED' | 'KEPT';
  cancelReason: string | null;
}
interface Waiting {
  id: string;
  position: number;
  guestName: string;
  guestPhone: string | null;
  partySize: number;
  quotedMinutes: number | null;
  note: string | null;
  joinedAt: string;
}
interface Day {
  date: string;
  reservations: Booking[];
  covers: number;
  waitlist: Waiting[];
}
interface Settings {
  onlineEnabled: boolean;
  slotMinutes: number;
  durationMinutes: number;
  firstTime: string;
  lastTime: string;
  maxPartySize: number;
  horizonDays: number;
  minNoticeMinutes: number;
  guestNote: string | null;
  bookingPath: string;
}
interface TableOption {
  id: string;
  label: string;
  seats: number;
  area: string;
}

const STATUS: Record<Status, { text: string; tone: Tone }> = {
  BOOKED: { text: 'Booked', tone: 'info' },
  SEATED: { text: 'Seated', tone: 'success' },
  COMPLETED: { text: 'Finished', tone: 'neutral' },
  CANCELLED: { text: 'Cancelled', tone: 'warning' },
  NO_SHOW: { text: 'No-show', tone: 'danger' },
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const digits = (v: string) => v.replace(/\D/g, '');

interface Draft {
  id: string | null;
  date: string;
  time: string;
  partySize: string;
  guestName: string;
  guestPhone: string;
  durationMinutes: string;
  tableIds: string[];
  note: string;
  deposit: string;
  depositStatus: Booking['depositStatus'];
}

/** New or changed booking. Keyed by the booking, so it starts afresh each time it opens. */
function BookingDrawer({ draft: start, tables, currency, onSave, onClose }: { draft: Draft; tables: TableOption[]; currency: string; onSave: (d: Draft) => Promise<string | null>; onClose: () => void }) {
  const [d, setD] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setProblem(await onSave(d));
    setBusy(false);
  };
  return (
    <Drawer
      open
      title={d.id ? 'Change booking' : 'New booking'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !d.guestName.trim() || digits(d.guestPhone).length < 7 || !d.time} onClick={() => void save()}>
            Save booking
          </button>
        </>
      }
    >
      <ErrorBanner error={problem} onClose={() => setProblem(null)} />
      <FieldRow>
        <Field label="Day">
          <input type="date" aria-label="Day" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        </Field>
        <Field label="Time">
          <input type="time" aria-label="Time" step={900} value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Guests">
          <input aria-label="Guests" inputMode="numeric" value={d.partySize} onChange={(e) => setD({ ...d, partySize: digits(e.target.value) })} />
        </Field>
        <Field label="Length (minutes)">
          <input aria-label="Length" inputMode="numeric" value={d.durationMinutes} onChange={(e) => setD({ ...d, durationMinutes: digits(e.target.value) })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Name">
          <input aria-label="Guest name" maxLength={120} value={d.guestName} onChange={(e) => setD({ ...d, guestName: e.target.value })} />
        </Field>
        <Field label="Phone">
          <input aria-label="Guest phone" inputMode="tel" maxLength={30} value={d.guestPhone} onChange={(e) => setD({ ...d, guestPhone: e.target.value })} />
        </Field>
      </FieldRow>
      {tables.length > 0 && (
        <Field label="Tables" hint="A table cannot hold two bookings at the same time.">
          <div className="resv-tables">
            {tables.map((t) => (
              <label key={t.id} className={`resv-table${d.tableIds.includes(t.id) ? ' is-on' : ''}`}>
                <input type="checkbox" checked={d.tableIds.includes(t.id)} onChange={() => setD({ ...d, tableIds: d.tableIds.includes(t.id) ? d.tableIds.filter((x) => x !== t.id) : [...d.tableIds, t.id] })} />
                {t.label} <small>({t.seats})</small>
              </label>
            ))}
          </div>
        </Field>
      )}
      <Field label="Note">
        <textarea aria-label="Note" rows={2} maxLength={500} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />
      </Field>
      <FieldRow>
        <Field label={`Deposit (${currency})`} hint="Taken outside DineFlow; recorded here.">
          <input aria-label="Deposit" inputMode="decimal" value={d.deposit} onChange={(e) => setD({ ...d, deposit: e.target.value.replace(/[^\d.]/g, '') })} />
        </Field>
        <Field label="Deposit status">
          <select aria-label="Deposit status" value={d.depositStatus} onChange={(e) => setD({ ...d, depositStatus: e.target.value as Draft['depositStatus'] })}>
            <option value="NONE">None</option>
            <option value="PAID">Paid</option>
            <option value="REFUNDED">Refunded</option>
            <option value="KEPT">Kept (no-show)</option>
          </select>
        </Field>
      </FieldRow>
    </Drawer>
  );
}

/** Booking rules and the public booking page for the branch. */
function SettingsDrawer({ settings, onSave, onClose }: { settings: Settings; onSave: (s: Partial<Settings>) => Promise<string | null>; onClose: () => void }) {
  const [s, setS] = useState({ ...settings, guestNote: settings.guestNote ?? '' });
  const [problem, setProblem] = useState<string | null>(null);
  const link = `${WEBSITE_URL.replace(/\/$/, '')}/${settings.bookingPath}`;
  return (
    <Drawer
      open
      title="Booking rules"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void onSave({ onlineEnabled: s.onlineEnabled, slotMinutes: s.slotMinutes, durationMinutes: s.durationMinutes, firstTime: s.firstTime, lastTime: s.lastTime, maxPartySize: s.maxPartySize, horizonDays: s.horizonDays, minNoticeMinutes: s.minNoticeMinutes, guestNote: s.guestNote || null }).then(setProblem)
            }
          >
            Save rules
          </button>
        </>
      }
    >
      <ErrorBanner error={problem} onClose={() => setProblem(null)} />
      <label className="resv-switch">
        <input type="checkbox" checked={s.onlineEnabled} onChange={(e) => setS({ ...s, onlineEnabled: e.target.checked })} />
        Guests can book online
      </label>
      {s.onlineEnabled && (
        <p className="resv-link">
          Booking page: <a href={link} target="_blank" rel="noreferrer">{link}</a>
        </p>
      )}
      <FieldRow>
        <Field label="First booking time">
          <input type="time" aria-label="First booking time" value={s.firstTime} onChange={(e) => setS({ ...s, firstTime: e.target.value })} />
        </Field>
        <Field label="Last booking time">
          <input type="time" aria-label="Last booking time" value={s.lastTime} onChange={(e) => setS({ ...s, lastTime: e.target.value })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Times every">
          <select aria-label="Times every" value={s.slotMinutes} onChange={(e) => setS({ ...s, slotMinutes: Number(e.target.value) })}>
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={60}>hour</option>
          </select>
        </Field>
        <Field label="A booking lasts (minutes)">
          <input aria-label="Booking length" inputMode="numeric" value={s.durationMinutes} onChange={(e) => setS({ ...s, durationMinutes: Number(digits(e.target.value)) || 90 })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Largest online party">
          <input aria-label="Largest online party" inputMode="numeric" value={s.maxPartySize} onChange={(e) => setS({ ...s, maxPartySize: Number(digits(e.target.value)) || 1 })} />
        </Field>
        <Field label="Book up to (days ahead)">
          <input aria-label="Days ahead" inputMode="numeric" value={s.horizonDays} onChange={(e) => setS({ ...s, horizonDays: Number(digits(e.target.value)) || 1 })} />
        </Field>
      </FieldRow>
      <Field label="Least notice (minutes)">
        <input aria-label="Least notice" inputMode="numeric" value={s.minNoticeMinutes} onChange={(e) => setS({ ...s, minNoticeMinutes: Number(digits(e.target.value)) })} />
      </Field>
      <Field label="Message for guests" hint="Shown on the booking page, e.g. dress code or deposit rules.">
        <textarea aria-label="Message for guests" rows={2} maxLength={500} value={s.guestNote} onChange={(e) => setS({ ...s, guestNote: e.target.value })} />
      </Field>
    </Drawer>
  );
}

function Day({ tenantId, branchId, currency, canManage }: { tenantId: string; branchId: string; currency: string; canManage: boolean }) {
  const [date, setDate] = useState(() => dayKey());
  const [day, setDay] = useState<Day | null>(null);
  const [tables, setTables] = useState<TableOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [editingRules, setEditingRules] = useState(false);
  const [waiting, setWaiting] = useState({ name: '', party: '2', quote: '' });
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    dfApi<Day>('get', `/branches/${branchId}/reservations?date=${date}`, tenantId)
      .then((d) => {
        setDay(d);
        setNow(Date.now());
      })
      .catch((e: unknown) => setError(message(e)));
  }, [tenantId, branchId, date]);
  useEffect(load, [load]);
  useEffect(() => {
    dfApi<{ name: string; tables: { id: string; label: string; seats: number }[] }[]>('get', `/branches/${branchId}/floor-plans`, tenantId)
      .then((plans) => setTables(plans.flatMap((p) => p.tables.map((t) => ({ ...t, area: p.name })))))
      .catch(() => setTables([])); // no tables module: book without tables
    dfApi<Settings>('get', `/branches/${branchId}/reservation-settings`, tenantId)
      .then(setSettings)
      .catch(() => setSettings(null));
  }, [tenantId, branchId]);

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setError(null);
      load();
    } catch (e) {
      setError(message(e));
    }
  };
  const status = (b: Booking, s: Status) => {
    const reason = s === 'CANCELLED' ? window.prompt(`Why is ${b.guestName}'s booking cancelled? (optional)`) : null;
    if (s === 'CANCELLED' && reason === null) return;
    void act(() => dfApi('post', `/reservations/${b.id}/status`, tenantId, { status: s, ...(reason ? { reason } : {}) }));
  };
  const saveDraft = async (d: Draft): Promise<string | null> => {
    const body = {
      date: d.date,
      time: d.time,
      partySize: Number(d.partySize) || 1,
      guestName: d.guestName,
      guestPhone: d.guestPhone,
      durationMinutes: Number(d.durationMinutes) || 90,
      tableIds: d.tableIds,
      note: d.note || null,
      depositMinor: Math.round(Number(d.deposit || 0) * 100),
      depositStatus: d.depositStatus,
    };
    try {
      if (d.id) await dfApi('patch', `/reservations/${d.id}`, tenantId, body);
      else await dfApi('post', `/branches/${branchId}/reservations`, tenantId, body);
      setDraft(null);
      if (d.date !== date) setDate(d.date);
      else load();
      return null;
    } catch (e) {
      return message(e);
    }
  };
  const newDraft = (): Draft => ({ id: null, date, time: '19:00', partySize: '2', guestName: '', guestPhone: '', durationMinutes: String(settings?.durationMinutes ?? 90), tableIds: [], note: '', deposit: '', depositStatus: 'NONE' });
  const editDraft = (b: Booking): Draft => ({ id: b.id, date: b.date, time: b.time, partySize: String(b.partySize), guestName: b.guestName, guestPhone: b.guestPhone, durationMinutes: String(b.durationMinutes), tableIds: b.tableIds, note: b.note ?? '', deposit: b.depositMinor ? formatMinor(b.depositMinor, 2) : '', depositStatus: b.depositStatus });

  const live = day?.reservations.filter((r) => r.status === 'BOOKED' || r.status === 'SEATED') ?? [];
  return (
    <>
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Panel flush>
        <div className="ui-toolbar">
          <Field label="Day">
            <input type="date" aria-label="Day shown" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          <div className="ui-toolbar-right">
            {canManage && settings && (
              <button type="button" className="btn btn-outline" onClick={() => setEditingRules(true)}>
                <Settings2 size={16} />
                Booking rules{settings.onlineEnabled ? ' (online on)' : ''}
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setDraft(newDraft())}>
              <Plus size={16} />
              New booking
            </button>
          </div>
        </div>
      </Panel>
      {day && (
        <>
          <StatGrid>
            <StatCard label="Bookings" value={live.length} hint={`${day.reservations.length} in all that day`} icon={CalendarCheck} />
            <StatCard label="Guests expected" value={day.covers} icon={Users} tone="info" />
            <StatCard label="Waiting now" value={day.waitlist.length} icon={Clock} tone={day.waitlist.length ? 'warning' : 'success'} />
          </StatGrid>
          <div className="resv-grid">
            <Panel title="Bookings" flush>
              {day.reservations.length === 0 ? (
                <EmptyState icon={CalendarCheck} title="No bookings that day" text="Add one with New booking, or switch on online booking in Booking rules." />
              ) : (
                <table className="ui-table" data-testid="bookings">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Guest</th>
                      <th className="num">Guests</th>
                      <th>Table</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {day.reservations.map((b) => (
                      <tr key={b.id} className={b.status === 'CANCELLED' || b.status === 'NO_SHOW' ? 'resv-dim' : ''}>
                        <td>
                          <strong>{b.time}</strong>
                        </td>
                        <td>
                          <div>{b.guestName}</div>
                          <small className="resv-sub">
                            {b.guestPhone} · {b.reference}
                            {b.source === 'ONLINE' ? ' · online' : ''}
                            {b.depositMinor > 0 ? ` · deposit ${currency} ${formatMinor(b.depositMinor, 2)} (${b.depositStatus.toLowerCase()})` : ''}
                          </small>
                          {b.note && <small className="resv-note">{b.note}</small>}
                        </td>
                        <td className="num">{b.partySize}</td>
                        <td>{b.tables.join(', ') || <span className="resv-sub">Not set</span>}</td>
                        <td>
                          <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].text}</Badge>
                        </td>
                        <td className="num">
                          {b.status === 'BOOKED' && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => status(b, 'SEATED')}>
                              Seat
                            </button>
                          )}
                          {b.status === 'SEATED' && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => status(b, 'COMPLETED')}>
                              Finished
                            </button>
                          )}
                          <RowMenu
                            items={[
                              { label: 'Change', onClick: () => setDraft(editDraft(b)), hidden: b.status === 'COMPLETED' },
                              { label: 'No-show', onClick: () => status(b, 'NO_SHOW'), hidden: b.status !== 'BOOKED' },
                              { label: 'Cancel booking', danger: true, onClick: () => status(b, 'CANCELLED'), hidden: b.status !== 'BOOKED' },
                              { label: 'Back to booked', onClick: () => status(b, 'BOOKED'), hidden: !['SEATED', 'CANCELLED', 'NO_SHOW'].includes(b.status) },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="Waiting list" description="Walk-ins waiting for a table now, in order.">
              <div className="resv-wait-form">
                <input aria-label="Waiting guest name" placeholder="Name" maxLength={120} value={waiting.name} onChange={(e) => setWaiting({ ...waiting, name: e.target.value })} />
                <input aria-label="Waiting guests" inputMode="numeric" placeholder="Guests" value={waiting.party} onChange={(e) => setWaiting({ ...waiting, party: digits(e.target.value) })} />
                <input aria-label="Quoted minutes" inputMode="numeric" placeholder="Wait (min)" value={waiting.quote} onChange={(e) => setWaiting({ ...waiting, quote: digits(e.target.value) })} />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!waiting.name.trim()}
                  onClick={() =>
                    void act(async () => {
                      await dfApi('post', `/branches/${branchId}/waitlist`, tenantId, { guestName: waiting.name, partySize: Number(waiting.party) || 1, quotedMinutes: waiting.quote ? Number(waiting.quote) : null });
                      setWaiting({ name: '', party: '2', quote: '' });
                    })
                  }
                >
                  Add
                </button>
              </div>
              {day.waitlist.length === 0 ? (
                <p className="resv-sub">Nobody is waiting.</p>
              ) : (
                <ol className="resv-wait" data-testid="waitlist">
                  {day.waitlist.map((w) => {
                    const mins = Math.max(0, Math.floor((now - Date.parse(w.joinedAt)) / 60_000));
                    return (
                      <li key={w.id}>
                        <div>
                          <strong>{w.guestName}</strong> ({w.partySize})
                          <small className="resv-sub">
                            {' '}
                            waiting {mins} min{w.quotedMinutes !== null ? ` of ${w.quotedMinutes}` : ''}
                          </small>
                        </div>
                        <div className="resv-wait-actions">
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => void act(() => dfApi('post', `/waitlist/${w.id}/status`, tenantId, { status: 'SEATED' }))}>
                            Seated
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => void act(() => dfApi('post', `/waitlist/${w.id}/status`, tenantId, { status: 'LEFT' }))}>
                            Left
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>
          </div>
        </>
      )}
      {draft && <BookingDrawer key={draft.id ?? 'new'} draft={draft} tables={tables} currency={currency} onSave={saveDraft} onClose={() => setDraft(null)} />}
      {editingRules && settings && (
        <SettingsDrawer
          settings={settings}
          onClose={() => setEditingRules(false)}
          onSave={async (body) => {
            try {
              setSettings(await dfApi<Settings>('put', `/branches/${branchId}/reservation-settings`, tenantId, body));
              setEditingRules(false);
              return null;
            } catch (e) {
              return message(e);
            }
          }}
        />
      )}
    </>
  );
}

/** Phase 2, reservations: the day's bookings, the waiting list and the branch's booking rules. */
export const ReservationsPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const { role } = useWorkspace();
  return (
    <div className="ui-page">
      <PageHeader title="Reservations" description="Table bookings and the waiting list for the branch chosen at the top. Tills show upcoming bookings on their Tables view." />
      <FeatureGate feature="reservations.basic" name="Reservations">
        {tenantId && branchId && <Day key={`${tenantId}${branchId}`} tenantId={tenantId} branchId={branchId} currency={currency} canManage={role === 'OWNER' || role === 'MANAGER' || role === 'ADMIN'} />}
      </FeatureGate>
    </div>
  );
};
