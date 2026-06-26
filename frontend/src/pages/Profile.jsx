import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import useAuthStore from '../store/authStore';
import apiClient, { cacheBustedApiUrl } from '../services/apiClient';
import { changePassword } from '../services/authApi';
import { getCurrentUserSubscription } from '../services/paymentApi';
import { formatDate } from '../utils/formatters';
import '../assets/css/profile.css';

const DEFAULT_AVATAR = '/default_user_image.svg';

function Profile() {
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ displayName: '', bio: '' });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [isEditing, setIsEditing] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(DEFAULT_AVATAR);
  const [subscription, setSubscription] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [passwordWorking, setPasswordWorking] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState({ type: '', message: '' });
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
      let nextSubscription = null;
      try {
        nextSubscription = await getCurrentUserSubscription();
      } catch {
        nextSubscription = null;
      }
      const isPremium = Boolean(
        nextSubscription
        && nextSubscription.status === 'ACTIVE'
        && String(nextSubscription.plan_code || '').toUpperCase().startsWith('PREMIUM')
      );
      const mergedProfile = {
        ...nextProfile,
        isPremium,
        roles: isPremium && !nextProfile.roles?.includes('PREMIUM')
          ? [...(nextProfile.roles || []), 'PREMIUM']
          : nextProfile.roles
      };
      setProfile(mergedProfile);
      setSubscription(nextSubscription);
      setUser({ ...authUser, ...mergedProfile });
      setForm({
        displayName: nextProfile.displayName || '',
        bio: nextProfile.bio || ''
      });
      setAvatarUrl(nextProfile.hasAvatar ? cacheBustedApiUrl('/api/auth/profile/avatar', nextProfile.updatedAt || Date.now()) : DEFAULT_AVATAR);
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
      const mergedProfile = { ...profile, ...nextProfile };
      setProfile(mergedProfile);
      setUser({ ...authUser, ...mergedProfile });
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
      const mergedProfile = { ...profile, ...nextProfile, hasAvatar: true };
      setProfile(mergedProfile);
      setUser({ ...authUser, ...mergedProfile });
      setAvatarUrl(cacheBustedApiUrl('/api/auth/profile/avatar', Date.now()));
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
      const mergedProfile = { ...profile, ...nextProfile, hasAvatar: false };
      setProfile(mergedProfile);
      setUser({ ...authUser, ...mergedProfile });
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

  async function submitPasswordChange(event) {
    event.preventDefault();
    setPasswordStatus({ type: '', message: '' });

    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      setPasswordStatus({ type: 'error', message: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
      return;
    }
    if (passwordForm.newPassword.length < 8) {
      setPasswordStatus({ type: 'error', message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' });
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordStatus({ type: 'error', message: 'Mật khẩu xác nhận không khớp.' });
      return;
    }

    setPasswordWorking(true);
    try {
      const result = await changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setPasswordStatus({
        type: 'success',
        message: result?.message || 'Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.'
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      window.setTimeout(() => {
        clearSession();
        navigate('/login');
      }, 900);
    } catch (requestError) {
      setPasswordStatus({
        type: 'error',
        message: requestError.message || 'Không đổi được mật khẩu.'
      });
    } finally {
      setPasswordWorking(false);
    }
  }

  if (loading) return <div className="profile-loading">Loading profile...</div>;
  if (!profile) return <div className="profile-error">{error || 'Profile not found.'}</div>;

  const isAdmin = profile.role === 'ADMIN' || profile.roles?.includes('ADMIN');
  const roleTitle = isAdmin ? 'Admin' : profile.isPremium ? 'Premium' : 'Free Plan';
  const roleClass = isAdmin ? 'admin' : profile.isPremium ? 'premium' : 'free';
  const displayName = profile.displayName || profile.email?.split('@')[0] || 'User';
  const planName = isAdmin
    ? 'Admin Access'
    : subscription?.plan_name || (profile.isPremium ? 'Premium Plan' : 'Free Plan');
  const planCode = isAdmin ? 'ADMIN' : subscription?.plan_code || (profile.isPremium ? 'PREMIUM' : 'FREE');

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
              <h2 className="profile-name">{displayName}</h2>
              <p className="profile-bio">{profile.bio || 'No bio yet.'}</p>
              <div className="profile-stats-meta">
                <span className="stat-item">ID <strong>{profile.id}</strong></span>
                <span className="stat-item">Joined <strong>{formatDate(profile.createdAt)}</strong></span>
                <span className="stat-item">Updated <strong>{formatDate(profile.updatedAt)}</strong></span>
              </div>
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
            <h3 className={`plan-title ${roleClass}`}>{planName}</h3>
            <p className="plan-desc">
              {isAdmin ? 'System administration access' : `${planCode} account status from payment service.`}
            </p>
          </div>
        </div>
        <div className="plan-actions">
          <button className="btn-manage-plan" onClick={() => navigate(isAdmin ? '/admin/media' : '/plans')}>
            {isAdmin ? 'Dashboard' : 'Manage Plan'}
          </button>
          {!isAdmin && (
            <div className="renew-info">
              <p className="renew-label">{subscription ? 'Current period ends' : 'Subscription'}</p>
              <p className={`renew-date ${roleClass}`}>
                {subscription ? formatDate(subscription.current_period_end) : 'No active paid plan'}
              </p>
            </div>
          )}
        </div>
      </div>
      <section className="profile-details-grid">
        <div className="profile-detail-card">
          <span>Email</span>
          <strong>{profile.email}</strong>
        </div>
        <div className="profile-detail-card">
          <span>Xác nhận email</span>
          <strong>{profile.emailVerifiedAt ? 'Đã xác nhận' : 'Chưa xác nhận'}</strong>
        </div>
        <div className="profile-detail-card">
          <span>Account role</span>
          <strong>{roleTitle}</strong>
        </div>
        <div className="profile-detail-card">
          <span>Avatar</span>
          <strong>{profile.hasAvatar ? 'Uploaded' : 'Default'}</strong>
        </div>
        <div className="profile-detail-card">
          <span>Billing source</span>
          <strong>{subscription?.provider_reference || subscription?.source_order_id || 'Not available'}</strong>
        </div>
      </section>

      <section className="profile-security-card">
        <div>
          <p className="profile-security-kicker">Bảo mật</p>
          <h3>Đổi mật khẩu</h3>
          <p>Mật khẩu mới cần có ít nhất 8 ký tự. Sau khi đổi, bạn sẽ cần đăng nhập lại.</p>
        </div>
        <form className="profile-password-form" onSubmit={submitPasswordChange}>
          <div className="form-group">
            <label htmlFor="current-password">Mật khẩu hiện tại</label>
            <input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={passwordForm.currentPassword}
              onChange={(event) => setPasswordForm((current) => ({
                ...current,
                currentPassword: event.target.value
              }))}
            />
          </div>
          <div className="form-group">
            <label htmlFor="new-password">Mật khẩu mới</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(event) => setPasswordForm((current) => ({
                ...current,
                newPassword: event.target.value
              }))}
            />
          </div>
          <div className="form-group">
            <label htmlFor="confirm-new-password">Xác nhận mật khẩu mới</label>
            <input
              id="confirm-new-password"
              type="password"
              autoComplete="new-password"
              value={passwordForm.confirmPassword}
              onChange={(event) => setPasswordForm((current) => ({
                ...current,
                confirmPassword: event.target.value
              }))}
            />
          </div>
          {passwordStatus.message && (
            <p className={`profile-password-status ${passwordStatus.type}`} role="status">
              {passwordStatus.message}
            </p>
          )}
          <button className="btn-save-changes" type="submit" disabled={passwordWorking}>
            {passwordWorking ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
          </button>
        </form>
      </section>
    </div>
  );
}

export default Profile;
