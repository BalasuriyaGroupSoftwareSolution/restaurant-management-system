import { useCallback, useEffect, useState } from 'react';
import { AlarmClock, ChefHat, Copy, Monitor, Pencil, Plus, Timer, XCircle } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Bars, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import { WEBSITE_URL } from '../../../constants';

interface Station {
  id: string;
  code: string;
  name: string;
  targetMinutes: number;
  branchIds: string[];
  sortOrder: number;
}

interface StationFigures {
  station: string;
  name: string;
  targetMinutes: number;
  tickets: number;
  cancelled: number;
  timed: number;
  avgPrepSeconds: number | null;
  medianPrepSeconds: number | null;
  late: number;
  lateBp: number;
  byHour: { hour: number; tickets: number; late: number }[];
}

interface KitchenReport {
  totals: { tickets: number; timed: number; late: number; cancelled: number; lateBp: number };
  stations: StationFigures[];
}

const mins = (s: number | null) => (s === null ? '–' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const pct = (bp: number) => `${Math.round(bp / 100)}%`;

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Kitchen stations: the codes on menu items, with a name and a target time for the kitchen screen and the report. */
function StationsPanel({ tenantId, branches, onError }: { tenantId: string; branches: { id: string; name: string }[]; onError: (e: string) => void }) {
  const [rows, setRows] = useState<Station[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; code: string; name: string; target: string; branchIds: string[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    dfApi<Station[]>('get', '/kitchen-stations', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setProblem(null);
    try {
      const body = { code: editing.code, name: editing.name, targetMinutes: Number(editing.target) || 15, branchIds: editing.branchIds };
      if (editing.id) await dfApi('patch', `/kitchen-stations/${editing.id}`, tenantId, body);
      else await dfApi('post', '/kitchen-stations', tenantId, body);
      setEditing(null);
      load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const archive = async (s: Station) => {
    if (!window.confirm(`Remove the ${s.name} station? Items keep the code ${s.code}; tills show the code instead of the name.`)) return;
    try {
      await dfApi('delete', `/kitchen-stations/${s.id}`, tenantId);
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Panel
      title="Stations"
      description="A station is the code on menu items (Menu, kitchen station), e.g. GRILL or BAR. Give it a name and a target time: kitchen screens turn a ticket amber at two thirds of it and red when it is late. Tills get changes at their next check-in."
      actions={
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing({ id: null, code: '', name: '', target: '15', branchIds: [] })}>
          <Plus size={16} />
          Add station
        </button>
      }
      flush
    >
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState icon={ChefHat} title="No stations yet" text="Tickets still go to the codes on your menu items, shown as the code with a 20 minute limit." />
      ) : (
        <table className="ui-table" data-testid="kitchen-stations">
          <thead>
            <tr>
              <th>Station</th>
              <th>Code</th>
              <th className="num">Target</th>
              <th>Branches</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                </td>
                <td>
                  <code>{s.code}</code>
                </td>
                <td className="num">{s.targetMinutes} min</td>
                <td>{s.branchIds.length ? s.branchIds.map((b) => branches.find((x) => x.id === b)?.name ?? b).join(', ') : 'All'}</td>
                <td className="num">
                  <RowMenu
                    items={[
                      { label: 'Edit', icon: Pencil, onClick: () => setEditing({ id: s.id, code: s.code, name: s.name, target: String(s.targetMinutes), branchIds: s.branchIds }) },
                      { label: 'Remove', danger: true, onClick: () => void archive(s) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!editing}
        title={editing?.id ? 'Edit station' : 'New station'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !editing?.code.trim() || !editing?.name.trim()} onClick={() => void save()}>
              Save station
            </button>
          </>
        }
      >
        {editing && (
          <>
            <ErrorBanner error={problem} onClose={() => setProblem(null)} />
            <FieldRow>
              <Field label="Code" hint="As on menu items, e.g. GRILL.">
                <input aria-label="Station code" maxLength={40} value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Name">
                <input aria-label="Station name" maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Target time (minutes)" hint="From the ticket being sent to the kitchen to it being ready.">
              <input aria-label="Target minutes" inputMode="numeric" value={editing.target} onChange={(e) => setEditing({ ...editing, target: e.target.value.replace(/\D/g, '') })} />
            </Field>
            {branches.length > 1 && (
              <Field label="Branches" hint="None ticked = every branch.">
                <div className="cust-days">
                  {branches.map((b) => (
                    <label key={b.id} className="cust-check">
                      <input type="checkbox" checked={editing.branchIds.includes(b.id)} onChange={() => setEditing({ ...editing, branchIds: toggle(editing.branchIds, b.id) })} />
                      {b.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
          </>
        )}
      </Drawer>
    </Panel>
  );
}

/** Kitchen performance from the tickets in synced orders. */
function PerformancePanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [report, setReport] = useState<KitchenReport | null>(null);
  useEffect(() => {
    let live = true;
    const from = dayKey(Number(days) - 1);
    dfApi<KitchenReport>('get', `/reports/kitchen?from=${from}&to=${dayKey()}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => live && setReport(r))
      .catch((e: unknown) => live && onError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, days, onError]);

  return (
    <>
      <Panel flush>
        <Toolbar>
          <Tabs<'1' | '7' | '30'>
            items={[
              { id: '1', label: 'Today' },
              { id: '7', label: 'Last 7 days' },
              { id: '30', label: 'Last 30 days' },
            ]}
            value={days}
            onChange={setDays}
          />
        </Toolbar>
      </Panel>
      {report && (
        <>
          <StatGrid>
            <StatCard label="Tickets" value={report.totals.tickets} hint={`${report.totals.timed} with a ready time`} icon={ChefHat} />
            <StatCard label="Late" value={report.totals.late} hint={`${pct(report.totals.lateBp)} of timed tickets`} icon={AlarmClock} tone={report.totals.lateBp > 2000 ? 'warning' : 'success'} />
            <StatCard label="Cancelled after sending" value={report.totals.cancelled} icon={XCircle} tone="info" />
          </StatGrid>
          <Panel title="By station" description="Prep time is from the ticket reaching the kitchen to it being marked ready." flush>
            {report.stations.length === 0 ? (
              <EmptyState icon={Timer} title="No kitchen tickets yet" text="Tickets appear once tills send orders to the kitchen and sync them." />
            ) : (
              <table className="ui-table" data-testid="kitchen-report">
                <thead>
                  <tr>
                    <th>Station</th>
                    <th className="num">Tickets</th>
                    <th className="num">Average</th>
                    <th className="num">Median</th>
                    <th className="num">Target</th>
                    <th className="num">Late</th>
                    <th className="num">Cancelled</th>
                  </tr>
                </thead>
                <tbody>
                  {report.stations.map((s) => (
                    <tr key={s.station}>
                      <td>
                        <strong>{s.name}</strong>
                      </td>
                      <td className="num">{s.tickets}</td>
                      <td className="num">{mins(s.avgPrepSeconds)}</td>
                      <td className="num">{mins(s.medianPrepSeconds)}</td>
                      <td className="num">{s.targetMinutes} min</td>
                      <td className="num">
                        {s.late} ({pct(s.lateBp)})
                      </td>
                      <td className="num">{s.cancelled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          {report.stations[0] && (
            <Panel title={`Busy hours: ${report.stations[0].name}`}>
              <Bars items={report.stations[0].byHour.map((h) => ({ key: String(h.hour), label: `${String(h.hour).padStart(2, '0')}:00`, value: h.tickets, title: `${h.tickets} tickets, ${h.late} late` }))} />
            </Panel>
          )}
        </>
      )}
    </>
  );
}

interface CloudScreens {
  screens: { id: string; name: string; createdAt: string; lastSeenAt: string | null }[];
  sendingTills: number;
}

/** Kitchen screens that read tickets through DineFlow Cloud: the backup when the shop Wi-Fi or hub till is down. */
function ScreensPanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const [data, setData] = useState<CloudScreens | null>(null);
  const [name, setName] = useState('');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const load = useCallback(() => {
    dfApi<CloudScreens>('get', `/branches/${branchId}/kitchen-screens`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);
  const add = async () => {
    try {
      const r = await dfApi<{ name: string; token: string }>('post', `/branches/${branchId}/kitchen-screens`, tenantId, { name });
      setLink({ name: r.name, url: `${WEBSITE_URL.replace(/\/$/, '')}/kitchen-screen#t=${r.token}` });
      setName('');
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async (id: string, label: string) => {
    if (!window.confirm(`Disconnect ${label}? It stops showing tickets at once.`)) return;
    try {
      await dfApi('delete', `/kitchen-screens/${id}`, tenantId);
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Panel
      title="Screens through DineFlow Cloud"
      description={
        <>
          A backup for kitchen screens when the shop Wi-Fi or the hub till is down but the internet works. On each till, turn on Also send tickets through DineFlow Cloud (Settings, Kitchen screens on Wi-Fi).{' '}
          {data && <strong>{data.sendingTills === 1 ? '1 till is sending now.' : `${data.sendingTills} tills are sending now.`}</strong>}
        </>
      }
      flush
    >
      <Toolbar>
        <input aria-label="Screen name" placeholder="Screen name, e.g. Grill" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void add()}>
          <Plus size={16} /> Add screen
        </button>
      </Toolbar>
      {link && (
        <Notice tone="success" onClose={() => setLink(null)}>
          <span data-testid="kds-link">
            Open this link once on {link.name}. It is shown only now, and works until you disconnect the screen.{' '}
            <code style={{ wordBreak: 'break-all' }}>{link.url}</code>{' '}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void navigator.clipboard?.writeText(link.url)}>
              <Copy size={14} /> Copy
            </button>
          </span>
        </Notice>
      )}
      {data && data.screens.length === 0 ? (
        <EmptyState icon={Monitor} title="No cloud screens yet" />
      ) : (
        <table className="ui-table" data-testid="kds-screens">
          <tbody>
            {data?.screens.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                </td>
                <td>{s.lastSeenAt ? `Last seen ${new Date(s.lastSeenAt).toLocaleString()}` : 'Not opened yet'}</td>
                <td className="num">
                  <RowMenu items={[{ label: 'Disconnect', danger: true, onClick: () => void remove(s.id, s.name) }]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/** Phase 2, KDS: kitchen stations and kitchen performance. */
export const KitchenPage = () => {
  const { tenantId, branches, branchId } = useTenantBranch();
  const [tab, setTab] = useState<'stations' | 'performance' | 'screens'>('stations');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  return (
    <div className="ui-page">
      <PageHeader title="Kitchen" description="Kitchen stations for the kitchen screens, and how fast the kitchen works." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<'stations' | 'performance' | 'screens'>
        items={[
          { id: 'stations', label: 'Stations' },
          { id: 'performance', label: 'Performance' },
          { id: 'screens', label: 'Screens' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId && tab === 'stations' && (
        <FeatureGate feature="kds.basic" name="Kitchen display">
          <StationsPanel tenantId={tenantId} branches={branches} onError={onError} />
        </FeatureGate>
      )}
      {tenantId && tab === 'screens' && (
        <FeatureGate feature="kds.basic" name="Kitchen display">
          {branchId ? <ScreensPanel tenantId={tenantId} branchId={branchId} onError={onError} /> : <EmptyState icon={Monitor} title="Choose a branch" text="Screens belong to a branch: pick one in the top bar." />}
        </FeatureGate>
      )}
      {tenantId && tab === 'performance' && (
        <FeatureGate feature="kds.analytics" name="Kitchen performance">
          <PerformancePanel tenantId={tenantId} branchId={branchId} onError={onError} />
        </FeatureGate>
      )}
    </div>
  );
};
