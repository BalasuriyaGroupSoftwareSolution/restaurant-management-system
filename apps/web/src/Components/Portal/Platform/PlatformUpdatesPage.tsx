import { useEffect, useState } from 'react';
import { PlatformRole, type PosReleaseSummary } from '@dineflow/shared-types';
import { API_URL } from '../../../constants';
import { dfApi } from '../../../API/dineflowApi';
import { dayTime, errorText, usePlatformMe } from './platform';
import { PageHeader } from '../UI/ui';
import { isWebsiteTill } from '../BackOffice/till-link';
import '../Menu/Menu.scss';

interface FleetTill {
  id: string;
  tenantId: string;
  tenantName: string;
  branchCode: string;
  code: string;
  name: string;
  status: string;
  appVersion: string | null;
  lastSeenAt: string | null;
  /** Whether this till is in the newest release's rollout share. */
  offeredLatest: boolean;
}

interface ReleasesResponse {
  releases: PosReleaseSummary[];
  latestVersion: string | null;
  latestRolloutPercent: number | null;
  tills: FleetTill[];
}

/** Staged rollout steps offered on the page (0% pauses a release). */
const ROLLOUT_STEPS = [0, 10, 25, 50, 100];

/**
 * Platform > POS updates: publish new Windows POS installer releases for
 * automatic till updates, and see which software version each till is running.
 */
export const PlatformUpdatesPage = () => {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [data, setData] = useState<ReleasesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState({
    version: '',
    fileName: '',
    downloadUrl: '',
    sha512: '',
    sha256: '',
    sizeBytes: '',
    releaseNotes: '',
    mandatory: false,
    rolloutPercent: '10',
  });

  useEffect(() => {
    let live = true;
    dfApi<ReleasesResponse>('get', '/platform/pos-releases')
      .then((r) => live && (setData(r), setError(null)))
      .catch((e: unknown) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [tick]);

  const publish = async () => {
    setError(null);
    setNotice(null);
    try {
      await dfApi('post', '/platform/pos-releases', null, {
        version: form.version.trim(),
        fileName: form.fileName.trim() || `DineFlow-POS-Setup-${form.version.trim()}.exe`,
        downloadUrl: form.downloadUrl.trim(),
        sha512: form.sha512.trim(),
        sha256: form.sha256.trim() || undefined,
        sizeBytes: form.sizeBytes.trim() ? Number(form.sizeBytes) : undefined,
        releaseNotes: form.releaseNotes.trim() || undefined,
        mandatory: form.mandatory,
        rolloutPercent: Number(form.rolloutPercent),
      });
      setForm({ version: '', fileName: '', downloadUrl: '', sha512: '', sha256: '', sizeBytes: '', releaseNotes: '', mandatory: false, rolloutPercent: '10' });
      setNotice(
        `POS release published to ${form.rolloutPercent}% of tills. They download it on their next check-in and install it by themselves when the till is free.`,
      );
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const setRollout = async (r: PosReleaseSummary, rolloutPercent: number) => {
    setError(null);
    setNotice(null);
    try {
      await dfApi('patch', `/platform/pos-releases/${r.id}`, null, { rolloutPercent });
      setNotice(`v${r.version} now goes to ${rolloutPercent}% of tills.`);
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggleActive = async (r: PosReleaseSummary) => {
    try {
      await dfApi('patch', `/platform/pos-releases/${r.id}`, null, { active: !r.active });
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <main className="container menu-page">
      <PageHeader eyebrow="Balasuriya Group" title="POS updates" description="New till versions and which restaurants get them." />
      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="ui-alert ui-alert-success" role="status">
          {notice}
        </div>
      )}

      <div className="card">
        <h3>POS auto-update feed</h3>
        <p>
          Tills check <code>{API_URL}/pos-updates/latest</code> on every check-in, download the Windows installer in the background and
          verify its SHA-512 checksum. Then each till installs it by itself and restarts when it is free: no open orders, nobody has touched
          it for 15 minutes, and its shift is closed (or it is between 2 and 5 am). A manager can install at once, or postpone a normal
          update for up to 3 days.
        </p>
        <p>
          <strong>Roll out in steps.</strong> Publish to 10% of tills, watch the table below for a day, then raise it to 50% and 100%. If
          something is wrong, set it to 0% or deactivate it: tills that have not installed it yet stay on the previous version.
        </p>
        <p className="muted">
          Newest active release:{' '}
          {data?.latestVersion ? `v${data.latestVersion} (${data.latestRolloutPercent ?? 100}% of tills)` : 'None published yet'}
        </p>
      </div>

      {isSuper && (
        <div className="card">
          <h3>Publish POS release</h3>
          <p className="muted">
            Build the installer with <code>release-pos.yml</code> (push tag <code>pos-vX.Y.Z</code>), publish the GitHub Release, and paste
            the installer URL and SHA-512 printed by the workflow.
          </p>
          <div className="menu-toolbar">
            <label>
              Version
              <input
                value={form.version}
                placeholder="0.2.0"
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => ({
                    ...f,
                    version: v,
                    fileName: f.fileName || (v.trim() ? `DineFlow-POS-Setup-${v.trim()}.exe` : ''),
                  }));
                }}
              />
            </label>
            <label>
              Installer filename
              <input value={form.fileName} placeholder="DineFlow-POS-Setup-0.2.0.exe" onChange={(e) => setForm({ ...form, fileName: e.target.value })} />
            </label>
            <label style={{ minWidth: '280px' }}>
              Download URL (https)
              <input value={form.downloadUrl} placeholder="https://github.com/.../DineFlow-POS-Setup-0.2.0.exe" onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })} />
            </label>
            <label style={{ minWidth: '280px' }}>
              SHA-512 (base64)
              <input value={form.sha512} placeholder="Base64 SHA-512 from latest.yml or workflow" onChange={(e) => setForm({ ...form, sha512: e.target.value })} />
            </label>
            <label>
              SHA-256 (optional hex)
              <input value={form.sha256} maxLength={64} onChange={(e) => setForm({ ...form, sha256: e.target.value })} />
            </label>
            <label>
              Size bytes (optional)
              <input type="number" min={1} value={form.sizeBytes} onChange={(e) => setForm({ ...form, sizeBytes: e.target.value })} />
            </label>
            <label style={{ minWidth: '260px' }}>
              Release notes
              <input value={form.releaseNotes} maxLength={2000} placeholder="Bug fixes and speed improvements" onChange={(e) => setForm({ ...form, releaseNotes: e.target.value })} />
            </label>
            <label>
              Send to
              <select value={form.rolloutPercent} onChange={(e) => setForm({ ...form, rolloutPercent: e.target.value })}>
                {ROLLOUT_STEPS.map((p) => (
                  <option key={p} value={String(p)}>
                    {p}% of tills
                  </option>
                ))}
              </select>
            </label>
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: '0.4rem' }}>
              <input type="checkbox" checked={form.mandatory} onChange={(e) => setForm({ ...form, mandatory: e.target.checked })} />
              Mandatory
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!form.version.trim() || !form.downloadUrl.trim() || !form.sha512.trim()}
              onClick={() => void publish()}
            >
              Publish release
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h3>Published releases</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Version</th>
              <th>File</th>
              <th>Published</th>
              <th>Mandatory</th>
              <th>Rollout</th>
              <th>Active</th>
              <th>Notes</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data?.releases ?? []).map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>v{r.version}</strong>
                </td>
                <td>
                  <a href={r.downloadUrl} target="_blank" rel="noreferrer">
                    {r.fileName}
                  </a>
                </td>
                <td>{dayTime(r.publishedAt)}</td>
                <td>{r.mandatory ? 'Yes' : 'No'}</td>
                <td>
                  {isSuper ? (
                    <select
                      aria-label={`Rollout for v${r.version}`}
                      value={String(r.rolloutPercent)}
                      onChange={(e) => void setRollout(r, Number(e.target.value))}
                    >
                      {[...new Set([...ROLLOUT_STEPS, r.rolloutPercent])]
                        .sort((a, b) => a - b)
                        .map((p) => (
                          <option key={p} value={String(p)}>
                            {p}%
                          </option>
                        ))}
                    </select>
                  ) : (
                    `${r.rolloutPercent}%`
                  )}
                </td>
                <td>{r.active ? 'Active' : 'Inactive'}</td>
                <td>{r.releaseNotes ?? ''}</td>
                <td>
                  {isSuper && (
                    <button type="button" className="btn btn-outline" onClick={() => void toggleActive(r)}>
                      {r.active ? 'Deactivate' : 'Activate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {data && data.releases.length === 0 && (
              <tr>
                <td colSpan={8}>No POS releases published yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Till software versions</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Restaurant</th>
              <th>Till</th>
              <th>Status</th>
              <th>Installed version</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {(data?.tills ?? []).map((t) => {
              const outdated = data?.latestVersion && t.appVersion && !isWebsiteTill(t.appVersion) && t.appVersion !== data.latestVersion;
              const note = !outdated
                ? null
                : t.offeredLatest
                  ? ` (installing v${data?.latestVersion} when the till is free)`
                  : ` (not in the v${data?.latestVersion} rollout yet)`;
              return (
                <tr key={t.id}>
                  <td>{t.tenantName}</td>
                  <td>
                    {t.branchCode} / {t.code} ({t.name})
                  </td>
                  <td>{t.status}</td>
                  <td>
                    {t.appVersion ? `v${t.appVersion}` : 'Not reported yet'}
                    {note ? <span className="muted">{note}</span> : null}
                  </td>
                  <td>{dayTime(t.lastSeenAt)}</td>
                </tr>
              );
            })}
            {data && data.tills.length === 0 && (
              <tr>
                <td colSpan={5}>No tills yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
};

export default PlatformUpdatesPage;
