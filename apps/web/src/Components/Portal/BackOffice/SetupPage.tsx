import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { Branch, Membership } from '../Menu/menu.types';
import '../Menu/Menu.scss';

interface TaxProfile {
  id: string;
  legalName: string;
  tin: string | null;
  vatRegistered: boolean;
}

interface Staff {
  id: string;
  displayName: string;
  role: string;
  branchId: string | null;
  pinUpdatedAt: string | null;
  active: boolean;
}

const TENANT_KEY = 'dineflow.tenantId';
const ROLES = ['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'ADMIN'];

/**
 * Restaurant setup, in the order it has to be done: the restaurant, its tax
 * details, a branch, then staff with PINs (they sign in on the till with the
 * PIN). Everything here uses the Stage 2 API; this page only gives it screens.
 */
export const SetupPage = () => {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [profiles, setProfiles] = useState<TaxProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [tick, setTick] = useState(0);

  // Forms.
  const [restaurant, setRestaurant] = useState({ name: '', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' });
  const [profile, setProfile] = useState({ legalName: '', registeredAddress: '', tin: '', vatRegistered: false, vatNumber: '' });
  const [branch, setBranch] = useState({ name: '', code: '', address: '', taxProfileId: '' });
  const [person, setPerson] = useState({ displayName: '', role: 'CASHIER', branchId: '', pin: '' });

  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        setMemberships(mine);
        setTenantId((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
      })
      .catch(fail);
  }, [tick]);

  useEffect(() => {
    if (!tenantId) return;
    localStorage.setItem(TENANT_KEY, tenantId);
    let live = true;
    Promise.all([
      dfApi<TaxProfile[]>('get', '/tax-profiles', tenantId),
      dfApi<Branch[]>('get', '/branches', tenantId),
      dfApi<Staff[]>('get', '/staff', tenantId),
    ])
      .then(([p, b, s]) => {
        if (!live) return;
        setProfiles(p);
        setBranches(b);
        setStaff(s);
        setBranch((f) => ({ ...f, taxProfileId: f.taxProfileId || (p[0]?.id ?? '') }));
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, tick]);

  const run = async (work: () => Promise<string>) => {
    try {
      setDone(await work());
      setError(null);
      reload();
    } catch (e) {
      setDone(null);
      fail(e);
    }
  };

  const createRestaurant = () =>
    run(async () => {
      const m = await dfApi<Membership>('post', '/tenants', null, restaurant);
      setTenantId(m.tenant.id);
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

  const createStaff = () =>
    run(async () => {
      const s = await dfApi<Staff>('post', '/staff', tenantId, {
        displayName: person.displayName,
        role: person.role,
        branchId: person.branchId || null,
      });
      if (person.pin) await dfApi('put', `/staff/${s.id}/pin`, tenantId, { pin: person.pin });
      setPerson({ displayName: '', role: person.role, branchId: person.branchId, pin: '' });
      return `${s.displayName} added${person.pin ? ' with a PIN' : ''}.`;
    });

  const setPin = (s: Staff) =>
    run(async () => {
      const pin = window.prompt(`New PIN for ${s.displayName} (4 to 8 digits)`);
      if (!pin) return 'No change.';
      await dfApi('put', `/staff/${s.id}/pin`, tenantId, { pin });
      return `PIN set for ${s.displayName}.`;
    });

  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.code ?? '') : 'All branches');
  const step = (n: number, title: string, ok: boolean) => (
    <h3>
      {ok ? '✓' : `${n}.`} {title}
    </h3>
  );

  return (
    <div>
      <Header brandTitle="DineFlow" dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} settingsPath={`/${PORTAL_ROUTES.SETTINGS}`} />
      <main className="container menu-page">
        <div className="card">
          <h2>Restaurant setup</h2>
          <p>Do these in order. Then add the menu and pair a till.</p>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}
        {done && (
          <div className="card" role="status">
            {done}
          </div>
        )}

        <div className="card">
          {step(1, 'Restaurant', memberships.length > 0)}
          {memberships.length > 0 && (
            <label>
              Restaurant{' '}
              <select value={tenantId ?? ''} onChange={(e) => setTenantId(e.target.value)}>
                {memberships.map((m) => (
                  <option key={m.tenant.id} value={m.tenant.id}>
                    {m.tenant.name} ({m.role})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="menu-toolbar">
            <label>
              {memberships.length > 0 ? 'Add another restaurant' : 'Restaurant name'}
              <input value={restaurant.name} onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })} placeholder="Spice Hut" />
            </label>
            <label>
              Country
              <input value={restaurant.countryCode} size={3} onChange={(e) => setRestaurant({ ...restaurant, countryCode: e.target.value.toUpperCase() })} />
            </label>
            <label>
              Currency
              <input value={restaurant.currencyCode} size={4} onChange={(e) => setRestaurant({ ...restaurant, currencyCode: e.target.value.toUpperCase() })} />
            </label>
            <label>
              Time zone
              <input value={restaurant.timeZone} onChange={(e) => setRestaurant({ ...restaurant, timeZone: e.target.value })} />
            </label>
            <button type="button" className="btn btn-primary" disabled={restaurant.name.trim().length < 2} onClick={() => void createRestaurant()}>
              Create restaurant
            </button>
          </div>
        </div>

        {tenantId && (
          <>
            <div className="card">
              {step(2, 'Tax details (the company that issues receipts and invoices)', profiles.length > 0)}
              {profiles.map((p) => (
                <p key={p.id}>
                  {p.legalName} · TIN {p.tin ?? 'not given'} · {p.vatRegistered ? 'VAT registered' : 'not VAT registered'}
                </p>
              ))}
              <div className="menu-toolbar">
                <label>
                  Company legal name
                  <input value={profile.legalName} onChange={(e) => setProfile({ ...profile, legalName: e.target.value })} />
                </label>
                <label>
                  Registered address
                  <input value={profile.registeredAddress} onChange={(e) => setProfile({ ...profile, registeredAddress: e.target.value })} />
                </label>
                <label>
                  TIN (9 digits)
                  <input value={profile.tin} inputMode="numeric" size={11} onChange={(e) => setProfile({ ...profile, tin: e.target.value })} />
                </label>
                <label>
                  <input type="checkbox" checked={profile.vatRegistered} onChange={(e) => setProfile({ ...profile, vatRegistered: e.target.checked })} /> VAT registered
                </label>
                {profile.vatRegistered && (
                  <label>
                    VAT number
                    <input value={profile.vatNumber} onChange={(e) => setProfile({ ...profile, vatNumber: e.target.value })} />
                  </label>
                )}
                <button type="button" className="btn btn-primary" disabled={!profile.legalName.trim() || profile.registeredAddress.trim().length < 5} onClick={() => void createProfile()}>
                  Save tax details
                </button>
              </div>
            </div>

            <div className="card">
              {step(3, 'Branch', branches.length > 0)}
              {branches.map((b) => (
                <p key={b.id}>
                  {b.code}: {b.name}
                </p>
              ))}
              <div className="menu-toolbar">
                <label>
                  Branch name
                  <input value={branch.name} onChange={(e) => setBranch({ ...branch, name: e.target.value })} placeholder="Colombo 3" />
                </label>
                <label>
                  Code
                  <input value={branch.code} size={7} maxLength={6} onChange={(e) => setBranch({ ...branch, code: e.target.value.toUpperCase() })} placeholder="BR1" />
                </label>
                <label>
                  Address
                  <input value={branch.address} onChange={(e) => setBranch({ ...branch, address: e.target.value })} />
                </label>
                <label>
                  Tax details
                  <select value={branch.taxProfileId} onChange={(e) => setBranch({ ...branch, taxProfileId: e.target.value })}>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.legalName}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn btn-primary" disabled={!branch.taxProfileId || branch.name.trim().length < 2 || !branch.code || branch.address.trim().length < 5} onClick={() => void createBranch()}>
                  Add branch
                </button>
              </div>
              {profiles.length === 0 && <p>Save the tax details first.</p>}
            </div>

            <div className="card">
              {step(4, 'Staff and PINs (to sign in on the till)', staff.some((s) => s.pinUpdatedAt))}
              <table className="menu-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Branch</th>
                    <th>PIN</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {staff.map((s) => (
                    <tr key={s.id}>
                      <td>{s.displayName}</td>
                      <td>{s.role}</td>
                      <td>{branchName(s.branchId)}</td>
                      <td>{s.pinUpdatedAt ? 'Set' : 'Not set'}</td>
                      <td>
                        <button type="button" className="btn btn-outline" onClick={() => void setPin(s)}>
                          Set PIN
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="menu-toolbar">
                <label>
                  Name
                  <input value={person.displayName} onChange={(e) => setPerson({ ...person, displayName: e.target.value })} placeholder="Nimal" />
                </label>
                <label>
                  Role
                  <select value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })}>
                    {ROLES.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Branch
                  <select value={person.branchId} onChange={(e) => setPerson({ ...person, branchId: e.target.value })}>
                    <option value="">All branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code}: {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  PIN (4 to 8 digits)
                  <input value={person.pin} inputMode="numeric" type="password" size={9} maxLength={8} onChange={(e) => setPerson({ ...person, pin: e.target.value.replace(/\D/g, '') })} />
                </label>
                <button type="button" className="btn btn-primary" disabled={!person.displayName.trim()} onClick={() => void createStaff()}>
                  Add staff member
                </button>
              </div>
            </div>

            <div className="card">
              <h3>Next</h3>
              <Link to={`/${PORTAL_ROUTES.MENU}`} className="btn btn-primary">
                5. Add the menu
              </Link>{' '}
              <Link to={`/${PORTAL_ROUTES.TILLS}`} className="btn btn-primary">
                6. Pair a till
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
