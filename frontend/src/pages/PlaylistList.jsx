import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import '../assets/css/playlistList.css';

const USE_MOCK = true;

const MOCK_PLAYLISTS = [
  {
    id: 1,
    name: 'My Workout Mix',
    description: 'High energy songs for gym and fitness',
    cover: 'https://picsum.photos/300/300?random=301',
    itemCount: 42,
    visibility: 'PRIVATE',
    updatedAt: '2024-12-15T10:30:00Z',
    firstTrack: { 
      id: 1, 
      title: 'Blinding Lights', 
      artist: 'The Weeknd', 
      cover: 'https://picsum.photos/100/100?random=1', 
      duration: 200, 
      isPremium: false 
    }
  },
  {
    id: 2,
    name: 'Chill Vibes',
    description: 'Relaxing music for studying and work',
    cover: 'https://picsum.photos/300/300?random=302',
    itemCount: 28,
    visibility: 'PUBLIC',
    updatedAt: '2024-12-14T14:20:00Z',
    firstTrack: { 
      id: 2, 
      title: 'Thinking Out Loud', 
      artist: 'Ed Sheeran', 
      cover: 'https://picsum.photos/100/100?random=201', 
      duration: 242, 
      isPremium: false 
    }
  },
  {
    id: 3,
    name: 'Road Trip 2024',
    description: 'Best songs for long drives and travels',
    cover: 'https://picsum.photos/300/300?random=303',
    itemCount: 56,
    visibility: 'PUBLIC',
    updatedAt: '2024-12-13T09:15:00Z',
    firstTrack: { 
      id: 3, 
      title: 'Bohemian Rhapsody', 
      artist: 'Queen', 
      cover: 'https://picsum.photos/100/100?random=301', 
      duration: 354, 
      isPremium: false 
    }
  },
  {
    id: 4,
    name: 'Party Hits',
    description: 'Dance and pop hits for parties',
    cover: 'https://picsum.photos/300/300?random=304',
    itemCount: 35,
    visibility: 'PRIVATE',
    updatedAt: '2024-12-12T16:45:00Z',
    firstTrack: { 
      id: 4, 
      title: 'Levitating', 
      artist: 'Dua Lipa', 
      cover: 'https://picsum.photos/100/100?random=401', 
      duration: 203, 
      isPremium: false 
    }
  },
  {
    id: 5,
    name: 'Late Night Jazz',
    description: 'Smooth jazz for evening relaxation',
    cover: 'https://picsum.photos/300/300?random=305',
    itemCount: 22,
    visibility: 'PUBLIC',
    updatedAt: '2024-12-11T20:30:00Z',
    firstTrack: { 
      id: 5, 
      title: 'Take Five', 
      artist: 'Dave Brubeck', 
      cover: 'https://picsum.photos/100/100?random=501', 
      duration: 324, 
      isPremium: false 
    }
  },
  {
    id: 6,
    name: 'Summer Vibes',
    description: 'Feel-good songs for summer',
    cover: 'https://picsum.photos/300/300?random=306',
    itemCount: 48,
    visibility: 'PUBLIC',
    updatedAt: '2024-12-10T12:00:00Z',
    firstTrack: { 
      id: 6, 
      title: 'Good as Hell', 
      artist: 'Lizzo', 
      cover: 'https://picsum.photos/100/100?random=601', 
      duration: 181, 
      isPremium: false 
    }
  }
];

function usePlaylistList() {
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        setPlaylists(MOCK_PLAYLISTS);
        setTotalPages(1);
      } else {
        const res = await fetch(`/api/media/playlists/me?page=${page}&limit=12`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        setPlaylists(Array.isArray(json) ? json : (json.data ?? []));
        setTotalPages(json.totalPages || 1);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);
  return { playlists, loading, error, page, setPage, totalPages, refetch: load };
}

function CreatePlaylistModal({ isOpen, onClose, onCreate, isLoading }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('PRIVATE');
  const [errors, setErrors] = useState({});

  const validate = () => {
    const newErrors = {};
    if (!name.trim()) {
      newErrors.name = 'Tên playlist không được để trống';
    } else if (name.length > 100) {
      newErrors.name = 'Tên playlist tối đa 100 ký tự';
    }
    if (description.length > 500) {
      newErrors.description = 'Mô tả tối đa 500 ký tự';
    }
    return newErrors;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const newErrors = validate();
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    onCreate({
      name: name.trim(),
      description: description.trim(),
      visibility
    });

    setName('');
    setDescription('');
    setVisibility('PRIVATE');
    setErrors({});
  };

  if (!isOpen) return null;

  return (
    <div className="pl-modal-overlay" onClick={onClose}>
      <div className="pl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pl-modal__header">
          <h2>Tạo Playlist Mới</h2>
          <button className="pl-modal__close" onClick={onClose} disabled={isLoading}>✕</button>
        </div>

        <form className="pl-modal__form" onSubmit={handleSubmit}>
          <div className="pl-form-group">
            <label className="pl-label">Tên Playlist *</label>
            <input
              type="text"
              className={`pl-input ${errors.name ? 'pl-input--error' : ''}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nhập tên playlist"
              maxLength={100}
              disabled={isLoading}
            />
            {errors.name && <p className="pl-error">{errors.name}</p>}
            <p className="pl-char-count">{name.length}/100</p>
          </div>

          <div className="pl-form-group">
            <label className="pl-label">Mô Tả</label>
            <textarea
              className={`pl-textarea ${errors.description ? 'pl-input--error' : ''}`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Nhập mô tả (tùy chọn)"
              maxLength={500}
              rows={4}
              disabled={isLoading}
            />
            {errors.description && <p className="pl-error">{errors.description}</p>}
            <p className="pl-char-count">{description.length}/500</p>
          </div>

          <div className="pl-form-group">
            <label className="pl-label">Hiển Thị Công Khai</label>
            <select
              className="pl-select"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              disabled={isLoading}
            >
              <option value="PRIVATE">🔒 Riêng tư (Chỉ bạn)</option>
              <option value="PUBLIC">🌐 Công khai (Mọi người)</option>
            </select>
          </div>

          <div className="pl-modal__actions">
            <button type="button" className="pl-btn pl-btn--outline" onClick={onClose} disabled={isLoading}>
              Hủy
            </button>
            <button type="submit" className="pl-btn pl-btn--pink" disabled={isLoading}>
              {isLoading ? 'Đang tạo...' : 'Tạo Playlist'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PlaylistCard({ playlist, onEdit, onDelete, onOpen }) {
  const user = useAuthStore(s => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  const handlePlayClick = (e) => {
    e.stopPropagation();
    
    if (!playlist.firstTrack) {
      alert('Playlist này không có bài hát nào');
      return;
    }

    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (playlist.firstTrack.isPremium && !hasPremiumAccess) {
      alert('Bạn cần nâng cấp để phát bài hát này');
      return;
    }

    const isCurrentTrack = currentSong?.id === playlist.firstTrack.id;
    
    if (isCurrentTrack) {
      setPlaying(!isPlaying);
    } else {
      // ✅ FIX: Pass track object correctly with playlist info
      playSong({ 
        id: playlist.firstTrack.id,
        title: playlist.firstTrack.title,
        artist: playlist.firstTrack.artist,
        cover: playlist.firstTrack.cover,
        duration: playlist.firstTrack.duration,
        isPremium: playlist.firstTrack.isPremium,
        playlistId: playlist.id
      });
    }
  };

  return (
    <div className="pl-card">
      <div className="pl-card__cover-wrapper" onClick={onOpen}>
        <img
          src={playlist.cover}
          alt={playlist.name}
          className="pl-card__cover"
        />
        <div className="pl-card__overlay" />
        <button 
          className="pl-card__play-btn" 
          title="Mở Playlist" 
          onClick={(e) => { e.stopPropagation(); onOpen(); }}
        >
          <img src="/Play.svg" alt="Play" />
        </button>
      </div>

      <div className="pl-card__body">
        <h3 className="pl-card__name">{playlist.name}</h3>
        <p className="pl-card__desc">{playlist.description}</p>

        <div className="pl-card__meta">
          <span className="pl-card__visibility">
            {playlist.visibility === 'PRIVATE' ? '🔒' : '🌐'} {playlist.visibility}
          </span>
          <span className="pl-card__count">{playlist.itemCount} bài</span>
        </div>

        <p className="pl-card__updated">
          Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}
        </p>

        <div className="pl-card__actions">
          <button className="pl-action-btn" title="Phát" onClick={handlePlayClick}>
            <img src="/Play.svg" alt="Play" style={{ width: '18px', height: '18px' }} />
            Phát
          </button>
          <button className="pl-action-btn" title="Mở" onClick={onOpen}>
            <img src="/play-circle.svg" alt="Open" style={{ width: '18px', height: '18px' }} />
            Mở
          </button>
          <button className="pl-action-btn" title="Sửa" onClick={onEdit}>
            <img src="/edit.svg" alt="Edit" style={{ width: '16px', height: '16px' }} />
            Sửa
          </button>
          <button className="pl-action-btn pl-action-btn--danger" title="Xóa" onClick={onDelete}>
            <img src="/trash.svg" alt="Delete" style={{ width: '16px', height: '16px' }} />
            Xóa
          </button>
        </div>
      </div>
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="pl-card pl-skeleton-card">
      <div className="pl-skeleton pl-skeleton--cover" />
      <div className="pl-card__body">
        <div className="pl-skeleton pl-skeleton--line pl-skeleton--wide" />
        <div className="pl-skeleton pl-skeleton--line pl-skeleton--narrow" />
        <div className="pl-skeleton pl-skeleton--line pl-skeleton--short" />
      </div>
    </div>
  );
}

function ErrorBlock({ message, onRetry }) {
  return (
    <div className="pl-state pl-state--error">
      <span className="pl-state__icon">⚠</span>
      <p className="pl-state__text">Lỗi tải dữ liệu: {message}</p>
      <button className="pl-btn pl-btn--pink" onClick={onRetry}>Thử lại</button>
    </div>
  );
}

function EmptyBlock({ onCreateClick }) {
  return (
    <div className="pl-state pl-state--empty">
      <span className="pl-state__icon">📋</span>
      <p className="pl-state__text">Bạn chưa tạo playlist nào.</p>
      <button className="pl-btn pl-btn--pink" onClick={onCreateClick}>
        Tạo Playlist Đầu Tiên
      </button>
    </div>
  );
}

export default function PlaylistList() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore(s => s.user);

  // Lấy addSongId từ location state (nếu được gọi từ MusicPlayer)
  const addSongId = location.state?.addSongId;

  const { playlists, loading, error, page, setPage, totalPages, refetch } = usePlaylistList();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);

  if (!user) {
    return (
      <div className="pl-page">
        <div className="pl-container">
          <div className="pl-auth-required">
            <span className="pl-auth-required__icon">🔒</span>
            <h2>Vui lòng đăng nhập</h2>
            <p>Để quản lý danh sách playlist của bạn</p>
            <button
              className="pl-btn pl-btn--pink"
              onClick={() => navigate('/login')}
            >
              Đăng nhập
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCreatePlaylist = async (data) => {
    console.log('Creating playlist:', data);
    setIsCreatingPlaylist(true);

    try {
      // Mock playlist creation with ID 1
      const newPlaylistId = 1;
      const newPlaylist = {
        id: newPlaylistId,
        name: data.name,
        description: data.description,
        visibility: data.visibility,
        itemCount: addSongId ? 1 : 0,
        cover: 'https://picsum.photos/300/300?random=999',
        createdAt: new Date().toISOString(),
      };

      // Nếu có addSongId, thêm song vào playlist
      if (addSongId) {
        console.log(`Added song ${addSongId} to playlist ${newPlaylistId}`);
      }

      // Close modal và refresh list
      setShowCreateModal(false);
      refetch();

      // Navigate tới playlist detail
      navigate(`/playlists/${newPlaylistId}`, {
        state: { newPlaylist: true, songJustAdded: addSongId ? true : false }
      });
    } catch (err) {
      console.error('Error creating playlist:', err);
    } finally {
      setIsCreatingPlaylist(false);
    }
  };

  const handleDeletePlaylist = (id) => {
    if (window.confirm('Bạn chắc chắn muốn xóa playlist này?')) {
      setDeletingId(id);
      setTimeout(() => setDeletingId(null), 300);
      refetch();
    }
  };

  const handleEditPlaylist = (id) => {
    console.log('Editing playlist:', id);
  };

  const handleOpenPlaylist = (id) => {
    navigate(`/playlists/${id}`);
  };

  const filteredPlaylists = playlists.filter(p => p.id !== deletingId);

  return (
    <div className="pl-page">
      <div className="pl-container">
        <div className="pl-header">
          <div>
            <h1 className="pl-page-title">Playlist Của Tôi</h1>
            <p className="pl-page-subtitle">Tạo và quản lý danh sách nhạc yêu thích</p>
            {addSongId && (
              <p className="pl-page-info" style={{ color: '#1db954', marginTop: '8px', fontSize: '14px' }}>
                💡 Tạo playlist mới để lưu bài hát vừa chọn
              </p>
            )}
          </div>
          <button
            className="pl-btn pl-btn--pink"
            onClick={() => setShowCreateModal(true)}
            disabled={isCreatingPlaylist}
          >
            + Tạo Playlist
          </button>
        </div>

        {loading && (
          <div className="pl-grid">
            {Array(6).fill(0).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        )}

        {error && !loading && (
          <ErrorBlock message={error} onRetry={refetch} />
        )}

        {!loading && !error && filteredPlaylists.length === 0 && (
          <EmptyBlock onCreateClick={() => setShowCreateModal(true)} />
        )}

        {!loading && !error && filteredPlaylists.length > 0 && (
          <>
            <div className="pl-grid">
              {filteredPlaylists.map(playlist => (
                <PlaylistCard
                  key={playlist.id}
                  playlist={playlist}
                  onOpen={() => handleOpenPlaylist(playlist.id)}
                  onEdit={() => handleEditPlaylist(playlist.id)}
                  onDelete={() => handleDeletePlaylist(playlist.id)}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="pl-pagination">
                <button
                  className="pl-btn pl-btn--outline"
                  disabled={page === 1}
                  onClick={() => setPage(p => p - 1)}
                >
                  Trang trước
                </button>
                <span className="pl-pagination__text">
                  Trang {page} / {totalPages}
                </span>
                <button
                  className="pl-btn pl-btn--outline"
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

      <CreatePlaylistModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreatePlaylist}
        isLoading={isCreatingPlaylist}
      />
    </div>
  );
}