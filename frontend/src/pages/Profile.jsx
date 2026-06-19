import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import useAuthStore from '../store/authStore';
import apiClient, { resolveApiUrl } from '../services/apiClient';
import '../assets/css/profile.css';

const DEFAULT_AVATAR = '/default_user_image.svg';

function Profile() {
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const setUser = useAuthStore((state) => state.setUser);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ displayName: '', bio: '' });
  const [isEditing, setIsEditing] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(DEFAULT_AVATAR);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  async function loadProfile() {
    if (!accessToken) {
      navigate('/login');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/api/auth/profile');
      const nextProfile = response.data.data.profile;
      setProfile(nextProfile);
      setUser(nextProfile);
      setForm({
        displayName: nextProfile.displayName || '',
        bio: nextProfile.bio || ''
      });
      setAvatarUrl(nextProfile.hasAvatar ? resolveApiUrl('/api/auth/profile/avatar') : DEFAULT_AVATAR);
    } catch (requestError) {
      setError(requestError.message || 'Could not load profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError('Avatar must be JPEG, PNG, or WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Avatar must be 2 MiB or smaller.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function saveProfile() {
    setWorking(true);
    setError('');
    try {
      const response = await apiClient.patch('/api/auth/profile', {
        displayName: form.displayName.trim() || null,
        bio: form.bio.trim() || null
      });
      const nextProfile = response.data.data.profile;
      setProfile(nextProfile);
      setUser(nextProfile);
      setIsEditing(false);
    } catch (requestError) {
      setError(requestError.message || 'Could not update profile.');
    } finally {
      setWorking(false);
    }
  }

  async function uploadAvatar() {
    if (!selectedFile) return;
    setWorking(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('avatar', selectedFile);
      const response = await apiClient.post('/api/auth/profile/avatar', formData);
      const nextProfile = response.data.data.profile;
      setProfile(nextProfile);
      setUser(nextProfile);
      setAvatarUrl(resolveApiUrl('/api/auth/profile/avatar'));
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    } catch (requestError) {
      setError(requestError.message || 'Could not upload avatar.');
    } finally {
      setWorking(false);
    }
  }

  async function deleteAvatar() {
    setWorking(true);
    setError('');
    try {
      const response = await apiClient.delete('/api/auth/profile/avatar');
      const nextProfile = response.data.data.profile;
      setProfile(nextProfile);
      setUser(nextProfile);
      setAvatarUrl(DEFAULT_AVATAR);
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    } catch (requestError) {
      setError(requestError.message || 'Could not delete avatar.');
    } finally {
      setWorking(false);
    }
  }

  if (loading) return <div className="profile-loading">Loading profile...</div>;
  if (!profile) return <div className="profile-error">{error || 'Profile not found.'}</div>;

  const isAdmin = profile.role === 'ADMIN' || profile.roles?.includes('ADMIN');
  const roleTitle = isAdmin ? 'Admin' : profile.isPremium ? 'Premium' : 'Free Plan';
  const roleClass = isAdmin ? 'admin' : profile.isPremium ? 'premium' : 'free';

  return (
    <div className="profile-container">
      {error && <div className="profile-error">{error}</div>}

      <div className="profile-left">
        <div className="avatar-section">
          <div className="avatar-wrapper">
            <img
              src={previewUrl || avatarUrl}
              alt="User Avatar"
              className="avatar-image"
              onError={(event) => { event.currentTarget.src = DEFAULT_AVATAR; }}
            />
          </div>
          <div className="avatar-actions">
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: 'none' }}
              accept=".jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
            />
            <button className="btn-avatar-select" onClick={() => fileInputRef.current.click()}>
              Choose Avatar
            </button>
            {selectedFile && (
              <button className="btn-avatar-upload" onClick={uploadAvatar} disabled={working}>
                Upload Avatar
              </button>
            )}
            {profile.hasAvatar && (
              <button className="btn-avatar-delete" onClick={deleteAvatar} disabled={working}>
                Delete Avatar
              </button>
            )}
          </div>
        </div>

        <div className="profile-info">
          <p className="profile-email">{profile.email}</p>
          <span className={`profile-role-badge ${roleClass}`}>{roleTitle}</span>

          {!isEditing ? (
            <>
              <h2 className="profile-name">{profile.displayName || profile.email}</h2>
              <p className="profile-bio">{profile.bio || 'No bio yet.'}</p>
              <button className="btn-edit-toggle" onClick={() => setIsEditing(true)}>Edit profile</button>
            </>
          ) : (
            <div className="edit-profile-form">
              <div className="form-group">
                <label>Display Name:</label>
                <input
                  type="text"
                  value={form.displayName}
                  onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))}
                  maxLength={50}
                />
              </div>
              <div className="form-group">
                <label>Bio:</label>
                <textarea
                  value={form.bio}
                  onChange={(event) => setForm((current) => ({ ...current, bio: event.target.value }))}
                  maxLength={160}
                  rows={3}
                />
              </div>
              <div className="edit-form-buttons">
                <button className="btn-save-changes" onClick={saveProfile} disabled={working}>Save</button>
                <button className="btn-cancel-changes" onClick={() => setIsEditing(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="profile-right-card">
        <div className="plan-details-wrapper">
          <div className={`plan-icon-container ${roleClass}`}>
            <img src={isAdmin ? '/acc-admin.svg' : profile.isPremium ? '/acc-pre.svg' : '/acc-free.svg'} alt="" className="plan-icon" />
          </div>
          <div className="plan-text-info">
            <p className="plan-label">Current Plan</p>
            <h3 className={`plan-title ${roleClass}`}>{roleTitle}</h3>
            <p className="plan-desc">{isAdmin ? 'System administration access' : 'Manage listening access and billing.'}</p>
          </div>
        </div>
        <div className="plan-actions">
          <button className="btn-manage-plan" onClick={() => navigate(isAdmin ? '/admin/media' : '/plans')}>
            {isAdmin ? 'Dashboard' : 'Manage Plan'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Profile;
