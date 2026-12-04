import { useEffect, useState } from 'react';
import { useAuth } from '../../../Context/AuthContext';
import './SessionManager.scss';

export const SessionManager = () => {
  const { sessions, fetchSessions, revokeSession, revokeOtherSessions } = useAuth();
  const [loading, setLoading] = useState(false);
  const [revokingSid, setRevokingSid] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    fetchSessions();
  }, []);

  const handleRefresh = async () => {
    setLoading(true);
    await fetchSessions();
    setLoading(false);
  };

  const handleRevokeOne = async (sid: string) => {
    setRevokingSid(sid);
    setMessage(null);
    const ok = await revokeSession(sid);
    setRevokingSid(null);
    if (ok) {
      setMessage({ text: 'Session revoked successfully.', type: 'success' });
    } else {
      setMessage({ text: 'Failed to revoke session.', type: 'error' });
    }
  };

  const handleRevokeOthers = async () => {
    if (!window.confirm('Are you sure you want to log out of all other devices?')) {
      return;
    }
    setLoading(true);
    setMessage(null);
    const ok = await revokeOtherSessions();
    setLoading(false);
    if (ok) {
      setMessage({ text: 'All other sessions have been revoked.', type: 'success' });
    } else {
      setMessage({ text: 'Failed to revoke other sessions.', type: 'error' });
    }
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="card">
      <div className="session-header">
        <div>
          <h3>Active Device Sessions</h3>
          <p className="session-subtitle">
            Multi-device session isolation powered by Redis session tokens.
          </p>
        </div>
        <div className="session-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleRevokeOthers}
            disabled={loading || otherSessionsCount === 0}
          >
            Log Out Other Sessions ({otherSessionsCount})
          </button>
        </div>
      </div>

      {message && (
        <div className={`alert alert-${message.type}`}>
          {message.text}
        </div>
      )}

      {sessions.length === 0 ? (
        <p className="session-empty">No active sessions found.</p>
      ) : (
        <div className="table-responsive">
          <table>
            <thead>
              <tr>
                <th>Device / Browser</th>
                <th>IP Address</th>
                <th>Last Active</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.sid}>
                  <td>
                    <div className="session-ua">
                      {session.userAgent ? session.userAgent.slice(0, 45) + (session.userAgent.length > 45 ? '...' : '') : 'Unknown'}
                    </div>
                    <div className="session-sid">
                      SID: {session.sid.slice(0, 12)}...
                    </div>
                  </td>
                  <td>{session.ip || 'Unknown'}</td>
                  <td>{new Date(session.lastActiveAt || session.createdAt).toLocaleString()}</td>
                  <td>
                    {session.isCurrent ? (
                      <span className="badge badge-success">Current Session</span>
                    ) : (
                      <span className="badge badge-info">Active Remote</span>
                    )}
                  </td>
                  <td>
                    {session.isCurrent ? (
                      <span className="session-current-text">Current Device</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline btn-revoke"
                        disabled={revokingSid === session.sid}
                        onClick={() => handleRevokeOne(session.sid)}
                      >
                        {revokingSid === session.sid ? 'Revoking...' : 'Revoke'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SessionManager;
