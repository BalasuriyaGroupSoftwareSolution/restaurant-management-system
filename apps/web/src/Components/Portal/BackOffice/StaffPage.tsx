import { useEffect, useState } from 'react';
import { KeyRound, Plus, Users } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, Notice, PageHeader, Panel, RowMenu, type Tone } from '../UI/ui';
import { day } from '../UI/format';
import './BackOffice.scss';

interface Staff {
  id: string;
  displayName: string;
  role: string;
  branchId: string | null;
  pinUpdatedAt: string | null;
  active: boolean;
}

const ROLES = ['MANAGER', 'ACCOUNTANT', 'CASHIER', 'WAITER', 'KITCHEN', 'ADMIN'];
const ROLE_TONE: Record<string, Tone> = { OWNER: 'gold', ADMIN: 'info', MANAGER: 'info', ACCOUNTANT: 'info', CASHIER: 'neutral', WAITER: 'neutral', KITCHEN: 'neutral' };
const title = (role: string) => role.charAt(0) + role.slice(1).toLowerCase();

/**
 * Staff and their till PINs (moved here from Restaurant setup). Staff sign in
 * on the till with their PIN, not their email. Uses the Stage 2 staff API.
 */
export const StaffPage = () => {
  const { tenantId, branches } = useWorkspace();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [person, setPerson] = useState({ displayName: '', role: 'CASHIER', branchId: '', pin: '' });
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [pin, setPin] = useState('');

  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    dfApi<Staff[]>('get', '/staff', tenantId)
      .then((s) => live && setStaff(s))
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, tick]);

  const run = async (work: () => Promise<string>) => {
    try {
      setDone(await work());
      setError(null);
      setTick((t) => t + 1);
      return true;
    } catch (e) {
      setDone(null);
      fail(e);
      return false;
    }
  };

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
    }).then((ok) => ok && setAdding(false));

  const savePin = () =>
    run(async () => {
      if (!pinFor) return '';
      await dfApi('put', `/staff/${pinFor.id}/pin`, tenantId, { pin });
      return `PIN set for ${pinFor.displayName}.`;
    }).then((ok) => {
      if (!ok) return;
      setPinFor(null);
      setPin('');
    });

  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? '') : 'All branches');
  const pinOk = (p: string) => /^\d{4,8}$/.test(p);

  return (
    <div className="ui-page">
      <PageHeader
        title="Staff & PINs"
        description="Everyone who uses the tills. They sign in on the till with their PIN."
        actions={
          <button type="button" className="btn btn-primary" disabled={!tenantId} onClick={() => setAdding(true)}>
            <Plus size={18} />
            Add staff member
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}

      <Panel flush>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Branch</th>
              <th>Till PIN</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id}>
                <td>
                  <div className="staff-name">
                    <span className="staff-avatar">{s.displayName.slice(0, 1).toUpperCase()}</span>
                    <span className="strong">{s.displayName}</span>
                    {!s.active && <Badge>Inactive</Badge>}
                  </div>
                </td>
                <td>
                  <Badge tone={ROLE_TONE[s.role] ?? 'neutral'}>{title(s.role)}</Badge>
                </td>
                <td>{branchName(s.branchId)}</td>
                <td>{s.pinUpdatedAt ? <span>Set on {day(s.pinUpdatedAt)}</span> : <Badge tone="warning">Not set</Badge>}</td>
                <td className="actions">
                  <RowMenu
                    label={`Actions for ${s.displayName}`}
                    items={[
                      {
                        label: s.pinUpdatedAt ? 'Change PIN' : 'Set PIN',
                        icon: KeyRound,
                        onClick: () => {
                          setPin('');
                          setPinFor(s);
                        },
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}
            {staff.length === 0 && (
              <tr>
                <td colSpan={5} className="ui-table-empty">
                  <EmptyState icon={Users} title="No staff yet" text="Add yourself and your team, each with a PIN for the till." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Drawer
        open={adding}
        title="Add staff member"
        onClose={() => setAdding(false)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!person.displayName.trim() || (person.pin !== '' && !pinOk(person.pin))} onClick={() => void createStaff()}>
              Add staff member
            </button>
          </>
        }
      >
        <Field label="Name" hint="As shown on the till sign-in screen.">
          <input value={person.displayName} onChange={(e) => setPerson({ ...person, displayName: e.target.value })} placeholder="Nimal" />
        </Field>
        <Field label="Role">
          <select value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {title(r)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Branch">
          <select value={person.branchId} onChange={(e) => setPerson({ ...person, branchId: e.target.value })}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Till PIN" hint="4 to 8 digits. You can also set it later.">
          <input value={person.pin} inputMode="numeric" type="password" maxLength={8} onChange={(e) => setPerson({ ...person, pin: e.target.value.replace(/\D/g, '') })} />
        </Field>
      </Drawer>

      <Drawer
        open={pinFor !== null}
        title={`PIN for ${pinFor?.displayName ?? ''}`}
        description="They use it to sign in on the till."
        onClose={() => setPinFor(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setPinFor(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!pinOk(pin)} onClick={() => void savePin()}>
              Save PIN
            </button>
          </>
        }
      >
        <Field label="New PIN" hint="4 to 8 digits.">
          <input value={pin} inputMode="numeric" type="password" maxLength={8} autoFocus onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </Drawer>
    </div>
  );
};
