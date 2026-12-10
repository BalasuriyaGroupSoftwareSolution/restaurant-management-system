import { useEffect, useState } from 'react';
import { PlatformRole } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { day, errorText, usePlatformMe } from './platform';
import { PageHeader } from '../UI/ui';
import '../Menu/Menu.scss';

interface Admin {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: PlatformRole;
  active: boolean;
  createdAt: string;
}

/**
 * Platform > Admins: Balasuriya Group staff who can use the Platform area.
 * SUPPORT can look at every restaurant; SUPER can also change plans, suspend
 * and record payments. These are not restaurant staff roles.
 */
export const PlatformAdminsPage = () => {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PlatformRole>(PlatformRole.SUPPORT);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    dfApi<Admin[]>('get', '/platform/admins')
      .then(setAdmins)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tick]);

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setError(null);
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <main className="container menu-page">
      <PageHeader eyebrow="Balasuriya Group" title="Platform admins" description="Balasuriya Group staff who can see and manage every restaurant. Support can look; Super can also change plans, payments and admins." />
      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      <div className="card">
        <h3>Balasuriya Group platform admins</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Since</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.firstName} {a.lastName}
                </td>
                <td>{a.email}</td>
                <td>{a.active ? a.role : 'Removed'}</td>
                <td>{day(a.createdAt)}</td>
                <td>
                  {isSuper && a.userId !== me?.userId && (
                    <>
                      {a.active && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => void run(() => dfApi('patch', `/platform/admins/${a.id}`, null, { role: a.role === 'SUPER' ? 'SUPPORT' : 'SUPER' }))}
                        >
                          Make {a.role === 'SUPER' ? 'SUPPORT' : 'SUPER'}
                        </button>
                      )}{' '}
                      <button type="button" className="btn btn-outline" onClick={() => void run(() => dfApi('patch', `/platform/admins/${a.id}`, null, { active: !a.active }))}>
                        {a.active ? 'Remove' : 'Restore'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isSuper && (
        <div className="card">
          <h3>Add an admin</h3>
          <p>They must have signed up on this website first.</p>
          <div className="menu-toolbar">
            <label>
              Email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as PlatformRole)}>
                <option value="SUPPORT">SUPPORT (look only)</option>
                <option value="SUPER">SUPER (can change things)</option>
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!email.includes('@')}
              onClick={() =>
                void run(async () => {
                  await dfApi('post', '/platform/admins', null, { email: email.trim(), role });
                  setEmail('');
                })
              }
            >
              Add admin
            </button>
          </div>
        </div>
      )}
    </main>
  );
};

export default PlatformAdminsPage;
