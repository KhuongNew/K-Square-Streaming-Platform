import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { normalizeMediaItem } from '../services/catalogApi';
import { resolveApiUrl } from '../services/apiClient';
import { listFavorites, listMyPlaylists } from '../services/userLibraryApi';
import '../assets/css/library.css';

const USE_MOCK = false;

const MOCK_FAVORITES = [
  { id: 1, title: 'Starboy (feat. Daft Punk)', artist: 'The Weeknd', cover: 'https://picsum.photos/80/80?random=101', isPremium: false, duration: '3:50' },
  { id: 2, title: 'Blinding Lights', artist: 'The Weeknd', cover: 'https://picsum.photos/80/80?random=102', isPremium: false, duration: '3:20' },
  { id: 3, title: 'Anti-Hero', artist: 'Taylor Swift', cover: 'https://picsum.photos/80/80?random=103', isPremium: false, duration: '3:21' }
];

const MOCK_RECENT_PLAYLISTS = [
  { id: 1, name: 'My Workout Mix', description: 'High energy songs for gym', cover: 'https://picsum.photos/200/200?random=201', itemCount: 42, visibility: 'PRIVATE', updatedAt: '2024-12-15T10:30:00Z' },
  { id: 2, name: 'Chill Vibes', description: 'Relaxing music for studying', cover: 'https://picsum.photos/200/200?random=202', itemCount: 28, visibility: 'PUBLIC', updatedAt: '2024-12-14T14:20:00Z' },
  { id: 3, name: 'Road Trip 2024', description: 'Songs for long drives', cover: 'https://picsum.photos/200/200?random=203', itemCount: 56, visibility: 'PUBLIC', updatedAt: '2024-12-13T09:15:00Z' }
];

function useFavorites() {
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 300));
        setFavorites(MOCK_FAVORITES.slice(0, 5));
      } else {
        const result = await listFavorites({ limit: 5, offset: 0 });
        setFavorites((result.items || []).map((item) => {
          const normalized = normalizeMediaItem(item);
          return {
            ...normalized,
            cover: normalized.image
          };
        }));
      }
    } catch (e) {
      setError(e.message);
      setFavorites([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  return { favorites, loading, error, refetch: load };
}

function useRecentPlaylists() {
  const [playlists, setPlaylists] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 300));
        setPlaylists(MOCK_RECENT_PLAYLISTS);
        setTotal(15);
      } else {
        const result = await listMyPlaylists({ limit: 6, offset: 0 });
        setPlaylists((result.items || []).map((playlist) => ({
          ...playlist,
          cover: resolveApiUrl(playlist.coverUrl) || '/album.svg'
        })));
        setTotal(result.pagination?.total ?? result.items?.length ?? 0);
      }
    } catch (e) {
      setError(e.message);
      setPlaylists([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  return { playlists, total, loading, error, refetch: load };
}

function FavoritesShortcut({ favorites, loading, onViewAll, onOpenMedia }) {
  if (loading) {
    return (
      <div className="lib-shortcut">
        <div className="lib-shortcut__skeleton" />
      </div>
    );
  }

  if (!favorites.length) {
    return null;
  }

  return (
    <div className="lib-shortcut">
      <h3 className="lib-shortcut__title">Yêu thích gần đây</h3>
      <div className="lib-shortcut__items">
        {favorites.map(fav => (
          <button
            type="button"
            key={fav.id}
            className="lib-shortcut__item"
            onClick={() => onOpenMedia(fav.id)}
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
      <button type="button" className="lib-shortcut__link" onClick={onViewAll}>
        Xem tất cả yêu thích →
      </button>
    </div>
  );
}

function RecentPlaylistsSection({ playlists, total, loading, onCreateClick, onViewAll, onOpenPlaylist }) {
  if (loading) {
    return (
      <section className="lib-section">
        <div className="lib-section__header">
          <h2 className="lib-section__title">Playlist Gần Đây</h2>
        </div>
        <div className="lib-playlists-grid">
          {Array(3).fill(0).map((_, i) => (
            <div key={i} className="lib-playlist-skeleton">
              <div className="lib-playlist-skeleton__cover" />
              <div className="lib-playlist-skeleton__line" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="lib-section">
      <div className="lib-section__header">
        <div>
          <h2 className="lib-section__title">Playlist Gần Đây</h2>
          {total > 0 && (
            <p className="lib-section__subtitle">
              Tổng cộng {total} playlist
            </p>
          )}
        </div>
        <button type="button" className="lib-btn lib-btn--pink" onClick={onCreateClick}>
          + Tạo Playlist
        </button>
      </div>

      {playlists.length === 0 ? (
        <div className="lib-empty">
          <img src="/playlist.svg" alt="" className="lib-state__icon-img" />
          <p className="lib-empty__text">Bạn chưa tạo playlist nào.</p>
          <button type="button" className="lib-btn lib-btn--outline" onClick={onCreateClick}>
            Tạo Playlist Đầu Tiên
          </button>
        </div>
      ) : (
        <>
          <div className="lib-playlists-grid">
            {playlists.map(playlist => (
              <div
                key={playlist.id}
                className="lib-playlist-card"
                role="button"
                tabIndex={0}
                onClick={() => onOpenPlaylist(playlist.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenPlaylist(playlist.id);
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
                    <span className="lib-playlist-card__count">
                      {playlist.itemCount} bài
                    </span>
                  </div>
                  <p className="lib-playlist-card__updated">
                    Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}
                  </p>
                </div>
              </div>
            ))}
          </div>
          {playlists.length < total && (
            <div className="lib-view-all">
              <button type="button" className="lib-btn lib-btn--outline" onClick={onViewAll}>
                Xem tất cả playlist
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function Library() {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);

  const { favorites, loading: favLoading } = useFavorites();
  const { playlists, total, loading: playlistLoading } = useRecentPlaylists();

  if (!user) {
    return (
      <div className="lib-page">
        <div className="lib-container">
          <div className="lib-auth-required">
            <img src="/lock.svg" alt="" className="lib-state__icon-img" />
            <h2>Vui lòng đăng nhập</h2>
            <p>Để truy cập thư viện cá nhân của bạn</p>
            <button
              type="button"
              className="lib-btn lib-btn--pink"
              onClick={() => navigate('/login')}
            >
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
          <p className="lib-page-subtitle">Quản lý yêu thích và playlist của bạn</p>
        </div>

        <FavoritesShortcut
          favorites={favorites}
          loading={favLoading}
          onViewAll={() => navigate('/library/favorites')}
          onOpenMedia={(id) => navigate(`/media/${id}`)}
        />

        <RecentPlaylistsSection
          playlists={playlists}
          total={total}
          loading={playlistLoading}
          onCreateClick={() => navigate('/library/playlists')}
          onViewAll={() => navigate('/library/playlists')}
          onOpenPlaylist={(id) => navigate(`/playlists/${id}`)}
        />
      </div>
    </div>
  );
}
