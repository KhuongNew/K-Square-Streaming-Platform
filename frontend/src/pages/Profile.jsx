import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import ArtistLinks from '../components/ArtistLinks';
import apiClient, { cacheBustedApiUrl } from '../services/apiClient';
import { normalizeArtist, normalizeMediaItem } from '../services/catalogApi';
import { getCurrentUserSubscription } from '../services/paymentApi';
import {
  listFavorites,
  listFollowedArtists,
  listMyPlaylists,
  listRecentlyPlayed
} from '../services/userLibraryApi';
import '../assets/css/profile.css';

const DEFAULT_AVATAR = '/default_user_image.svg';

function Profile() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ displayName: '', bio: '' });
  const [isEditing, setIsEditing] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(DEFAULT_AVATAR);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const [counts, setCounts] = useState({ favorites: 0, recent: 0, playlists: 0, following: 0 });
  const [recentTracks, setRecentTracks] = useState([]);
  const [followedArtists, setFollowedArtists] = useState([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState('');

  const fileInputRef = useRef(null);
  const recentSectionRef = useRef(null);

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
      setUser({ ...authUser, ...mergedProfile });
      setForm({
        displayName: nextProfile.displayName || '',
        bio: nextProfile.bio || ''
      });
      setAvatarUrl(
        nextProfile.hasAvatar
          ? cacheBustedApiUrl('/api/auth/profile/avatar', nextProfile.updatedAt || Date.now())
          : DEFAULT_AVATAR
      );
    } catch (requestError) {
      setError(requestError.message || 'Không thể tải thông tin hồ sơ.');
    } finally {
      setLoading(false);
    }
  }

  async function loadLibrarySummary() {
    if (!accessToken) return;
    setRecentLoading(true);
    setRecentError('');
    try {
      const [favRes, plRes, recentRes, followRes] = await Promise.all([
        listFavorites({ limit: 1 }).catch(() => ({ pagination: { total: 0 }, total: 0 })),
        listMyPlaylists({ limit: 1 }).catch(() => ({ pagination: { total: 0 }, total: 0 })),
        listRecentlyPlayed(12),
        listFollowedArtists({ limit: 6 }).catch(() => ({ items: [], pagination: { total: 0 } }))
      ]);
      const favTotal = Number(favRes?.pagination?.total ?? favRes?.total ?? (favRes?.items?.length || 0));
      const plTotal = Number(plRes?.pagination?.total ?? plRes?.total ?? (plRes?.items?.length || 0));
      const recItems = (recentRes?.items || []).map(normalizeMediaItem);
      const recTotal = Number(recentRes?.total ?? recItems.length);
      const folItems = (followRes?.items || []).map(normalizeArtist);
      const folTotal = Number(followRes?.pagination?.total ?? folItems.length);
      setCounts({ favorites: favTotal, recent: recTotal, playlists: plTotal, following: folTotal });
      setRecentTracks(recItems);
      setFollowedArtists(folItems);
    } catch (err) {
      setRecentError(err?.message || 'Không thể tải danh sách nghe gần đây.');
    } finally {
      setRecentLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
    loadLibrarySummary();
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
      setError('Ảnh đại diện chỉ hỗ trợ định dạng JPEG, PNG hoặc WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Ảnh đại diện không được vượt quá 2 MB.');
      return;
    }
    setError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function cancelAvatarSelection() {
    setSelectedFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function saveProfile(event) {
    event?.preventDefault();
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
      notify('Đã cập nhật hồ sơ thành công.', 'success');
    } catch (requestError) {
      setError(requestError.message || 'Không thể cập nhật hồ sơ.');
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
      cancelAvatarSelection();
      notify('Đã cập nhật ảnh đại diện.', 'success');
    } catch (requestError) {
      setError(requestError.message || 'Không thể tải lên ảnh đại diện.');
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
      cancelAvatarSelection();
      notify('Đã gỡ ảnh đại diện.', 'success');
    } catch (requestError) {
      setError(requestError.message || 'Không thể xóa ảnh đại diện.');
    } finally {
      setWorking(false);
    }
  }

  function handlePlayRecentTrack(track) {
    const hasPremiumAccess = Boolean(profile?.isPremium || profile?.role === 'ADMIN' || profile?.roles?.includes('ADMIN'));
    if (track.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    if (String(currentSong?.id) === String(track.id)) {
      setPlaying(!isPlaying);
      return;
    }
    const playable = recentTracks.filter((item) => !item.isPremium || hasPremiumAccess);
    playSong(track, playable.length ? playable : [track]);
  }

  if (loading) {
    return (
      <div className="pf-page">
        <div className="pf-state-card">Đang tải hồ sơ của bạn...</div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="pf-page">
        <div className="pf-state-card pf-state-card--error">
          <p>{error || 'Không tìm thấy thông tin hồ sơ.'}</p>
          <button type="button" className="pf-btn pf-btn--primary" onClick={loadProfile}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  const isAdmin = profile.role === 'ADMIN' || profile.roles?.includes('ADMIN');
  const displayName = profile.displayName || profile.email?.split('@')[0] || 'Người dùng';
  const badgeLabel = isAdmin ? 'Quản trị' : profile.isPremium ? 'Premium' : 'Miễn phí';
  const badgeVariant = isAdmin ? 'admin' : profile.isPremium ? 'premium' : 'free';

  return (
    <div className="pf-page">
      {error && <div className="pf-alert pf-alert--error">{error}</div>}

      {/* ─── HEADER HỒ SƠ ─── */}
      <section className="pf-hero-card">
        <div className="pf-avatar-col">
          <div className="pf-avatar-box">
            <img
              src={previewUrl || avatarUrl}
              alt={displayName}
              className="pf-avatar-img"
              onError={(event) => { event.currentTarget.src = DEFAULT_AVATAR; }}
            />
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: 'none' }}
              accept=".jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="pf-camera-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Đổi ảnh đại diện"
              aria-label="Đổi ảnh đại diện"
              disabled={working}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </button>
          </div>

          {selectedFile ? (
            <div className="pf-avatar-confirm">
              <button type="button" className="pf-btn pf-btn--primary pf-btn--sm" onClick={uploadAvatar} disabled={working}>
                {working ? 'Đang lưu...' : 'Lưu ảnh'}
              </button>
              <button type="button" className="pf-btn pf-btn--ghost pf-btn--sm" onClick={cancelAvatarSelection} disabled={working}>
                Hủy
              </button>
            </div>
          ) : profile.hasAvatar ? (
            <button type="button" className="pf-text-danger-btn" onClick={deleteAvatar} disabled={working}>
              Gỡ ảnh đại diện
            </button>
          ) : null}
        </div>

        <div className="pf-identity-col">
          {!isEditing ? (
            <>
              <div className="pf-name-row">
                <h1 className="pf-display-name">{displayName}</h1>
                <span className={`pf-plan-pill pf-plan-pill--${badgeVariant}`}>{badgeLabel}</span>
              </div>
              <p className="pf-bio">
                {profile.bio || 'Chưa có giới thiệu bản thân. Hãy thêm vài dòng mô tả gu âm nhạc của bạn.'}
              </p>
              <div className="pf-hero-actions">
                <button type="button" className="pf-btn pf-btn--outline" onClick={() => setIsEditing(true)}>
                  Sửa hồ sơ
                </button>
                <Link to="/settings" className="pf-btn pf-btn--ghost">
                  Cài đặt
                </Link>
              </div>
            </>
          ) : (
            <form className="pf-edit-form" onSubmit={saveProfile}>
              <div className="pf-field">
                <label htmlFor="pf-display-name">Tên hiển thị</label>
                <input
                  id="pf-display-name"
                  type="text"
                  value={form.displayName}
                  onChange={(event) => setForm((cur) => ({ ...cur, displayName: event.target.value }))}
                  maxLength={50}
                  placeholder="Nhập tên hiển thị"
                />
              </div>
              <div className="pf-field">
                <label htmlFor="pf-bio-input">Giới thiệu</label>
                <textarea
                  id="pf-bio-input"
                  value={form.bio}
                  onChange={(event) => setForm((cur) => ({ ...cur, bio: event.target.value }))}
                  maxLength={160}
                  rows={3}
                  placeholder="Chia sẻ đôi nét về gu âm nhạc của bạn..."
                />
              </div>
              <div className="pf-hero-actions">
                <button type="submit" className="pf-btn pf-btn--primary" disabled={working}>
                  {working ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
                <button
                  type="button"
                  className="pf-btn pf-btn--ghost"
                  onClick={() => {
                    setForm({ displayName: profile.displayName || '', bio: profile.bio || '' });
                    setIsEditing(false);
                  }}
                  disabled={working}
                >
                  Hủy
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* ─── 3 Ô TRUY CẬP NHANH ─── */}
      <section className="pf-quick-grid" aria-label="Truy cập nhanh">
        <button type="button" className="pf-quick-card" onClick={() => navigate('/library/favorites')}>
          <div className="pf-quick-icon pf-quick-icon--pink">
            <img src="/hearted.svg" alt="" />
          </div>
          <div className="pf-quick-text">
            <strong>Yêu thích</strong>
            <span>{counts.favorites.toLocaleString('vi-VN')} bài hát</span>
          </div>
          <span className="pf-quick-arrow" aria-hidden="true">›</span>
        </button>

        <button
          type="button"
          className="pf-quick-card"
          onClick={() => recentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <div className="pf-quick-icon pf-quick-icon--violet">
            <img src="/Play.svg" alt="" />
          </div>
          <div className="pf-quick-text">
            <strong>Nghe gần đây</strong>
            <span>{counts.recent.toLocaleString('vi-VN')} bài hát</span>
          </div>
          <span className="pf-quick-arrow" aria-hidden="true">›</span>
        </button>

        <button type="button" className="pf-quick-card" onClick={() => navigate('/library/playlists')}>
          <div className="pf-quick-icon pf-quick-icon--cyan">
            <img src="/playlist.svg" alt="" />
          </div>
          <div className="pf-quick-text">
            <strong>Playlist</strong>
            <span>{counts.playlists.toLocaleString('vi-VN')} danh sách phát</span>
          </div>
          <span className="pf-quick-arrow" aria-hidden="true">›</span>
        </button>

        <button type="button" className="pf-quick-card" onClick={() => navigate('/library')}>
          <div className="pf-quick-icon pf-quick-icon--pink">
            <img src="/artist.svg" alt="" />
          </div>
          <div className="pf-quick-text">
            <strong>Đang theo dõi</strong>
            <span>{counts.following.toLocaleString('vi-VN')} nghệ sĩ</span>
          </div>
          <span className="pf-quick-arrow" aria-hidden="true">›</span>
        </button>
      </section>

      {followedArtists.length > 0 && (
        <section className="pf-recent-section" style={{ marginBottom: '28px' }}>
          <div className="pf-section-head">
            <h2>Nghệ sĩ đang theo dõi</h2>
            <button type="button" className="pf-link-btn" onClick={() => navigate('/library')}>
              Xem tất cả →
            </button>
          </div>
          <div className="home-artists-grid-6">
            {followedArtists.map((artist) => (
              <div
                key={artist.id}
                className="home-artist-card"
                onClick={() => navigate(`/artists/${artist.id}`)}
              >
                <div className="home-artist-avatar-wrap" style={{ width: '88px', height: '88px' }}>
                  <img
                    src={artist.avatarUrl}
                    alt={artist.name}
                    className="home-artist-avatar"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/default_user_image.svg'; }}
                  />
                </div>
                <h3 className="home-artist-name" title={artist.name}>{artist.name}</h3>
                <p className="home-artist-followers" style={{ marginBottom: 0 }}>
                  {Number(artist.followerCount || 0).toLocaleString('vi-VN')} người theo dõi
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ─── HÀNG BÌA BÀI HÁT NGHE GẦN ĐÂY ─── */}
      <section className="pf-recent-section" ref={recentSectionRef}>
        <div className="pf-section-head">
          <h2>Nghe gần đây</h2>
          {recentTracks.length > 0 && (
            <button
              type="button"
              className="pf-link-btn"
              onClick={() => handlePlayRecentTrack(recentTracks[0])}
            >
              Phát tất cả
            </button>
          )}
        </div>

        {recentLoading ? (
          <div className="pf-recent-grid">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="pf-recent-skeleton">
                <div className="pf-skeleton-cover" />
                <div className="pf-skeleton-line" />
                <div className="pf-skeleton-line pf-skeleton-line--short" />
              </div>
            ))}
          </div>
        ) : recentError ? (
          <div className="pf-state-card pf-state-card--error">
            <p>{recentError}</p>
            <button type="button" className="pf-btn pf-btn--outline" onClick={loadLibrarySummary}>
              Thử lại
            </button>
          </div>
        ) : recentTracks.length === 0 ? (
          <div className="pf-state-card">
            <p>Bạn chưa nghe bài hát nào gần đây.</p>
            <button type="button" className="pf-btn pf-btn--primary" onClick={() => navigate('/discover')}>
              Khám phá nhạc ngay
            </button>
          </div>
        ) : (
          <div className="pf-recent-grid">
            {recentTracks.map((track) => {
              const isTrackPlaying = String(currentSong?.id) === String(track.id) && isPlaying;
              return (
                <div
                  key={track.id}
                  className="pf-recent-card"
                  onClick={() => navigate(`/media/${track.id}`)}
                >
                  <div className="pf-recent-cover-wrap">
                    <img
                      src={track.cover}
                      alt={track.title}
                      className="pf-recent-cover"
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = '/album.svg';
                      }}
                    />
                    <button
                      type="button"
                      className={`pf-recent-play-btn ${isTrackPlaying ? 'is-active' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handlePlayRecentTrack(track);
                      }}
                      title={isTrackPlaying ? 'Tạm dừng' : 'Phát bài hát'}
                      aria-label={isTrackPlaying ? 'Tạm dừng' : 'Phát bài hát'}
                    >
                      <img src={isTrackPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                    </button>
                  </div>
                  <h3 className="pf-recent-title" title={track.title}>{track.title}</h3>
                  <p className="pf-recent-artist" onClick={(event) => event.stopPropagation()}>
                    <ArtistLinks artists={track.artistLinks} fallback={track.artist} />
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default Profile;
