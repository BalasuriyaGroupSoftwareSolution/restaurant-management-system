import { useCallback, useEffect, useState } from 'react';
import { Bike, MapPin, Plus, UserRound } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, RowMenu, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import './Delivery.scss';

type Status = 'WAITING' | 'ASSIGNED' | 'PICKED_UP' | 'DELIVERED' | 'FAILED';
interface Job {
  id: string;
  receiptNo: string;
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  feeMinor: number;
  collectMinor: number;
  collectedMinor: number | null;
  driverId: string | null;
  driverName: string | null;
  status: Status;
  failReason: string | null;
  online: boolean;
  createdAt: string;
  pickedUpAt: string | null;
  finishedAt: string | null;
}
interface Zone {
  id: string;
  name: string;
  areas: string | null;
  feeMinor: number;
  minOrderMinor: number;
  active: boolean;
}
interface Driver {
  id: string;
  name: string;
  phone: string | null;
  branchId: string | null;
  active: boolean;
}
interface Report {
  delivered: number;
  failed: number;
  feesMinor: number;
  collectedMinor: number;
  shortMinor: number;
  averageMinutes: number | null;
  byDriver: { driverId: string | null; name: string; delivered: number; failed: number; collectedMinor: number; shortMinor: number; averageMinutes: number | null }[];
}

type Tab = 'board' | 'zones' | 'drivers' | 'report';
type Money = (minor: number) => string;
type Props = { tenantId: string; branchId: string; money: Money; onError: (e: string) => void };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const toMinor = (v: string) => {
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
const COLUMNS: { status: Status; title: string }[] = [
  { status: 'WAITING', title: 'Waiting for a driver' },
  { status: 'ASSIGNED', title: 'Driver assigned' },
  { status: 'PICKED_UP', title: 'On the way' },
  { status: 'DELIVERED', title: 'Delivered' },
];
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

function BoardPanel({ tenantId, branchId, money, onError }: Props) {
  const [date, setDate] = useState(dayKey());
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [form, setForm] = useState<{ receiptNo: string; zoneId: string; address: string; paid: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    dfApi<{ jobs: Job[] }>('get', `/branches/${branchId}/delivery-jobs?date=${date}`, tenantId)
      .then((r) => setJobs(r.jobs))
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, date, onError]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    dfApi<Driver[]>('get', '/drivers', tenantId)
      .then((r) => setDrivers(r.filter((d) => d.active && (!d.branchId || d.branchId === branchId))))
      .catch((e: unknown) => onError(errText(e)));
    dfApi<Zone[]>('get', `/branches/${branchId}/delivery-zones`, tenantId)
      .then((r) => setZones(r.filter((z) => z.active)))
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);

  const move = async (j: Job, status: Status, extra: { driverId?: string; collectedMinor?: number; reason?: string } = {}) => {
    try {
      await dfApi('post', `/delivery-jobs/${j.id}/status`, tenantId, { status, ...extra });
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const assign = (j: Job, driverId: string) => driverId && void move(j, 'ASSIGNED', { driverId });
  const delivered = (j: Job) => {
    const v = window.prompt(`Cash the driver brought back for ${j.receiptNo}`, formatMinor(j.collectMinor, 2).replace(/,/g, ''));
    if (v === null) return;
    const collected = toMinor(v);
    if (collected === null) return onError('That is not an amount');
    void move(j, 'DELIVERED', { collectedMinor: collected });
  };
  const failed = (j: Job) => {
    const reason = window.prompt('What went wrong? For example: customer not answering');
    if (!reason?.trim()) return;
    void move(j, 'FAILED', { reason });
  };
  const create = async () => {
    if (!form) return;
    setProblem(null);
    try {
      await dfApi('post', `/branches/${branchId}/delivery-jobs`, tenantId, { receiptNo: form.receiptNo.trim(), zoneId: form.zoneId || null, address: form.address.trim() || null, paid: form.paid });
      setForm(null);
      load();
    } catch (e) {
      setProblem(errText(e));
    }
  };

  const open = jobs?.filter((j) => j.status !== 'DELIVERED' && j.status !== 'FAILED') ?? [];
  return (
    <>
      <StatGrid>
        <StatCard label="Out now" value={String(jobs?.filter((j) => j.status === 'PICKED_UP').length ?? 0)} />
        <StatCard label="Waiting" value={String(open.filter((j) => j.status !== 'PICKED_UP').length)} />
        <StatCard label="Cash to come back" value={money(open.reduce((s, j) => s + j.collectMinor, 0))} hint="On orders not delivered yet" />
      </StatGrid>
      <Panel
        title="Delivery board"
        description="Online delivery orders land here when a till takes them. Phone orders are added by their receipt number."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ receiptNo: '', zoneId: zones[0]?.id ?? '', address: '', paid: false })}>
            <Plus size={14} /> Add from a receipt
          </button>
        }
      >
        <Toolbar>
          <input type="date" aria-label="Day" value={date} max={dayKey()} onChange={(e) => setDate(e.target.value)} />
        </Toolbar>
        <div className="delivery-board" data-testid="delivery-board">
          {COLUMNS.map((c) => {
            const list = jobs?.filter((j) => j.status === c.status || (c.status === 'DELIVERED' && j.status === 'FAILED')) ?? [];
            return (
              <section key={c.status} className="delivery-col">
                <h3>
                  {c.title} <span className="muted">{list.length}</span>
                </h3>
                {list.map((j) => (
                  <article key={j.id} className="delivery-card">
                    <div className="delivery-card-head">
                      <strong>{j.receiptNo}</strong>
                      <span className="muted">{time(j.createdAt)}</span>
                    </div>
                    {(j.online || j.status === 'FAILED') && (
                      <div>
                        {j.online && <Badge tone="info">Online order</Badge>} {j.status === 'FAILED' && <Badge tone="danger">Could not deliver</Badge>}
                      </div>
                    )}
                    {j.customerName && (
                      <div>
                        {j.customerName} <span className="muted">{j.customerPhone}</span>
                      </div>
                    )}
                    {j.address && <div className="muted">{j.address}</div>}
                    <div>
                      Collect <strong>{money(j.collectMinor)}</strong>
                      {j.feeMinor > 0 && <span className="muted"> (fee {money(j.feeMinor)})</span>}
                    </div>
                    {j.status === 'DELIVERED' && j.collectedMinor !== null && j.collectedMinor < j.collectMinor && <div className="delivery-danger">Short {money(j.collectMinor - j.collectedMinor)}</div>}
                    {j.failReason && <div className="muted">{j.failReason}</div>}
                    {(j.status === 'WAITING' || j.status === 'ASSIGNED') && (
                      <select aria-label={`Driver for ${j.receiptNo}`} value={j.driverId ?? ''} onChange={(e) => assign(j, e.target.value)}>
                        <option value="">{j.driverName ? j.driverName : 'Choose a driver…'}</option>
                        {drivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {j.driverName && j.status !== 'WAITING' && j.status !== 'ASSIGNED' && <div className="muted">Driver: {j.driverName}</div>}
                    <div className="delivery-card-actions">
                      {j.status === 'ASSIGNED' && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void move(j, 'PICKED_UP')}>
                          Left the shop
                        </button>
                      )}
                      {j.status === 'PICKED_UP' && (
                        <button type="button" className="btn btn-success btn-sm" onClick={() => delivered(j)}>
                          Delivered
                        </button>
                      )}
                      {j.status !== 'DELIVERED' && j.status !== 'FAILED' && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => failed(j)}>
                          Could not deliver
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      </Panel>
      <Drawer
        open={!!form}
        title="Add a delivery"
        description="For a delivery order rung up on the till (phone orders). The customer and amount come from the receipt."
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.receiptNo.trim()} onClick={() => void create()}>
            Add
          </button>
        }
      >
        {form && (
          <>
            {problem && <p className="delivery-danger">{problem}</p>}
            <Field label="Receipt number">
              <input value={form.receiptNo} maxLength={32} onChange={(e) => setForm({ ...form, receiptNo: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Area">
                <select value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })}>
                  <option value="">No area</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({money(z.feeMinor)})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Already paid?">
                <select value={form.paid ? 'yes' : 'no'} onChange={(e) => setForm({ ...form, paid: e.target.value === 'yes' })}>
                  <option value="no">No, the driver collects</option>
                  <option value="yes">Yes, nothing to collect</option>
                </select>
              </Field>
            </FieldRow>
            <Field label="Address" wide hint="Leave empty to use the one on the order.">
              <input value={form.address} maxLength={300} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </>
  );
}

function ZonesPanel({ tenantId, branchId, money, onError }: Props) {
  const [rows, setRows] = useState<Zone[] | null>(null);
  const [form, setForm] = useState<{ id: string | null; name: string; areas: string; fee: string; min: string; active: boolean } | null>(null);
  const load = useCallback(() => {
    dfApi<Zone[]>('get', `/branches/${branchId}/delivery-zones`, tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, onError]);
  useEffect(load, [load]);
  const fee = form ? toMinor(form.fee) : null;
  const min = form ? toMinor(form.min || '0') : null;
  const save = async () => {
    if (!form || fee === null || min === null) return;
    const body = { name: form.name.trim(), areas: form.areas.trim() || null, feeMinor: fee, minOrderMinor: min, active: form.active };
    try {
      if (form.id) await dfApi('put', `/branches/${branchId}/delivery-zones/${form.id}`, tenantId, body);
      else await dfApi('post', `/branches/${branchId}/delivery-zones`, tenantId, body);
      setForm(null);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel
      title="Delivery areas"
      description="Customers pick an area on the online store. Each area has its own fee and smallest order."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ id: null, name: '', areas: '', fee: '', min: '0', active: true })}>
          <Plus size={14} /> Area
        </button>
      }
      flush
    >
      {rows && rows.length === 0 ? (
        <EmptyState icon={MapPin} title="No delivery areas yet" text="Add at least one area to take delivery orders online." />
      ) : (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Area</th>
              <th className="num">Fee</th>
              <th className="num">Smallest order</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows?.map((z) => (
              <tr key={z.id} className={z.active ? undefined : 'muted'}>
                <td>
                  <strong>{z.name}</strong> {!z.active && <Badge>Off</Badge>}
                  {z.areas && <div className="muted">{z.areas}</div>}
                </td>
                <td className="num">{money(z.feeMinor)}</td>
                <td className="num">{money(z.minOrderMinor)}</td>
                <td className="num">
                  <RowMenu
                    items={[
                      {
                        label: 'Edit',
                        onClick: () => setForm({ id: z.id, name: z.name, areas: z.areas ?? '', fee: formatMinor(z.feeMinor, 2).replace(/,/g, ''), min: formatMinor(z.minOrderMinor, 2).replace(/,/g, ''), active: z.active }),
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title={form?.id ? 'Edit area' : 'New delivery area'}
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.name.trim() || fee === null || min === null} onClick={() => void save()}>
            Save
          </button>
        }
      >
        {form && (
          <>
            <Field label="Name">
              <input value={form.name} maxLength={60} placeholder="For example: Within 3 km" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Places in this area" hint="Shown to customers, so they can pick the right one." wide>
              <input value={form.areas} maxLength={300} placeholder="Nugegoda, Kirulapone, Wellawatte" onChange={(e) => setForm({ ...form, areas: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Delivery fee">
                <input inputMode="decimal" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
              </Field>
              <Field label="Smallest order">
                <input inputMode="decimal" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
              </Field>
              <Field label="In use">
                <select value={form.active ? 'yes' : 'no'} onChange={(e) => setForm({ ...form, active: e.target.value === 'yes' })}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

function DriversPanel({ tenantId, branchId, onError }: Omit<Props, 'money'>) {
  const [rows, setRows] = useState<Driver[] | null>(null);
  const [form, setForm] = useState<{ id: string | null; name: string; phone: string; thisBranch: boolean; active: boolean } | null>(null);
  const load = useCallback(() => {
    dfApi<Driver[]>('get', '/drivers', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  const save = async () => {
    if (!form) return;
    const body = { name: form.name.trim(), phone: form.phone.trim() || null, branchId: form.thisBranch ? branchId : null, active: form.active };
    try {
      if (form.id) await dfApi('put', `/drivers/${form.id}`, tenantId, body);
      else await dfApi('post', '/drivers', tenantId, body);
      setForm(null);
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  return (
    <Panel
      title="Drivers"
      description="Your own riders. A driver can work for one branch or all of them."
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ id: null, name: '', phone: '', thisBranch: true, active: true })}>
          <Plus size={14} /> Driver
        </button>
      }
      flush
    >
      {rows && rows.length === 0 ? (
        <EmptyState icon={UserRound} title="No drivers yet" />
      ) : (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>Works for</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows?.map((d) => (
              <tr key={d.id} className={d.active ? undefined : 'muted'}>
                <td>
                  <strong>{d.name}</strong> {!d.active && <Badge>Off</Badge>}
                </td>
                <td>{d.phone}</td>
                <td>{d.branchId ? (d.branchId === branchId ? 'This branch' : 'Another branch') : 'All branches'}</td>
                <td className="num">
                  <RowMenu items={[{ label: 'Edit', onClick: () => setForm({ id: d.id, name: d.name, phone: d.phone ?? '', thisBranch: !!d.branchId, active: d.active }) }]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={!!form}
        title={form?.id ? 'Edit driver' : 'New driver'}
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.name.trim()} onClick={() => void save()}>
            Save
          </button>
        }
      >
        {form && (
          <>
            <FieldRow>
              <Field label="Name">
                <input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input value={form.phone} maxLength={30} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Works for">
                <select value={form.thisBranch ? 'this' : 'all'} onChange={(e) => setForm({ ...form, thisBranch: e.target.value === 'this' })}>
                  <option value="this">This branch</option>
                  <option value="all">All branches</option>
                </select>
              </Field>
              <Field label="Working">
                <select value={form.active ? 'yes' : 'no'} onChange={(e) => setForm({ ...form, active: e.target.value === 'yes' })}>
                  <option value="yes">Yes</option>
                  <option value="no">No longer</option>
                </select>
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>
    </Panel>
  );
}

function ReportPanel({ tenantId, branchId, money, onError }: Props) {
  const [days, setDays] = useState<'7' | '30'>('7');
  const [r, setR] = useState<Report | null>(null);
  useEffect(() => {
    dfApi<Report>('get', `/reports/delivery?from=${dayKey(Number(days) - 1)}&to=${dayKey()}&branchId=${branchId}`, tenantId)
      .then(setR)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, days, onError]);
  return (
    <>
      <StatGrid>
        <StatCard label="Delivered" value={String(r?.delivered ?? 0)} hint={r?.failed ? `${r.failed} could not be delivered` : undefined} />
        <StatCard label="Delivery fees" value={money(r?.feesMinor ?? 0)} />
        <StatCard label="Cash brought back" value={money(r?.collectedMinor ?? 0)} hint={r?.shortMinor ? `Short ${money(r.shortMinor)}` : 'Nothing short'} />
        <StatCard label="Average trip" value={r?.averageMinutes != null ? `${r.averageMinutes} min` : '–'} hint="Left the shop to delivered" />
      </StatGrid>
      <Panel title="By driver" flush>
        <Toolbar>
          <Tabs<'7' | '30'>
            items={[
              { id: '7', label: '7 days' },
              { id: '30', label: '30 days' },
            ]}
            value={days}
            onChange={setDays}
          />
        </Toolbar>
        {r && r.byDriver.length === 0 ? (
          <EmptyState icon={Bike} title="No deliveries in this time" />
        ) : (
          <table className="ui-table" data-testid="delivery-report">
            <thead>
              <tr>
                <th>Driver</th>
                <th className="num">Delivered</th>
                <th className="num">Failed</th>
                <th className="num">Cash brought back</th>
                <th className="num">Short</th>
                <th className="num">Average trip</th>
              </tr>
            </thead>
            <tbody>
              {r?.byDriver.map((d) => (
                <tr key={d.driverId ?? '-'}>
                  <td>
                    <strong>{d.name}</strong>
                  </td>
                  <td className="num">{d.delivered}</td>
                  <td className="num">{d.failed}</td>
                  <td className="num">{money(d.collectedMinor)}</td>
                  <td className="num">{d.shortMinor ? <span className="delivery-danger">{money(d.shortMinor)}</span> : '–'}</td>
                  <td className="num">{d.averageMinutes != null ? `${d.averageMinutes} min` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

/** Phase 6: your own delivery riders, areas and fees, the live board and the driver cash report. */
export const DeliveryPage = () => {
  const { tenantId, branchId, currency } = useTenantBranch();
  const [tab, setTab] = useState<Tab>('board');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  const money = useCallback((minor: number) => `${currency} ${formatMinor(minor, 2)}`, [currency]);
  return (
    <div className="ui-page">
      <PageHeader title="Delivery" description="Deliveries by your own drivers: who has which order, the cash they bring back, and your delivery areas." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Tabs<Tab>
        items={[
          { id: 'board', label: 'Board' },
          { id: 'zones', label: 'Areas and fees' },
          { id: 'drivers', label: 'Drivers' },
          { id: 'report', label: 'Driver report' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tenantId && (
        <FeatureGate feature="delivery.basic" name="Delivery">
          {!branchId ? (
            <EmptyState icon={Bike} title="Choose a branch" text="Deliveries belong to a branch: pick one in the top bar." />
          ) : (
            <>
              {tab === 'board' && <BoardPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
              {tab === 'zones' && <ZonesPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
              {tab === 'drivers' && <DriversPanel tenantId={tenantId} branchId={branchId} onError={onError} />}
              {tab === 'report' && <ReportPanel tenantId={tenantId} branchId={branchId} money={money} onError={onError} />}
            </>
          )}
        </FeatureGate>
      )}
    </div>
  );
};
