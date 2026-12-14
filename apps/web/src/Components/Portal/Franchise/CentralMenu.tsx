import { useCallback, useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, EmptyState, Field, Panel } from '../UI/ui';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

interface Releases {
  releases: { id: string; version: number; note: string | null; products: number; categories: number; publishedAt: string }[];
  franchisees: { agreementId: string; name: string; menuVersion: number | null; appliedAt: string | null; upToDate: boolean }[];
}

/** Head office: send the menu as it is now to every franchisee, and see who has taken it in. */
export function CentralMenuSender({ tenantId, onError, onNotice }: { tenantId: string; onError: (e: string) => void; onNotice: (n: string) => void }) {
  const [data, setData] = useState<Releases | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    dfApi<Releases>('get', '/franchise/menu/releases', tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  const send = async () => {
    if (!window.confirm('Send your menu as it is now to every franchisee? They choose when to take it in.')) return;
    setBusy(true);
    try {
      const r = await dfApi<{ version: number }>('post', '/franchise/menu/releases', tenantId, { note: note.trim() || null });
      setNote('');
      onNotice(`Menu version ${r.version} sent.`);
      load();
    } catch (e) {
      onError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const latest = data?.releases[0];
  return (
    <Panel
      title="Central menu"
      description="Send your menu to franchisees as a new version. Each franchisee sees what changed and takes it in when ready; their own extra items stay. Photos, SKUs and branch prices are not sent."
      actions={
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void send()}>
          <Send size={14} /> Send menu
        </button>
      }
    >
      <Field label="Note for franchisees (optional)" wide>
        <input maxLength={300} value={note} placeholder="For example: new spicy range from 1 January" onChange={(e) => setNote(e.target.value)} />
      </Field>
      {!data ? null : data.franchisees.length === 0 ? (
        <EmptyState title="No franchisees yet" text="Franchisees see your menu once they have joined." />
      ) : (
        <table className="ui-table">
          <thead>
            <tr>
              <th>Franchisee</th>
              <th>Menu version</th>
              <th>Taken in</th>
            </tr>
          </thead>
          <tbody>
            {data.franchisees.map((f) => (
              <tr key={f.agreementId}>
                <td>{f.name}</td>
                <td>{f.menuVersion ? <Badge tone={f.upToDate ? 'success' : 'warning'}>{`Version ${f.menuVersion}${f.upToDate ? '' : ` (latest ${latest?.version})`}`}</Badge> : <Badge tone={latest ? 'warning' : 'neutral'}>Not yet</Badge>}</td>
                <td>{when(f.appliedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {latest && (
        <p className="ui-muted" style={{ marginTop: '0.75rem' }}>
          Last sent: version {latest.version}, {latest.products} items in {latest.categories} sections, {when(latest.publishedAt)}
          {latest.note ? `. "${latest.note}"` : ''}
        </p>
      )}
    </Panel>
  );
}

interface Incoming {
  franchisor: string;
  appliedVersion: number | null;
  appliedAt?: string | null;
  latest: null | { version: number; note: string | null; publishedAt: string; products: number; newItems: string[]; updatedItems: number; droppedItems: number };
}

/** Franchisee: the head office's newest menu, and taking it in. */
export function CentralMenuReceiver({ tenantId, onError, onNotice }: { tenantId: string; onError: (e: string) => void; onNotice: (n: string) => void }) {
  const [data, setData] = useState<Incoming | null>(null);
  const [keepMyPrices, setKeepMyPrices] = useState(true);
  const [removeDropped, setRemoveDropped] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    dfApi<Incoming>('get', '/franchise/menu/incoming', tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);
  if (!data) return null;
  const l = data.latest;
  const apply = async () => {
    if (!l) return;
    setBusy(true);
    try {
      const r = await dfApi<{ created: number; updated: number; archived: number; skipped: { name: string; reason: string }[] }>('post', '/franchise/menu/apply', tenantId, { version: l.version, keepMyPrices, removeDropped });
      const skipped = r.skipped.length ? ` Not added: ${r.skipped.map((s) => `${s.name} (${s.reason})`).join('; ')}.` : '';
      onNotice(`Menu version ${l.version} taken in: ${r.created} added, ${r.updated} updated, ${r.archived} taken off.${skipped}`);
      load();
    } catch (e) {
      onError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const current = !!l && data.appliedVersion === l.version;
  return (
    <Panel title={`Menu from ${data.franchisor}`} description="Your head office's menu. Taking it in adds and updates those items on your menu and tills. Items you added yourself are never changed.">
      {!l ? (
        <EmptyState title="No menu sent yet" />
      ) : (
        <>
          <p>
            Version {l.version}, sent {when(l.publishedAt)}. {current ? <Badge tone="success">Taken in {when(data.appliedAt ?? null)}</Badge> : <Badge tone="warning">{data.appliedVersion ? `You have version ${data.appliedVersion}` : 'Not taken in yet'}</Badge>}
          </p>
          {l.note && <p className="ui-muted">“{l.note}”</p>}
          <ul style={{ margin: '0.5rem 0 1rem 1.25rem', listStyle: 'disc' }}>
            <li>{l.newItems.length ? `New: ${l.newItems.join(', ')}` : 'No new items'}</li>
            <li>{l.updatedItems} items you already have from head office are brought up to date</li>
            {l.droppedItems > 0 && <li>{l.droppedItems} items head office took off its menu</li>}
          </ul>
          <label style={{ display: 'block' }}>
            <input type="checkbox" checked={keepMyPrices} onChange={(e) => setKeepMyPrices(e.target.checked)} /> Keep my own prices on items I already have
          </label>
          <label style={{ display: 'block', marginBottom: '0.75rem' }}>
            <input type="checkbox" checked={removeDropped} onChange={(e) => setRemoveDropped(e.target.checked)} /> Take items off my menu that head office removed
          </label>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void apply()}>
            {current ? 'Take it in again' : `Take in version ${l.version}`}
          </button>
        </>
      )}
    </Panel>
  );
}
