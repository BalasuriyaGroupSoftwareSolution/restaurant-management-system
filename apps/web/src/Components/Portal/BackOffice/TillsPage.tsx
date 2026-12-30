import { useEffect, useState } from 'react';
import { API_URL } from '../../../constants';
import { dfApi } from '../../../API/dineflowApi';
import { Ban, KeyRound, Monitor, Plus, ShieldAlert } from 'lucide-react';
import { isWebsiteTill, TILL_PATH } from './till-link';
import { useTenantBranch } from './useTenantBranch';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, PageHeader, Panel, RowMenu, type Tone } from '../UI/ui';
import { ago, dayTime } from '../UI/format';
import './BackOffice.scss';

interface Till {
  id: string;
  name: string;
  code: string;
  status: 'UNPAIRED' | 'ACTIVE' | 'DISABLED' | 'LOST';
  deviceLabel: string | null;
  appVersion?: string | null;
  pairedAt: string | null;
  lastSeenAt: string | null;
  pairingCodeExpiresAt: string | null;
}

const STATUS_TONE: Record<Till['status'], Tone> = {
  UNPAIRED: 'warning',
  ACTIVE: 'success',
  DISABLED: 'neutral',
  LOST: 'danger',
};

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
  const { tenantId, branchId } = useTenantBranch();
  const [adding, setAdding] = useState(false);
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

  /** Runs a change, then reloads the list. Says whether it worked, so a form can stay open on an error. */
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      setError(null);
      setTick((t) => t + 1);
      return true;
    } catch (e) {
      fail(e);
      return false;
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

  const when = (at: string | null) => dayTime(at);

  const outOfService = (t: Till) => t.status === 'DISABLED' || t.status === 'LOST';
  const closeAdd = () => {
    setAdding(false);
    setName('');
    setCode('');
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Tills"
        description="The tills at this branch: Windows computers, and tablets that use the website till. Add a till, then type its one-time pairing code on it."
        actions={
          <button type="button" className="btn btn-primary" disabled={!branchId} onClick={() => setAdding(true)}>
            <Plus size={18} />
            Add till
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />

      {pairing && (
        <Panel
          testId="pairing-code"
          title={`Pair ${pairing.till}`}
          description='On the till, fill in "Set up this till".'
          actions={
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setPairing(null)}>
              Done
            </button>
          }
        >
          <div role="status" className="tills-pairing">
            <div>
              <span className="ui-sub">Windows computer: open DineFlow POS, cloud address</span>
              <strong>{API_URL}</strong>
            </div>
            <div>
              <span className="ui-sub">Tablet or any browser: open this address on it</span>
              <strong data-testid="website-till">{`${window.location.origin}${TILL_PATH}`}</strong>
            </div>
            <div>
              <span className="ui-sub">Pairing code</span>
              <strong className="tills-code">{pairing.code}</strong>
            </div>
            <p className="ui-sub">The code works once, until {when(pairing.expiresAt)}. It is not shown again; make a new one if it runs out.</p>
          </div>
        </Panel>
      )}

      <Panel flush>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Till</th>
              <th>Status</th>
              <th>Device</th>
              <th>App version</th>
              <th>Last seen</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tills.map((t) => (
              <tr key={t.id}>
                <td>
                  <span className="strong">{t.name}</span>
                  <span className="ui-sub">Code {t.code}</span>
                </td>
                <td>
                  <Badge tone={STATUS_TONE[t.status]}>{STATUS_TEXT[t.status]}</Badge>
                </td>
                <td>{t.deviceLabel ?? <span className="muted">Not paired yet</span>}</td>
                <td>
                  {t.appVersion ? `v${t.appVersion}` : ''}
                  {isWebsiteTill(t.appVersion) && <span className="ui-sub">Website till</span>}
                </td>
                <td>
                  {t.lastSeenAt ? ago(t.lastSeenAt) : ''}
                  {t.lastSeenAt && <span className="ui-sub">{when(t.lastSeenAt)}</span>}
                </td>
                <td className="actions">
                  {t.status === 'UNPAIRED' && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void showCode(t)}>
                      Show pairing code
                    </button>
                  )}{' '}
                  <RowMenu
                    label={`Actions for ${t.name}`}
                    items={[
                      { label: 'Pair again (new code)', icon: KeyRound, onClick: () => void showCode(t), hidden: outOfService(t) || t.status === 'UNPAIRED' },
                      { label: 'Disable', icon: Ban, onClick: () => void takeOut(t, 'disable'), hidden: outOfService(t) },
                      { label: 'Report lost or stolen', icon: ShieldAlert, danger: true, onClick: () => void takeOut(t, 'report-lost'), hidden: outOfService(t) },
                    ]}
                  />
                </td>
              </tr>
            ))}
            {tills.length === 0 && (
              <tr>
                <td colSpan={6} className="ui-table-empty">
                  <EmptyState
                    icon={Monitor}
                    title="No tills at this branch yet"
                    text="Add one for each POS computer or tablet. You get a code to type on it."
                    action={
                      <button type="button" className="btn btn-primary" disabled={!branchId} onClick={() => setAdding(true)}>
                        Add till
                      </button>
                    }
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Drawer
        open={adding}
        title="Add a till"
        description="After saving you get the pairing code to type on the till."
        onClose={closeAdd}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={closeAdd}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!name.trim() || !code.trim() || !branchId}
              onClick={() =>
                void addTill().then((ok) => ok && closeAdd())
              }
            >
              Add till and show pairing code
            </button>
          </>
        }
      >
        <Field label="Name" hint="Where the till stands, e.g. Front counter.">
          <input value={name} maxLength={80} placeholder="Front counter" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Code" hint="Short, used in receipt numbers, e.g. T1 gives T1-000001.">
          <input value={code} maxLength={4} placeholder="T1" onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
      </Drawer>
    </div>
  );
};
