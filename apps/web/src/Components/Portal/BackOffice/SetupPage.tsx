import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building, CheckCircle2, Circle, Landmark, Plus, Store } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { OrderChannel } from '@dineflow/shared-types';
import { CHANNEL_TEXT } from './reports.types';
import type { Branch, Membership } from '../Menu/menu.types';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel } from '../UI/ui';
import './BackOffice.scss';

interface TaxProfile {
  id: string;
  legalName: string;
  tin: string | null;
  vatRegistered: boolean;
}

type Open = null | 'restaurant' | 'profile' | 'branch' | 'service';

const CHANNELS: OrderChannel[] = ['DINE_IN', 'TAKEAWAY', 'DELIVERY'];
const MAX_SERVICE_PERCENT = 30;

/** "10% on dine in", or "None". */
function serviceText(b: Branch): string {
  if (!b.serviceChargeBp || b.serviceChargeChannels.length === 0) return 'None';
  return `${b.serviceChargeBp / 100}% on ${b.serviceChargeChannels.map((c) => CHANNEL_TEXT[c]!.toLowerCase()).join(', ')}`;
}

/**
 * Restaurant setup, in the order it has to be done: the restaurant, its tax
 * details, a branch, then staff (Staff & PINs page), the menu and a till.
 * Everything here uses the Stage 2 API; this page only gives it screens.
 */
export const SetupPage = () => {
  const ws = useWorkspace();
  const { tenantId, memberships } = ws;
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<TaxProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [staffWithPin, setStaffWithPin] = useState(0);
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<Open>(null);

  // Forms.
  const [restaurant, setRestaurant] = useState({ name: '', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' });
  const [profile, setProfile] = useState({ legalName: '', registeredAddress: '', tin: '', vatRegistered: false, vatNumber: '' });
  const [branch, setBranch] = useState({ name: '', code: '', address: '', taxProfileId: '' });

  const [service, setService] = useState<{ branch: Branch; percent: string; channels: OrderChannel[] } | null>(null);

  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    Promise.all([
      dfApi<TaxProfile[]>('get', '/tax-profiles', tenantId),
      dfApi<Branch[]>('get', '/branches', tenantId),
      dfApi<{ pinUpdatedAt: string | null }[]>('get', '/staff', tenantId),
    ])
      .then(([p, b, s]) => {
        if (!live) return;
        setProfiles(p);
        setBranches(b);
        setStaffWithPin(s.filter((x) => x.pinUpdatedAt).length);
        setBranch((f) => ({ ...f, taxProfileId: f.taxProfileId || (p[0]?.id ?? '') }));
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, tick]);

  /** Runs a change; on success shows the message, closes the form and reloads. */
  const run = async (work: () => Promise<string>) => {
    try {
      setDone(await work());
      setError(null);
      setOpen(null);
      reload();
      ws.reload();
    } catch (e) {
      setDone(null);
      fail(e);
    }
  };

  const createRestaurant = () =>
    run(async () => {
      const m = await dfApi<Membership>('post', '/tenants', null, restaurant);
      ws.setTenantId(m.tenant.id);
      setRestaurant((r) => ({ ...r, name: '' }));
      return `Restaurant "${m.tenant.name}" created. You are its owner.`;
    });

  const createProfile = () =>
    run(async () => {
      await dfApi('post', '/tax-profiles', tenantId, {
        legalName: profile.legalName,
        registeredAddress: profile.registeredAddress,
        tin: profile.tin.trim() || null,
        vatRegistered: profile.vatRegistered,
        vatNumber: profile.vatRegistered ? profile.vatNumber.trim() || null : null,
      });
      setProfile({ legalName: '', registeredAddress: '', tin: '', vatRegistered: false, vatNumber: '' });
      return 'Tax details saved.';
    });

  const createBranch = () =>
    run(async () => {
      await dfApi('post', '/branches', tenantId, branch);
      setBranch({ name: '', code: '', address: '', taxProfileId: branch.taxProfileId });
      return `Branch ${branch.code.toUpperCase()} added.`;
    });

  const servicePercent = Number(service?.percent.trim() || NaN);
  const serviceBp = Math.round(servicePercent * 100);
  const serviceOk = servicePercent >= 0 && servicePercent <= MAX_SERVICE_PERCENT && Math.abs(serviceBp - servicePercent * 100) < 1e-6;
  const saveService = () =>
    run(async () => {
      const { branch: b, channels } = service!;
      await dfApi('patch', `/branches/${b.id}`, tenantId, { serviceChargeBp: serviceBp, serviceChargeChannels: channels });
      return serviceBp > 0 && channels.length > 0 ? `${b.name} now adds a ${serviceBp / 100}% service charge. Tills that are online use it within a minute, for new orders.` : `${b.name} has no service charge.`;
    });

  const current = memberships.find((m) => m.tenant.id === tenantId);
  const steps = [
    { label: 'Create the restaurant', ok: memberships.length > 0, action: () => setOpen('restaurant') },
    { label: 'Add the tax details', ok: profiles.length > 0, action: () => setOpen('profile') },
    { label: 'Add a branch', ok: branches.length > 0, action: () => setOpen('branch') },
    { label: 'Add staff with PINs', ok: staffWithPin > 0, to: PORTAL_ROUTES.STAFF },
    { label: 'Add the menu', ok: false, to: PORTAL_ROUTES.MENU },
    { label: 'Pair a till', ok: false, to: PORTAL_ROUTES.TILLS },
  ];

  return (
    <div className="ui-page">
      <PageHeader
        title="Restaurant setup"
        description="Your restaurant, the company that issues its receipts and invoices, and its branches."
        actions={
          <button type="button" className="btn btn-outline" onClick={() => setOpen('restaurant')}>
            <Plus size={18} />
            {memberships.length > 0 ? 'Add another restaurant' : 'Create restaurant'}
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}

      {!ws.loading && memberships.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Store}
            title="Create your restaurant"
            text="Start here. You become its owner and can then add tax details, branches, staff, the menu and tills."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setOpen('restaurant')}>
                Create restaurant
              </button>
            }
          />
        </Panel>
      ) : (
        <div className="setup-layout">
          <Panel title="Getting started" description="Do these in order.">
            <ol className="setup-steps">
              {steps.map((s, i) => (
                <li key={s.label} className={s.ok ? 'ok' : ''}>
                  {s.ok ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  <span>
                    {i + 1}. {s.label}
                  </span>
                  {!s.ok &&
                    (s.to ? (
                      <Link to={`/${s.to}`} className="btn btn-outline btn-sm">
                        Open
                      </Link>
                    ) : (
                      <button type="button" className="btn btn-outline btn-sm" onClick={s.action}>
                        Add
                      </button>
                    ))}
                </li>
              ))}
            </ol>
          </Panel>

          <div className="setup-main">
            <Panel title="Restaurant">
              <div className="setup-restaurant">
                <span className="ui-stat-icon ui-badge-gold">
                  <Store size={20} />
                </span>
                <div>
                  <strong>{current?.tenant.name}</strong>
                  <span className="ui-sub">
                    Currency {current?.tenant.currencyCode} · Your role: {current?.role}
                  </span>
                </div>
              </div>
            </Panel>

            <Panel
              title="Tax details"
              description="The company that issues receipts and invoices."
              actions={
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen('profile')}>
                  <Plus size={16} />
                  Add tax details
                </button>
              }
              flush
            >
              {profiles.length === 0 ? (
                <EmptyState icon={Landmark} title="No tax details yet" text="Add the company's legal name, address and TIN. Branches need them." />
              ) : (
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>TIN</th>
                      <th>VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profiles.map((p) => (
                      <tr key={p.id}>
                        <td className="strong">{p.legalName}</td>
                        <td>{p.tin ?? <span className="muted">Not given</span>}</td>
                        <td>{p.vatRegistered ? <Badge tone="success">VAT registered</Badge> : <Badge>Not VAT registered</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel
              title="Branches"
              description="Each branch has its own tills, stock and invoice numbers."
              actions={
                <button type="button" className="btn btn-outline btn-sm" disabled={profiles.length === 0} onClick={() => setOpen('branch')}>
                  <Plus size={16} />
                  Add branch
                </button>
              }
              flush
            >
              {branches.length === 0 ? (
                <EmptyState icon={Building} title="No branches yet" text={profiles.length === 0 ? 'Add the tax details first.' : 'Add your first shop.'} />
              ) : (
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Branch</th>
                      <th>Service charge</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {branches.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <Badge>{b.code}</Badge>
                        </td>
                        <td className="strong">{b.name}</td>
                        <td>{serviceText(b)}</td>
                        <td className="num">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            aria-label={`Service charge for ${b.name}`}
                            onClick={() => {
                              setService({ branch: b, percent: String(b.serviceChargeBp / 100), channels: b.serviceChargeChannels });
                              setOpen('service');
                            }}
                          >
                            Change
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
        </div>
      )}

      <Drawer
        open={open === 'restaurant'}
        title={memberships.length > 0 ? 'Add another restaurant' : 'Create restaurant'}
        description="You become its owner."
        onClose={() => setOpen(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={restaurant.name.trim().length < 2} onClick={() => void createRestaurant()}>
              Create restaurant
            </button>
          </>
        }
      >
        <Field label="Restaurant name">
          <input value={restaurant.name} onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })} placeholder="Spice Hut" />
        </Field>
        <FieldRow>
          <Field label="Country" hint="Two letters, e.g. LK">
            <input value={restaurant.countryCode} maxLength={2} onChange={(e) => setRestaurant({ ...restaurant, countryCode: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Currency" hint="e.g. LKR">
            <input value={restaurant.currencyCode} maxLength={3} onChange={(e) => setRestaurant({ ...restaurant, currencyCode: e.target.value.toUpperCase() })} />
          </Field>
        </FieldRow>
        <Field label="Time zone">
          <input value={restaurant.timeZone} onChange={(e) => setRestaurant({ ...restaurant, timeZone: e.target.value })} />
        </Field>
      </Drawer>

      <Drawer
        open={open === 'profile'}
        title="Add tax details"
        description="The company that issues receipts and invoices."
        onClose={() => setOpen(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!profile.legalName.trim() || profile.registeredAddress.trim().length < 5} onClick={() => void createProfile()}>
              Save tax details
            </button>
          </>
        }
      >
        <Field label="Company legal name">
          <input value={profile.legalName} onChange={(e) => setProfile({ ...profile, legalName: e.target.value })} />
        </Field>
        <Field label="Registered address">
          <input value={profile.registeredAddress} onChange={(e) => setProfile({ ...profile, registeredAddress: e.target.value })} />
        </Field>
        <Field label="TIN" hint="9 digits">
          <input value={profile.tin} inputMode="numeric" onChange={(e) => setProfile({ ...profile, tin: e.target.value })} />
        </Field>
        <label className="ui-check">
          <input type="checkbox" checked={profile.vatRegistered} onChange={(e) => setProfile({ ...profile, vatRegistered: e.target.checked })} /> VAT registered
        </label>
        {profile.vatRegistered && (
          <Field label="VAT number">
            <input value={profile.vatNumber} onChange={(e) => setProfile({ ...profile, vatNumber: e.target.value })} />
          </Field>
        )}
      </Drawer>

      <Drawer
        open={open === 'service'}
        title="Service charge"
        description={service?.branch.name}
        onClose={() => setOpen(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!serviceOk} onClick={() => void saveService()}>
              Save
            </button>
          </>
        }
      >
        {service && (
          <>
            <Field label="Service charge (%)" hint={`0 to ${MAX_SERVICE_PERCENT}. Enter 0 for no service charge.`}>
              <input value={service.percent} inputMode="decimal" onChange={(e) => setService({ ...service, percent: e.target.value })} />
            </Field>
            <p className="ui-sub">Add it to</p>
            {CHANNELS.map((c) => (
              <label key={c} className="ui-check">
                <input
                  type="checkbox"
                  checked={service.channels.includes(c)}
                  onChange={(e) => setService({ ...service, channels: CHANNELS.filter((x) => (x === c ? e.target.checked : service.channels.includes(x))) })}
                />{' '}
                {CHANNEL_TEXT[c]}
              </label>
            ))}
            <p className="ui-sub">It is worked out on the bill after discounts and has the same VAT as the items. Ask your tax adviser to confirm the VAT before you issue tax invoices with it. Orders already open keep the rate they started with.</p>
          </>
        )}
      </Drawer>

      <Drawer
        open={open === 'branch'}
        title="Add branch"
        onClose={() => setOpen(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!branch.taxProfileId || branch.name.trim().length < 2 || !branch.code || branch.address.trim().length < 5}
              onClick={() => void createBranch()}
            >
              Add branch
            </button>
          </>
        }
      >
        <Field label="Branch name">
          <input value={branch.name} onChange={(e) => setBranch({ ...branch, name: e.target.value })} placeholder="Colombo 3" />
        </Field>
        <Field label="Code" hint="Up to 6 letters or numbers, used in invoice numbers, e.g. BR1.">
          <input value={branch.code} maxLength={6} onChange={(e) => setBranch({ ...branch, code: e.target.value.toUpperCase() })} placeholder="BR1" />
        </Field>
        <Field label="Address">
          <input value={branch.address} onChange={(e) => setBranch({ ...branch, address: e.target.value })} />
        </Field>
        <Field label="Tax details">
          <select value={branch.taxProfileId} onChange={(e) => setBranch({ ...branch, taxProfileId: e.target.value })}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.legalName}
              </option>
            ))}
          </select>
        </Field>
      </Drawer>
    </div>
  );
};
