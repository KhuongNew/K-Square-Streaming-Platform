import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { useToast } from '../components/ToastProvider';
import { normalizeArtist, normalizeMediaItem } from '../services/catalogApi';
import { resolveApiUrl } from '../services/apiClient';
import {
  listFavorites,
  listFollowedArtists,
  listMyPlaylists,
  listSavedPlaylists,
  unfollowArtist
} from '../services/userLibraryApi';
import '../assets/css/library.css';

export default function Library() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);

  const [favorites, setFavorites] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [playlistsTotal, setPlaylistsTotal] = useState(0);
  const [savedPlaylists, setSavedPlaylists] = useState([]);
  const [followedArtists, setFollowedArtists] = useState([]);
  const [followedTotal, setFollowedTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadLibrary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [favRes, myPlRes, savedPlRes, followRes] = await Promise.allSettled([
        listFavorites({ limit: 5, offset: 0 }),
        listMyPlaylists({ limit: 6, offset: 0 }),
        listSavedPlaylists({ limit: 6, offset: 0 }),
        listFollowedArtists({ limit: 6, offset: 0 })
      ]);

      if (favRes.status === 'fulfilled') {
        setFavorites((favRes.value.items || []).map((item) => {
          const norm = normalizeMediaItem(item);
          return { ...norm, cover: norm.image };
        }));
      }
      if (myPlRes.status === 'fulfilled') {
        setPlaylists((myPlRes.value.items || []).map((pl) => ({
          ...pl,
          cover: resolveApiUrl(pl.coverUrl) || '/album.svg'
        })));
        setPlaylistsTotal(myPlRes.value.pagination?.total ?? myPlRes.value.items?.length ?? 0);
      }
      if (savedPlRes.status === 'fulfilled') {
        setSavedPlaylists((savedPlRes.value.items || []).map((pl) => ({
          ...pl,
          cover: resolveApiUrl(pl.coverUrl) || '/album.svg'
        })));
      }
      if (followRes.status === 'fulfilled') {
        setFollowedArtists((followRes.value.items || []).map(normalizeArtist));
        setFollowedTotal(followRes.value.pagination?.total ?? followRes.value.items?.length ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { loadLibrary(); }, [loadLibrary]);

  const handleUnfollow = async (e, artist) => {
    e.stopPropagation();
    try {
      await unfollowArtist(artist.id);
      setFollowedArtists((prev) => prev.filter((a) => a.id !== artist.id));
      setFollowedTotal((n) => Math.max(0, n - 1));
      notify(`Đã bỏ theo dõi ${artist.name}`, 'success');
    } catch (err) {
      notify(err?.message || 'Không thể bỏ theo dõi', 'error');
    }
  };

  if (!user) {
    return (
      <div className="lib-page">
        <div className="lib-container">
          <div className="lib-auth-required">
            <img src="/lock.svg" alt="" className="lib-state__icon-img" />
            <h2>Vui lòng đăng nhập</h2>
            <p>Để truy cập thư viện cá nhân của bạn</p>
            <button type="button" className="lib-btn lib-btn--pink" onClick={() => navigate('/login')}>
              Đăng nhập
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="lib-page">
      <div className="lib-container">
        <div className="lib-header">
          <h1 className="lib-page-title">Thư Viện Của Tôi</h1>
          <p className="lib-page-subtitle">Quản lý bài hát yêu thích, nghệ sĩ đang theo dõi và danh sách phát của bạn</p>
        </div>

        {/* 1. Yêu thích gần đây */}
        {!loading && favorites.length > 0 && (
          <div className="lib-shortcut">
            <h3 className="lib-shortcut__title">Yêu thích gần đây</h3>
            <div className="lib-shortcut__items">
              {favorites.map((fav) => (
                <button
                  type="button"
                  key={fav.id}
                  className="lib-shortcut__item"
                  onClick={() => navigate(`/media/${fav.id}`)}
                >
                  <img
                    src={fav.cover}
                    alt={fav.title}
                    className="lib-shortcut__cover"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <div className="lib-shortcut__info">
                    <p className="lib-shortcut__name" title={fav.title}>{fav.title}</p>
                    <p className="lib-shortcut__artist">{fav.artist}</p>
                  </div>
                </button>
              ))}
            </div>
            <button type="button" className="lib-shortcut__link" onClick={() => navigate('/library/favorites')}>
              Xem tất cả yêu thích →
            </button>
          </div>
        )}

        {/* 2. Nghệ sĩ đang theo dõi */}
        <section className="lib-section">
          <div className="lib-section__header">
            <div>
              <h2 className="lib-section__title">Nghệ Sĩ Đang Theo Dõi</h2>
              {followedTotal > 0 && (
                <p className="lib-section__subtitle">Bạn đang theo dõi {followedTotal} nghệ sĩ</p>
              )}
            </div>
            <button type="button" className="lib-btn lib-btn--outline" onClick={() => navigate('/artists')}>
              Khám phá thêm nghệ sĩ
            </button>
          </div>

          {loading ? (
            <div className="home-artists-grid-6">
              {Array(6).fill(0).map((_, i) => <div key={i} className="home-card-skeleton" style={{ height: '210px' }} />)}
            </div>
          ) : followedArtists.length === 0 ? (
            <div className="lib-empty">
              <img src="/artist.svg" alt="" className="lib-state__icon-img" />
              <p className="lib-empty__text">Bạn chưa theo dõi nghệ sĩ nào.</p>
              <button type="button" className="lib-btn lib-btn--pink" onClick={() => navigate('/artists')}>
                Tìm nghệ sĩ yêu thích
              </button>
            </div>
          ) : (
            <div className="home-artists-grid-6">
              {followedArtists.map((artist) => (
                <div
                  key={artist.id}
                  className="home-artist-card"
                  onClick={() => navigate(`/artists/${artist.id}`)}
                >
                  <div className="home-artist-avatar-wrap">
                    <img
                      src={artist.avatarUrl}
                      alt={artist.name}
                      className="home-artist-avatar"
                      loading="lazy"
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/default_user_image.svg'; }}
                    />
                  </div>
                  <h3 className="home-artist-name" title={artist.name}>{artist.name}</h3>
                  <p className="home-artist-followers">
                    {Number(artist.followerCount || 0).toLocaleString('vi-VN')} người theo dõi
                  </p>
                  <button
                    type="button"
                    className="home-follow-btn is-following"
                    onClick={(e) => handleUnfollow(e, artist)}
                  >
                    Đang theo dõi
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Playlist của bạn */}
        <section className="lib-section">
          <div className="lib-section__header">
            <div>
              <h2 className="lib-section__title">Playlist Của Bạn</h2>
              {playlistsTotal > 0 && <p className="lib-section__subtitle">Tổng cộng {playlistsTotal} playlist</p>}
            </div>
            <button
              type="button"
              className="lib-btn lib-btn--pink"
              onClick={() => navigate('/library/playlists', { state: { openCreate: true } })}
            >
              + Tạo Playlist
            </button>
          </div>

          {loading ? (
            <div className="lib-playlists-grid">
              {Array(3).fill(0).map((_, i) => (
                <div key={i} className="lib-playlist-skeleton">
                  <div className="lib-playlist-skeleton__cover" />
                  <div className="lib-playlist-skeleton__line" />
                </div>
              ))}
            </div>
          ) : playlists.length === 0 ? (
            <div className="lib-empty">
              <img src="/playlist.svg" alt="" className="lib-state__icon-img" />
              <p className="lib-empty__text">Bạn chưa tạo playlist nào.</p>
              <button
                type="button"
                className="lib-btn lib-btn--outline"
                onClick={() => navigate('/library/playlists', { state: { openCreate: true } })}
              >
                Tạo Playlist Đầu Tiên
              </button>
            </div>
          ) : (
            <>
              <div className="lib-playlists-grid">
                {playlists.map((playlist) => (
                  <div
                    key={playlist.id}
                    className="lib-playlist-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/playlists/${playlist.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/playlists/${playlist.id}`);
                      }
                    }}
                  >
                    <div className="lib-playlist-card__cover-wrapper">
                      <img
                        src={playlist.cover}
                        alt={playlist.name}
                        className="lib-playlist-card__cover"
                        onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                      />
                    </div>
                    <div className="lib-playlist-card__body">
                      <h3 className="lib-playlist-card__name" title={playlist.name}>{playlist.name}</h3>
                      <p className="lib-playlist-card__desc">{playlist.description}</p>
                      <div className="lib-playlist-card__meta">
                        <span className="lib-playlist-card__visibility">
                          {playlist.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
                        </span>
                        <span className="lib-playlist-card__count">{playlist.itemCount} bài</span>
                      </div>
                      <p className="lib-playlist-card__updated">
                        Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {playlists.length < playlistsTotal && (
                <div className="lib-view-all">
                  <button type="button" className="lib-btn lib-btn--outline" onClick={() => navigate('/library/playlists')}>
                    Xem tất cả playlist
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* 4. Playlist đã lưu */}
        {savedPlaylists.length > 0 && (
          <section className="lib-section">
            <div className="lib-section__header">
              <div>
                <h2 className="lib-section__title">Playlist Công Khai Đã Lưu</h2>
                <p className="lib-section__subtitle">Các playlist cộng đồng bạn đã đánh dấu lưu lại</p>
              </div>
              <button
                type="button"
                className="lib-btn lib-btn--outline"
                onClick={() => navigate('/library/playlists', { state: { tab: 'saved' } })}
              >
                Xem tất cả →
              </button>
            </div>
            <div className="lib-playlists-grid">
              {savedPlaylists.map((playlist) => (
                <div
                  key={playlist.id}
                  className="lib-playlist-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/playlists/${playlist.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/playlists/${playlist.id}`);
                    }
                  }}
                >
                  <div className="lib-playlist-card__cover-wrapper">
                    <img
                      src={playlist.cover}
                      alt={playlist.name}
                      className="lib-playlist-card__cover"
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                    />
                  </div>
                  <div className="lib-playlist-card__body">
                    <h3 className="lib-playlist-card__name" title={playlist.name}>{playlist.name}</h3>
                    <p className="lib-playlist-card__desc">{playlist.description}</p>
                    <div className="lib-playlist-card__meta">
                      <span className="lib-playlist-card__visibility">Đã lưu</span>
                      <span className="lib-playlist-card__count">{playlist.itemCount} bài</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
