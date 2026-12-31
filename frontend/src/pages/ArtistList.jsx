import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { useToast } from '../components/ToastProvider';
import { listPublicArtists, normalizeArtist } from '../services/catalogApi';
import {
  followArtist,
  getFollowedArtistIds,
  unfollowArtist
} from '../services/userLibraryApi';
import { getCached, setCached } from '../utils/pageCache';
import { scrollToTop } from '../utils/scroll';
import '../assets/css/artist.css';

function useArtistList(sort) {
  const [page, setPage] = useState(1);
  const initialKey = `artists_p_${sort}_${page}`;
  const initialCached = getCached(initialKey, 120000);
  const [artists, setArtists] = useState(() => initialCached?.artists || []);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState(null);
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages || 1);

  useEffect(() => {
    setPage(1);
  }, [sort]);

  const load = useCallback(async () => {
    const cacheKey = `artists_p_${sort}_${page}`;
    const cached = getCached(cacheKey, 120000);
    if (cached) {
      setArtists(cached.artists);
      setTotalPages(cached.totalPages);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await listPublicArtists({ page, limit: 12, sort });
      const items = (result.items || result.artists || []).map(normalizeArtist);
      const total = result.pagination?.total || result.total || items.length;
      const pages = Math.max(1, Math.ceil(total / 12));
      setArtists(items);
      setTotalPages(pages);
      setCached(cacheKey, { artists: items, totalPages: pages });
    } catch (e) {
      if (!cached) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page, sort]);

  useEffect(() => { load(); }, [load]);
  const goToPage = useCallback((nextOrUpdater) => {
    setPage((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      return Math.max(1, next);
    });
    scrollToTop('smooth');
  }, []);
  return { artists, setArtists, loading, error, refetch: load, page, setPage: goToPage, totalPages };
}

function ArtistCard({ artist, isFollowing, onToggleFollow }) {
  const navigate = useNavigate();

  const handleViewArtist = () => {
    navigate(`/artists/${artist.id}`);
  };

  return (
    <div className="art-card" onClick={handleViewArtist}>
      <div className="art-card__cover-wrapper">
        <img
          src={artist.coverUrl}
          alt={artist.name}
          className="art-card__cover"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/home.jpg';
          }}
        />
      </div>

      <div className="art-card__body">
        <img
          src={artist.avatarUrl}
          alt={artist.name}
          className="art-card__avatar"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/default_user_image.svg';
          }}
        />

        <h3 className="art-card__title" title={artist.name}>{artist.name}</h3>

        <div className="art-card__followers">
          <strong>{Number(artist.followerCount || 0).toLocaleString('vi-VN')}</strong> người theo dõi
        </div>

        <div className="art-card__stats">
          <span>{artist.mediaCount || 0} Bài hát</span>
          <span>•</span>
          <span>{artist.albumCount || 0} Album</span>
        </div>

        <p className="art-card__bio">
          {artist.bio ? (artist.bio.length > 64 ? artist.bio.substring(0, 64) + '...' : artist.bio) : 'Nghệ sĩ trên nền tảng K-Square.'}
        </p>

        <div className="art-card__actions">
          <button
            type="button"
            className={`art-btn ${isFollowing ? 'art-btn--following' : 'art-btn--pink'}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFollow(artist);
            }}
            style={{ width: '100%' }}
          >
            {isFollowing ? '✓ Đang theo dõi' : '+ Theo dõi'}
          </button>
        </div>
      </div>
    </div>
  );
}

const SkeletonCard = () => (
  <div className="art-skeleton">
    <div className="art-skeleton__cover" />
    <div className="art-skeleton__avatar" />
    <div className="art-skeleton__line art-skeleton__line--wide" />
    <div className="art-skeleton__line art-skeleton__line--narrow" />
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="art-state art-state--error">
    <img src="/info.svg" alt="" className="art-state__icon-img" />
    <p className="art-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="art-btn art-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = () => (
  <div className="art-state art-state--empty">
    <img src="/artist.svg" alt="" className="art-state__icon-img" />
    <p className="art-state__text">Không có nghệ sĩ nào.</p>
  </div>
);

export default function ArtistList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const [sort, setSort] = useState('popular');
  const { artists, setArtists, loading, error, refetch, page, setPage, totalPages } = useArtistList(sort);
  const [followedIds, setFollowedIds] = useState(() => new Set());

  useEffect(() => {
    if (!user) {
      setFollowedIds(new Set());
      return;
    }
    getFollowedArtistIds()
      .then((ids) => setFollowedIds(new Set(ids.map(Number))))
      .catch(() => {});
  }, [user]);

  const handleToggleFollow = async (artist) => {
    if (!user) {
      navigate('/login');
      return;
    }
    const artistId = Number(artist.id);
    const wasFollowing = followedIds.has(artistId);
    const nextSet = new Set(followedIds);
    if (wasFollowing) nextSet.delete(artistId);
    else nextSet.add(artistId);
    setFollowedIds(nextSet);

    setArtists((prev) => prev.map((a) => (
      Number(a.id) === artistId
        ? { ...a, followerCount: Math.max(0, Number(a.followerCount || 0) + (wasFollowing ? -1 : 1)) }
        : a
    )));

    try {
      const res = wasFollowing ? await unfollowArtist(artistId) : await followArtist(artistId);
      setArtists((prev) => prev.map((a) => (
        Number(a.id) === artistId ? { ...a, followerCount: res.followerCount } : a
      )));
      notify(
        wasFollowing ? `Đã bỏ theo dõi ${artist.name}` : `Đang theo dõi ${artist.name}`,
        'success'
      );
    } catch (err) {
      setFollowedIds(followedIds);
      notify(err?.message || 'Không cập nhật được trạng thái theo dõi', 'error');
    }
  };

  return (
    <div className="art-list-page">
      <div className="art-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '24px' }}>
          <h1 className="art-section__title" style={{ margin: 0 }}>
            Khám Phá <span style={{ color: 'var(--primary-pink)' }}>Nghệ Sĩ</span>
          </h1>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className={`art-btn ${sort === 'popular' ? 'art-btn--pink' : 'art-btn--outline'}`}
              onClick={() => setSort('popular')}
            >
              Theo dõi nhiều nhất
            </button>
            <button
              type="button"
              className={`art-btn ${sort === 'name' ? 'art-btn--pink' : 'art-btn--outline'}`}
              onClick={() => setSort('name')}
            >
              Tên A–Z
            </button>
          </div>
        </div>

        {loading && (
          <div className="art-grid">
            {Array(8).fill(0).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        )}

        {error && !loading && <ErrorBlock message={error} onRetry={refetch} />}

        {!loading && !error && artists.length === 0 && <EmptyBlock />}

        {!loading && !error && artists.length > 0 && (
          <>
            <div className="art-grid">
              {artists.map((artist) => (
                <ArtistCard
                  key={artist.id}
                  artist={artist}
                  isFollowing={followedIds.has(Number(artist.id))}
                  onToggleFollow={handleToggleFollow}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="art-pagination">
                <button
                  type="button"
                  className="art-btn art-btn--outline"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trang trước
                </button>
                <span className="art-pagination__text">Trang {page} / {totalPages}</span>
                <button
                  type="button"
                  className="art-btn art-btn--outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
