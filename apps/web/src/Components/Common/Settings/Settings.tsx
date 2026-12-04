import { useState, useRef, type FormEvent, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../Context/AuthContext';
import { APIManager } from '../../../API/ApiManager';
import { Avatar } from '../Avatar/Avatar';
import { SessionManager } from '../SessionManager/SessionManager';
import { COMMON_ROUTES } from '../Routes/definitions/common-routes.def';
import './Settings.scss';

export interface SettingsProps {
  dashboardPath?: string;
}

export const Settings = ({
  dashboardPath = `/${COMMON_ROUTES.DASHBOARD}`,
}: SettingsProps) => {
  const { user, updateUserProfile, logout } = useAuth();

  // Profile Edit State
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [shouldRemovePic, setShouldRemovePic] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);

  // Profile Pic File Selection
  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setProfileMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setProfileMessage({
        text: 'File size exceeds 10MB limit.',
        type: 'error',
      });
      return;
    }

    if (!file.type.startsWith('image/')) {
      setProfileMessage({
        text: 'Only image files are allowed.',
        type: 'error',
      });
      return;
    }

    setSelectedFile(file);
    setShouldRemovePic(false);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleRemovePhoto = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setShouldRemovePic(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    setProfileSaving(true);

    const updateParams: {
      firstName?: string;
      lastName?: string;
      profilePic?: File | null;
    } = {
      firstName,
      lastName,
    };

    if (selectedFile) {
      updateParams.profilePic = selectedFile;
    } else if (shouldRemovePic) {
      updateParams.profilePic = null;
    }

    const res = await updateUserProfile(updateParams);
    setProfileSaving(false);

    if (res.success) {
      setSelectedFile(null);
      setShouldRemovePic(false);
      setProfileMessage({
        text: 'Profile updated successfully!',
        type: 'success',
      });
    } else {
      setProfileMessage({
        text: res.message || 'Failed to update profile.',
        type: 'error',
      });
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);

    if (newPassword !== confirmPassword) {
      setPasswordMessage({
        text: 'New passwords do not match.',
        type: 'error',
      });
      return;
    }

    if (newPassword.length < 8) {
      setPasswordMessage({
        text: 'Password must be at least 8 characters long.',
        type: 'error',
      });
      return;
    }

    setPasswordSaving(true);
    try {
      const response = await APIManager.changePassword({
        currentPassword,
        newPassword,
      });
      setPasswordSaving(false);

      if (response.ok) {
        setPasswordMessage({
          text: 'Password updated successfully!',
          type: 'success',
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        const err = (await response.json().catch(() => ({}))) as {
          message?: string | string[];
        };
        const msg = Array.isArray(err.message)
          ? err.message.join(', ')
          : err.message || 'Failed to change password.';
        setPasswordMessage({ text: msg, type: 'error' });
      }
    } catch {
      setPasswordSaving(false);
      setPasswordMessage({
        text: 'Network connection failed.',
        type: 'error',
      });
    }
  };

  const isSocialAuth =
    user?.authProvider &&
    user.authProvider.toLowerCase() !== 'local';

  return (
    <div className="container">
      <div className="settings-header">
        <div>
          <h2>Account Settings</h2>
          <p className="dashboard-subtitle">
            Manage your personal profile, credentials, and active device sessions.
          </p>
        </div>
        <Link to={dashboardPath} className="btn btn-outline">
          &larr; Back to Dashboard
        </Link>
      </div>

      {/* Profile & Avatar Management */}
      <div className="card">
        <h3 className="section-title">Profile Information</h3>
        <p className="section-desc">
          Update your public profile photo and display name.
        </p>

        {profileMessage && (
          <div className={`alert alert-${profileMessage.type}`}>
            {profileMessage.text}
          </div>
        )}

        <form onSubmit={handleProfileSubmit} className="profile-form">
          <div className="profile-photo-row">
            <Avatar
              src={
                shouldRemovePic
                  ? null
                  : previewUrl || user?.profilePicUrl
              }
              firstName={firstName || user?.firstName}
              lastName={lastName || user?.lastName}
              size="xl"
            />
            <div className="profile-photo-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png, image/jpeg, image/webp, image/gif"
                onChange={handleFileChange}
                style={{ display: 'none' }}
                id="profile-pic-upload"
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose Photo
              </button>
              {(previewUrl || user?.profilePicUrl) && !shouldRemovePic && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleRemovePhoto}
                >
                  Remove Photo
                </button>
              )}
              <span className="profile-pic-hint">
                Max file size: 10MB. Accepted: JPG, PNG, WebP, GIF.
              </span>
            </div>
          </div>

          <div className="form-group" style={{ marginTop: '16px' }}>
            <label htmlFor="firstName">First Name</label>
            <input
              id="firstName"
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First Name"
            />
          </div>

          <div className="form-group">
            <label htmlFor="lastName">Last Name</label>
            <input
              id="lastName"
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last Name"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={profileSaving}
          >
            {profileSaving ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </form>
      </div>

      {/* Account Details View */}
      <div className="card">
        <h3 className="section-title">Account Details</h3>
        <p className="section-desc">
          System metadata and authentication configuration for your account.
        </p>

        <div className="table-responsive">
          <table>
            <tbody>
              <tr>
                <th className="col-label">User ID</th>
                <td><code>{user?.id}</code></td>
              </tr>
              <tr>
                <th>Email Address</th>
                <td>{user?.email}</td>
              </tr>
              <tr>
                <th>Account Status</th>
                <td>
                  <span className="badge badge-success">
                    {user?.status || 'Active'}
                  </span>
                </td>
              </tr>
              <tr>
                <th>Authentication Provider</th>
                <td>
                  <span className="badge badge-info">
                    {(user?.authProvider || 'Local').toUpperCase()}
                  </span>
                </td>
              </tr>
              <tr>
                <th>Created At</th>
                <td>
                  {user?.createdAt
                    ? new Date(user.createdAt).toLocaleString()
                    : 'N/A'}
                </td>
              </tr>
              <tr>
                <th>Password Last Updated</th>
                <td>
                  {user?.passwordLastUpdated
                    ? new Date(user.passwordLastUpdated).toLocaleString()
                    : 'Never'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Security / Password Change */}
      <div className="card">
        <h3 className="section-title">Security & Password</h3>
        <p className="section-desc">
          Update your account password to maintain system security.
        </p>

        {isSocialAuth ? (
          <div className="alert alert-info">
            Your account is authenticated via{' '}
            <strong>{user?.authProvider?.toUpperCase()}</strong>. To set or change a local password, you can use the password reset workflow.
          </div>
        ) : (
          <>
            {passwordMessage && (
              <div className={`alert alert-${passwordMessage.type}`}>
                {passwordMessage.text}
              </div>
            )}

            <form onSubmit={handlePasswordSubmit}>
              <div className="form-group">
                <label htmlFor="currentPassword">Current Password</label>
                <input
                  id="currentPassword"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              <div className="form-group">
                <label htmlFor="newPassword">New Password</label>
                <input
                  id="newPassword"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                />
              </div>

              <div className="form-group">
                <label htmlFor="confirmPassword">Confirm New Password</label>
                <input
                  id="confirmPassword"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={passwordSaving}
              >
                {passwordSaving ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </>
        )}
      </div>

      {/* Active Device Sessions */}
      <SessionManager />

      {/* Logout Action */}
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h4 style={{ margin: 0 }}>End Session</h4>
          <p style={{ color: '#64748b', fontSize: '13px', margin: 0 }}>
            Sign out of your account on this device.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => logout()}
        >
          Log Out
        </button>
      </div>
    </div>
  );
};

export default Settings;

