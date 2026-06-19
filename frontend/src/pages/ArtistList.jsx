import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { listPublicArtists, normalizeArtist } from '../services/catalogApi';
import '../assets/css/artist.css'; // Tham chiếu đến CSS tương tự Album.css

// ─────────────────────────────────────────────
// ⚙️ ĐẶT true → dùng mock, false → gọi API thật
// ─────────────────────────────────────────────
const USE_MOCK = false;

// ─────────────────────────────────────────────
// MOCK DATA
// ─────────────────────────────────────────────
const MOCK_ARTISTS = [
  {
    id: 1,
    name: 'The Weeknd',
    avatarUrl: 'https://picsum.photos/150/150?random=11',
    coverUrl: 'https://picsum.photos/600/300?random=11',
    bio: 'Abel Makkonen Tesfaye, known professionally as The Weeknd, is a Canadian singer, songwriter, and record producer.',
    mediaCount: 145,
    albumCount: 5
  },
  {
    id: 2,
    name: 'Taylor Swift',
    avatarUrl: 'https://picsum.photos/150/150?random=12',
    coverUrl: 'https://picsum.photos/600/300?random=12',
    bio: 'Taylor Alison Swift is an American singer-songwriter recognized for her songwriting, musical versatility, and artistic reinventions.',
    mediaCount: 210,
    albumCount: 10
  },
  {
    id: 3,
    name: 'Michael Jackson',
    avatarUrl: 'https://picsum.photos/150/150?random=13',
    coverUrl: 'https://picsum.photos/600/300?random=13',
    bio: 'Michael Joseph Jackson was an American singer, songwriter, dancer, and philanthropist. Dubbed the "King of Pop".',
    mediaCount: 180,
    albumCount: 6
  },
  {
    id: 4,
    name: 'Daft Punk',
    avatarUrl: 'https://picsum.photos/150/150?random=14',
    coverUrl: 'https://picsum.photos/600/300?random=14',
    bio: 'Daft Punk were a French electronic music duo formed in 1993 in Paris by Guy-Manuel de Homem-Christo and Thomas Bangalter.',
    mediaCount: 85,
    albumCount: 4
  }
];

// ─────────────────────────────────────────────
// MOCK FETCH
// ─────────────────────────────────────────────
function useArtistList() {
  const [artists, setArtists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Dành cho pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        setArtists(MOCK_ARTISTS);
        setTotalPages(1);
      } else {
        const result = await listPublicArtists({ page, limit: 12 });
        const items = result.items || result.artists || [];
        const total = result.pagination?.total || result.total || items.length;
        setArtists(items.map(normalizeArtist));
        setTotalPages(Math.max(1, Math.ceil(total / 12)));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load, page]);
  return { artists, loading, error, refetch: load, page, setPage, totalPages };
}

// ─────────────────────────────────────────────
// ARTIST CARD
// ─────────────────────────────────────────────
function ArtistCard({ artist }) {
  const navigate = useNavigate();

  const handleViewArtist = () => {
    navigate(`/artists/${artist.id}`);
  };

  const handleNavigateSection = (e, hash) => {
    e.stopPropagation();
    navigate(`/artists/${artist.id}${hash}`);
  };

  return (
    <div className="art-card" onClick={handleViewArtist}>
      <div className="art-card__cover-wrapper">
        <img
          src={artist.coverUrl}
          alt="Cover"
          className="art-card__cover"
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
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/default_user_image.svg';
          }}
        />
        
        <h3 className="art-card__title">{artist.name}</h3>
        
        <div className="art-card__stats">
          <span>{artist.mediaCount || 0} Bài hát</span>
          <span>•</span>
          <span>{artist.albumCount || 0} Album</span>
        </div>
        
        <p className="art-card__bio">
          {artist.bio ? (artist.bio.length > 50 ? artist.bio.substring(0, 50) + '...' : artist.bio) : 'Chưa có tiểu sử.'}
        </p>

        <div className="art-card__actions">
          <button
            className="art-btn art-btn--pink"
            onClick={handleViewArtist}
            style={{ width: '100%' }}
          >
            Xem Artist
          </button>
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px', width: '100%' }}>
             <button className="art-btn art-btn--outline" style={{ flex: 1 }} onClick={(e) => handleNavigateSection(e, '#media')}>Bài hát</button>
             <button className="art-btn art-btn--outline" style={{ flex: 1 }} onClick={(e) => handleNavigateSection(e, '#albums')}>Album</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// SKELETON, ERROR & EMPTY STATE
// ─────────────────────────────────────────────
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
    <span className="art-state__icon">⚠</span>
    <p className="art-state__text">Lỗi tải dữ liệu: {message}</p>
    <button className="art-btn art-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = () => (
  <div className="art-state art-state--empty">
    <span className="art-state__icon">🎤</span>
    <p className="art-state__text">Không có nghệ sĩ nào.</p>
  </div>
);

// ─────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────
export default function ArtistList() {
  const { artists, loading, error, refetch, page, setPage, totalPages } = useArtistList();

  return (
    <div className="art-list-page">
      <div className="art-section">
        <h1 className="art-section__title">Khám Phá <span style={{color: 'var(--primary-pink)'}}>Nghệ Sĩ</span></h1>
        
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
              {artists.map(artist => (
                <ArtistCard key={artist.id} artist={artist} />
              ))}
            </div>

            {/* Phân trang */}
            {totalPages > 1 && (
              <div className="art-pagination">
                <button 
                  className="art-btn art-btn--outline" 
                  disabled={page === 1} 
                  onClick={() => setPage(p => p - 1)}
                >
                  Trang trước
                </button>
                <span className="art-pagination__text">Trang {page} / {totalPages}</span>
                <button 
                  className="art-btn art-btn--outline" 
                  disabled={page >= totalPages} 
                  onClick={() => setPage(p => p + 1)}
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
