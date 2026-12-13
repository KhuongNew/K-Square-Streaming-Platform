import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import PlaylistFormModal from '../components/PlaylistFormModal';
import { resolveApiUrl } from '../services/apiClient';
import {
  addPlaylistItem,
  createPlaylist,
  deletePlaylist,
  listMyPlaylists,
  updatePlaylist
} from '../services/userLibraryApi';
import '../assets/css/playlistList.css';

const USE_MOCK = false;

const MOCK_PLAYLISTS = [
  {
    id: 1,
    name: 'My Workout Mix',
    description: 'High energy songs for gym and fitness',
    cover: 'https://picsum.photos/300/300?random=301',
    itemCount: 42,
    visibility: 'PRIVATE',
    updatedAt: '2024-12-15T10:30:00Z',
    firstTrack: { id: 1, title: 'Blinding Lights', artist: 'The Weeknd', cover: 'https://picsum.photos/100/100?random=1', duration: 200, isPremium: false }
  },
  {
    id: 2,
    name: 'Chill Vibes',
    description: 'Relaxing music for studying and work',
    cover: 'https://picsum.photos/300/300?random=302',
    itemCount: 28,
    visibility: 'PUBLIC',
    updatedAt: '2024-12-14T14:20:00Z',
    firstTrack: { id: 2, title: 'Thinking Out Loud', artist: 'Ed Sheeran', cover: 'https://picsum.photos/100/100?random=201', duration: 242, isPremium: false }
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
        const result = await listMyPlaylists({ page, limit: 12, offset: (page - 1) * 12 });
        setPlaylists((result.items || []).map((playlist) => ({
          ...playlist,
          cover: resolveApiUrl(playlist.coverUrl) || '/album.svg',
          firstTrack: null
        })));
        setTotalPages(result.pagination?.totalPages || 1);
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

function PlaylistCard({ playlist, onEdit, onDelete, onOpen }) {
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  const handlePlayClick = (e) => {
    e.stopPropagation();

    if (!playlist.firstTrack) {
      onOpen();
      return;
    }

    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (playlist.firstTrack.isPremium && !hasPremiumAccess) {
      notify('Bạn cần nâng cấp để phát bài hát này', 'info');
      return;
    }

    const isCurrentTrack = currentSong?.id === playlist.firstTrack.id;

    if (isCurrentTrack) {
      setPlaying(!isPlaying);
    } else {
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
          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
        />
        <div className="pl-card__overlay" />
        <button
          type="button"
          className="pl-card__play-btn"
          title="Mở Playlist"
          aria-label={`Mở ${playlist.name}`}
          onClick={(e) => { e.stopPropagation(); onOpen(); }}
        >
          <img src="/Play.svg" alt="" />
        </button>
      </div>

      <div className="pl-card__body">
        <h3 className="pl-card__name" title={playlist.name}>{playlist.name}</h3>
        <p className="pl-card__desc">{playlist.description}</p>

        <div className="pl-card__meta">
          <span className="pl-card__visibility">
            {playlist.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
          </span>
          <span className="pl-card__count">{playlist.itemCount} bài</span>
        </div>

        <p className="pl-card__updated">
          Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}
        </p>

        <div className="pl-card__actions">
          <button type="button" className="pl-action-btn" title="Phát" onClick={handlePlayClick}>
            <img src="/Play.svg" alt="" style={{ width: '16px', height: '16px' }} />
            Phát
          </button>
          <button type="button" className="pl-action-btn" title="Mở" onClick={onOpen}>
            <img src="/expand.svg" alt="" style={{ width: '16px', height: '16px' }} />
            Mở
          </button>
          <button type="button" className="pl-action-btn" title="Sửa" onClick={onEdit}>
            <img src="/admin/admin-edit.svg" alt="" style={{ width: '16px', height: '16px' }} />
            Sửa
          </button>
          <button type="button" className="pl-action-btn pl-action-btn--danger" title="Xóa" onClick={onDelete}>
            <img src="/trash.svg" alt="" style={{ width: '16px', height: '16px' }} />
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
      <img src="/info.svg" alt="" className="pl-state__icon-img" />
      <p className="pl-state__text">Lỗi tải dữ liệu: {message}</p>
      <button type="button" className="pl-btn pl-btn--pink" onClick={onRetry}>Thử lại</button>
    </div>
  );
}

function EmptyBlock({ onCreateClick }) {
  return (
    <div className="pl-state pl-state--empty">
      <img src="/playlist.svg" alt="" className="pl-state__icon-img" />
      <p className="pl-state__text">Bạn chưa tạo playlist nào.</p>
      <button type="button" className="pl-btn pl-btn--pink" onClick={onCreateClick}>
        Tạo Playlist Đầu Tiên
      </button>
    </div>
  );
}

export default function PlaylistList() {
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);

  const addSongId = location.state?.addSongId;

  const { playlists, loading, error, page, setPage, totalPages, refetch } = usePlaylistList();
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false);

  if (!user) {
    return (
      <div className="pl-page">
        <div className="pl-container">
          <div className="pl-auth-required">
            <img src="/lock.svg" alt="" className="pl-state__icon-img" />
            <h2>Vui lòng đăng nhập</h2>
            <p>Để quản lý danh sách playlist của bạn</p>
            <button
              type="button"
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

  const handleSubmitPlaylist = async (data) => {
    setIsSavingPlaylist(true);
    try {
      if (editingPlaylist) {
        await updatePlaylist(editingPlaylist.id, data);
        setShowFormModal(false);
        setEditingPlaylist(null);
        await refetch();
        notify('Đã cập nhật thông tin playlist', 'success');
      } else {
        const newPlaylist = await createPlaylist(data);
        const newPlaylistId = newPlaylist.id;

        if (addSongId) {
          await addPlaylistItem(newPlaylistId, Number(addSongId));
        }

        setShowFormModal(false);
        refetch();
        notify('Đã tạo playlist mới', 'success');

        navigate(`/playlists/${newPlaylistId}`, {
          state: { newPlaylist: true, songJustAdded: Boolean(addSongId) }
        });
      }
    } catch (err) {
      notify(err.message || 'Không thể lưu playlist', 'error');
    } finally {
      setIsSavingPlaylist(false);
    }
  };

  const handleDeletePlaylist = async (id) => {
    if (window.confirm('Bạn chắc chắn muốn xóa playlist này?')) {
      setDeletingId(id);
      try {
        await deletePlaylist(id);
        await refetch();
        notify('Đã xóa playlist', 'success');
      } catch (err) {
        notify(err.message || 'Xóa playlist thất bại', 'error');
      } finally {
        setDeletingId(null);
      }
    }
  };

  const handleOpenCreate = () => {
    setEditingPlaylist(null);
    setShowFormModal(true);
  };

  const handleEditPlaylist = (playlist) => {
    setEditingPlaylist(playlist);
    setShowFormModal(true);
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
              <p className="pl-page-info">
                Tạo playlist mới để lưu bài hát vừa chọn
              </p>
            )}
          </div>
          <button
            type="button"
            className="pl-btn pl-btn--pink"
            onClick={handleOpenCreate}
            disabled={isSavingPlaylist}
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
          <EmptyBlock onCreateClick={handleOpenCreate} />
        )}

        {!loading && !error && filteredPlaylists.length > 0 && (
          <>
            <div className="pl-grid">
              {filteredPlaylists.map(playlist => (
                <PlaylistCard
                  key={playlist.id}
                  playlist={playlist}
                  onOpen={() => handleOpenPlaylist(playlist.id)}
                  onEdit={() => handleEditPlaylist(playlist)}
                  onDelete={() => handleDeletePlaylist(playlist.id)}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="pl-pagination">
                <button
                  type="button"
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
                  type="button"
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

      <PlaylistFormModal
        isOpen={showFormModal}
        onClose={() => {
          setShowFormModal(false);
          setEditingPlaylist(null);
        }}
        onSubmit={handleSubmitPlaylist}
        isLoading={isSavingPlaylist}
        initialData={editingPlaylist}
      />
    </div>
  );
}
