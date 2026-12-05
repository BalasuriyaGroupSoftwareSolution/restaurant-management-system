import { useEffect, useState } from 'react';
import { Header } from '../../Common/Header/Header';
import { API_URL } from '../../../constants';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useTenantBranch } from './useTenantBranch';
import '../Menu/Menu.scss';

interface Till {
  id: string;
  name: string;
  code: string;
  status: 'UNPAIRED' | 'ACTIVE' | 'DISABLED' | 'LOST';
  deviceLabel: string | null;
  pairedAt: string | null;
  lastSeenAt: string | null;
  pairingCodeExpiresAt: string | null;
}

const STATUS_TEXT: Record<Till['status'], string> = {
  UNPAIRED: 'Waiting to be paired',
  ACTIVE: 'In use',
  DISABLED: 'Disabled',
  LOST: 'Reported lost',
};

/**
 * Tills (POS terminals) of a branch: add a till, show the one-time pairing
 * code to type on the till, and take a till out of service. A disabled or
 * lost till can no longer connect; its unsent orders stay recoverable.
 */
export const TillsPage = () => {
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const { memberships, tenantId, setTenantId, branches, branchId, setBranchId } = useTenantBranch(fail);
  const [tills, setTills] = useState<Till[]>([]);
  const [tick, setTick] = useState(0);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [pairing, setPairing] = useState<{ till: string; code: string; expiresAt: string } | null>(null);

  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    dfApi<Till[]>('get', `/terminals?branchId=${encodeURIComponent(branchId)}`, tenantId)
      .then((t) => {
        if (!live) return;
        setTills(t);
        setError(null);
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, tick]);

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setError(null);
      setTick((t) => t + 1);
    } catch (e) {
      fail(e);
    }
  };

  const showCode = (t: { id: string; name: string }) =>
    run(async () => {
      const r = await dfApi<{ pairingCode: string; expiresAt: string }>('post', `/terminals/${t.id}/pairing-code`, tenantId);
      setPairing({ till: t.name, code: r.pairingCode, expiresAt: r.expiresAt });
    });

  const addTill = () =>
    run(async () => {
      const t = await dfApi<Till>('post', '/terminals', tenantId, { branchId, name: name.trim(), code: code.trim() });
      setName('');
      setCode('');
      await showCode(t);
    });

  const takeOut = (t: Till, kind: 'disable' | 'report-lost') =>
    run(async () => {
      const question = kind === 'disable' ? `Disable ${t.name}? It can no longer connect.` : `Report ${t.name} lost or stolen? It can no longer connect.`;
      if (!window.confirm(question)) return;
      const reason = window.prompt('Reason (optional)') ?? undefined;
      await dfApi('post', `/terminals/${t.id}/${kind}`, tenantId, { reason });
    });

  const when = (at: string | null) => (at ? new Date(at).toLocaleString() : '');

  return (
    <div>
      <Header brandTitle="DineFlow" dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} settingsPath={`/${PORTAL_ROUTES.SETTINGS}`} />
      <main className="container menu-page">
        <div className="card menu-toolbar">
          <label>
            Restaurant
            <select value={tenantId ?? ''} onChange={(e) => setTenantId(e.target.value)}>
              {memberships.map((m) => (
                <option key={m.tenant.id} value={m.tenant.id}>
                  {m.tenant.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Branch
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}: {b.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}

        {pairing && (
          <div className="card" role="status" data-testid="pairing-code">
            <h3>Pair {pairing.till}</h3>
            <p>On the till, open DineFlow POS and on "Set up this till" enter:</p>
            <p>
              Cloud address: <strong>{API_URL}</strong>
            </p>
            <p>
              Pairing code: <strong style={{ fontSize: '2rem', letterSpacing: '0.2em' }}>{pairing.code}</strong>
            </p>
            <p>The code works once, until {when(pairing.expiresAt)}. It is not shown again; make a new one if it runs out.</p>
            <button type="button" className="btn btn-outline" onClick={() => setPairing(null)}>
              Done
            </button>
          </div>
        )}

        <div className="card">
          <h3>Tills at this branch</h3>
          <table className="menu-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Status</th>
                <th>Computer</th>
                <th>Last seen</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tills.map((t) => {
                const outOfService = t.status === 'DISABLED' || t.status === 'LOST';
                return (
                  <tr key={t.id}>
                    <td>{t.code}</td>
                    <td>{t.name}</td>
                    <td>{STATUS_TEXT[t.status]}</td>
                    <td>{t.deviceLabel ?? ''}</td>
                    <td>{when(t.lastSeenAt)}</td>
                    <td>
                      {!outOfService && (
                        <>
                          <button type="button" className="btn btn-outline" onClick={() => void showCode(t)}>
                            {t.status === 'UNPAIRED' ? 'Pairing code' : 'Pair again'}
                          </button>{' '}
                          <button type="button" className="btn btn-outline" onClick={() => void takeOut(t, 'disable')}>
                            Disable
                          </button>{' '}
                          <button type="button" className="btn btn-outline" onClick={() => void takeOut(t, 'report-lost')}>
                            Report lost
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {tills.length === 0 && (
                <tr>
                  <td colSpan={6}>No tills yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Add a till</h3>
          <div className="menu-toolbar">
            <label>
              Name
              <input value={name} maxLength={80} placeholder="Front counter" onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Code (used in receipt numbers)
              <input value={code} maxLength={4} placeholder="T1" onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </label>
            <button type="button" className="btn btn-primary" disabled={!name.trim() || !code.trim() || !branchId} onClick={() => void addTill()}>
              Add till and show pairing code
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
