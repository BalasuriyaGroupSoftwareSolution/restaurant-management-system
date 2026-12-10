import { useEffect, useState } from 'react';
import { PlatformRole, type BackupSettingsSummary, type DatabaseBackupSummary } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { dayTime, errorText, usePlatformMe } from './platform';
import { PageHeader } from '../UI/ui';
import '../Menu/Menu.scss';

interface BackupsResponse {
  settings: BackupSettingsSummary;
  backups: DatabaseBackupSummary[];
}

const kbOrMb = (bytes: number | null) => {
  if (bytes === null) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

/**
 * Platform > Backups: automated daily PostgreSQL and tax-document backups
 * stored in S3-compatible object storage, with manual trigger and signed downloads.
 */
export const PlatformBackupsPage = () => {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [data, setData] = useState<BackupsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    dfApi<BackupsResponse>('get', '/platform/backups')
      .then((r) => live && (setData(r), setError(null)))
      .catch((e: unknown) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [tick]);

  const runNow = async () => {
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await dfApi<DatabaseBackupSummary>('post', '/platform/backups/run');
      setNotice(
        res.status === 'COMPLETED'
          ? `Backup completed (${res.method}, ${kbOrMb(res.databaseBytes)}, ${res.taxDocumentCount} tax documents).`
          : `Backup failed: ${res.error ?? 'Unknown error'}`,
      );
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRunning(false);
    }
  };

  const download = async (id: string, kind: 'db' | 'documents') => {
    try {
      const { url } = await dfApi<{ url: string; fileName: string }>('get', `/platform/backups/${id}/download?kind=${kind}`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <main className="container menu-page">
      <PageHeader eyebrow="Balasuriya Group" title="Backups" description="Automated backups of the cloud database and documents." />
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h3>Automated cloud database & document backups</h3>
            {data && (
              <p className="muted">
                Schedule: daily at 01:00 ({data.settings.timeZone}) · Automated runs:{' '}
                <strong>{data.settings.enabled ? 'Enabled' : 'Disabled (manual only)'}</strong> · Retention:{' '}
                <strong>{data.settings.retentionDays} days</strong> · S3 prefix: <code>{data.settings.prefix}/</code>
              </p>
            )}
          </div>
          {isSuper && (
            <button type="button" className="btn btn-primary" disabled={running} onClick={() => void runNow()}>
              {running ? 'Backing up...' : 'Run backup now'}
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <h3>Backup history</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Trigger</th>
              <th>Method</th>
              <th>Status</th>
              <th>Database</th>
              <th>Tax documents</th>
              <th>Duration</th>
              <th>Pruned</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data?.backups ?? []).map((b) => (
              <tr key={b.id}>
                <td>{dayTime(b.createdAt)}</td>
                <td>{b.trigger}</td>
                <td>{b.method}</td>
                <td>
                  <strong>{b.status}</strong>
                  {b.error ? <div className="muted">{b.error}</div> : null}
                </td>
                <td>
                  {b.databaseBytes !== null ? (
                    <>
                      {kbOrMb(b.databaseBytes)}
                      {b.databaseSha256 && <div className="muted">sha256: {b.databaseSha256.slice(0, 12)}...</div>}
                    </>
                  ) : (
                    ''
                  )}
                </td>
                <td>
                  {b.documentsBytes !== null ? (
                    <>
                      {b.taxDocumentCount} docs ({kbOrMb(b.documentsBytes)})
                    </>
                  ) : (
                    ''
                  )}
                </td>
                <td>{b.durationMs} ms</td>
                <td>{b.prunedCount}</td>
                <td>
                  {isSuper && b.status === 'COMPLETED' && (
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {b.databaseKey && (
                        <button type="button" className="btn btn-outline" onClick={() => void download(b.id, 'db')}>
                          Download DB
                        </button>
                      )}
                      {b.documentsKey && (
                        <button type="button" className="btn btn-outline" onClick={() => void download(b.id, 'documents')}>
                          Download docs
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {data && data.backups.length === 0 && (
              <tr>
                <td colSpan={9}>No backups recorded yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Restore instructions</h3>
        <p>
          To restore a PostgreSQL <code>.sql.gz</code> backup into a clean database and verify it:
        </p>
        <pre style={{ overflowX: 'auto', padding: '0.75rem', background: '#f5f5f5', borderRadius: '6px' }}>
          {`sha256sum dineflow-db-*.sql.gz\ngunzip -c dineflow-db-*.sql.gz | psql "$DATABASE_URL"`}
        </pre>
      </div>
    </main>
  );
};

export default PlatformBackupsPage;
