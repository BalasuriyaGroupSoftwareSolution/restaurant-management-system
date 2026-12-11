import { useEffect, useState } from 'react';
import { PlatformRole, type PosReleaseSummary } from '@dineflow/shared-types';
import { API_URL } from '../../../constants';
import { dfApi } from '../../../API/dineflowApi';
import { dayTime, errorText, usePlatformMe } from './platform';
import { PageHeader } from '../UI/ui';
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
}

interface ReleasesResponse {
  releases: PosReleaseSummary[];
  latestVersion: string | null;
  tills: FleetTill[];
}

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
      });
      setForm({ version: '', fileName: '', downloadUrl: '', sha512: '', sha256: '', sizeBytes: '', releaseNotes: '', mandatory: false });
      setNotice('POS release published. Tills will download and verify it automatically on their next check-in.');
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
          Tills automatically check <code>{API_URL}/pos-updates/latest</code> on every check-in, download the Windows installer in the
          background, verify its SHA-512 checksum, and let managers click <strong>Install & restart</strong> between orders.
        </p>
        <p className="muted">Latest active release: {data?.latestVersion ? `v${data.latestVersion}` : 'None published yet'}</p>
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
                <td colSpan={7}>No POS releases published yet.</td>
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
              const outdated = data?.latestVersion && t.appVersion && t.appVersion !== data.latestVersion;
              return (
                <tr key={t.id}>
                  <td>{t.tenantName}</td>
                  <td>
                    {t.branchCode} / {t.code} ({t.name})
                  </td>
                  <td>{t.status}</td>
                  <td>
                    {t.appVersion ? `v${t.appVersion}` : 'Not reported yet'}
                    {outdated ? <span className="muted"> (update to v{data?.latestVersion} available)</span> : null}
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
