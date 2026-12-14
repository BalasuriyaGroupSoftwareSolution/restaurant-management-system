import { useCallback, useEffect, useState } from 'react';
import { API_URL } from '../../../constants';
import './KitchenScreen.scss';

interface Ticket {
  id: string;
  station: string;
  number: number;
  kind: 'NEW' | 'CANCEL';
  status: 'NEW' | 'PREPARING' | 'READY' | 'DONE';
  createdAt: string;
  receiptNo: string;
  channel: string;
  tableLabel: string | null;
  customerName: string | null;
  lines: { id: string; quantity: number; name: string; variantName: string | null; modifiers: string[]; note: string | null; voided: boolean }[];
}
interface Station {
  code: string;
  name: string;
  targetMinutes: number;
}

const TOKEN_KEY = 'df_kds_cloud_token';
const NEXT: Record<Ticket['status'], Ticket['status'] | null> = { NEW: 'PREPARING', PREPARING: 'READY', READY: 'DONE', DONE: null };
const ACTION: Record<Ticket['status'], string> = { NEW: 'Start', PREPARING: 'Ready', READY: 'Done', DONE: '' };

/** Takes the token from the link (#t=...) once, keeps it on this screen and removes it from the address bar. */
function readToken(): string | null {
  const m = /[#&]t=([A-Za-z0-9_-]{20,100})/.exec(window.location.hash);
  if (m) {
    localStorage.setItem(TOKEN_KEY, m[1]!);
    window.history.replaceState(null, '', window.location.pathname);
    return m[1]!;
  }
  return localStorage.getItem(TOKEN_KEY);
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API_URL + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  const body = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw Object.assign(new Error(body.message ?? `Error ${res.status}`), { status: res.status });
  return body;
}

/**
 * A kitchen screen that reads tickets through DineFlow Cloud: the branch
 * hub's backup for when the shop network or the hub till is down. A manager
 * adds the screen in Kitchen, Screens and opens the link here once.
 */
export function KitchenScreenPage() {
  const [token, setToken] = useState<string | null>(() => readToken());
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [station, setStation] = useState<string>(() => localStorage.getItem('df_kds_cloud_station') ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [t, s] = await Promise.all([call<Ticket[]>(token, `/kitchen-screen/tickets${station ? `?station=${encodeURIComponent(station)}` : ''}`), call<Station[]>(token, '/kitchen-screen/stations')]);
      setTickets(t);
      setStations(s);
      setProblem(null);
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
      }
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setNow(Date.now());
    }
  }, [token, station]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 3000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const bump = async (t: Ticket) => {
    const next = NEXT[t.status];
    if (!token || !next) return;
    try {
      await call(token, `/kitchen-screen/tickets/${encodeURIComponent(t.id)}/status`, { method: 'POST', body: JSON.stringify({ status: next }) });
      await load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  if (!token) {
    return (
      <main className="kds-cloud kds-cloud-empty">
        <h1>Kitchen screen</h1>
        <p>This screen is not connected. In the DineFlow website, open Kitchen, Screens, add a screen and open its link here.</p>
        {problem && <p className="kds-cloud-problem">{problem}</p>}
      </main>
    );
  }

  const target = (code: string) => stations.find((s) => s.code === code)?.targetMinutes ?? 20;
  return (
    <main className="kds-cloud">
      <header className="kds-cloud-bar">
        <strong>Kitchen · through DineFlow Cloud</strong>
        <select aria-label="Station" value={station} onChange={(e) => {
          setStation(e.target.value);
          localStorage.setItem('df_kds_cloud_station', e.target.value);
        }}>
          <option value="">All stations</option>
          {stations.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="kds-cloud-count">{tickets.length} open</span>
      </header>
      {problem && <p className="kds-cloud-problem">{problem}</p>}
      {tickets.length === 0 ? (
        <p className="kds-cloud-none">No open tickets. Tills that send through the cloud show up here within a few seconds.</p>
      ) : (
        <section className="kds-cloud-grid">
          {tickets.map((t) => {
            const minutes = Math.max(0, Math.floor((now - Date.parse(t.createdAt)) / 60_000));
            const limit = target(t.station);
            const tone = minutes >= limit ? 'late' : minutes >= (limit * 2) / 3 ? 'warn' : 'ok';
            return (
              <article key={t.id} className={`kds-cloud-ticket kds-${tone} ${t.kind === 'CANCEL' ? 'kds-cancel' : ''}`} data-testid="kds-ticket">
                <header>
                  <span className="kds-cloud-no">#{t.number}</span>
                  <span>{t.tableLabel ? `Table ${t.tableLabel}` : (t.customerName ?? t.channel.replace('_', ' ').toLowerCase())}</span>
                  <span className="kds-cloud-age">{minutes} min</span>
                </header>
                {t.kind === 'CANCEL' && <p className="kds-cloud-cancel">STOP: cancelled</p>}
                <ul>
                  {t.lines.map((l) => (
                    <li key={l.id} className={l.voided ? 'kds-voided' : ''}>
                      <strong>{l.quantity} ×</strong> {l.name}
                      {l.variantName && ` (${l.variantName})`}
                      {l.modifiers.length > 0 && <div className="kds-cloud-mods">{l.modifiers.join(', ')}</div>}
                      {l.note && <div className="kds-cloud-note">{l.note}</div>}
                    </li>
                  ))}
                </ul>
                <footer>
                  <span>{t.station}</span>
                  <button type="button" onClick={() => void bump(t)}>
                    {ACTION[t.status]}
                  </button>
                </footer>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
