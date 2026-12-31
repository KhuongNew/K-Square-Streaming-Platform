import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import PlaylistFormModal from '../components/PlaylistFormModal';
import { resolveApiUrl } from '../services/apiClient';
import { normalizeMediaItem } from '../services/catalogApi';
import {
  addPlaylistItem,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  listMyPlaylists,
  listSavedPlaylists,
  unsavePublicPlaylist,
  updatePlaylist
} from '../services/userLibraryApi';
import { scrollToTop } from '../utils/scroll';
import '../assets/css/playlistList.css';

function PlaylistCard({ playlist, isSavedTab = false, onEdit, onDelete, onUnsave, onOpen }) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();
  const [loadingPlay, setLoadingPlay] = useState(false);

  const isThisPlaylistActive = String(currentSong?.playlistId) === String(playlist.id);
  const isThisPlaylistPlaying = isThisPlaylistActive && isPlaying;

  const handlePlayClick = async (e) => {
    e.stopPropagation();
    if (isThisPlaylistActive) {
      setPlaying(!isPlaying);
      return;
    }
    if (loadingPlay) return;
    setLoadingPlay(true);
    try {
      const data = await getPlaylist(playlist.id);
      const tracks = (data.items || []).map((item) => ({
        ...normalizeMediaItem(item.mediaItem || item),
        playlistId: playlist.id
      }));
      if (!tracks.length) {
        notify('Playlist này hiện chưa có bài hát nào.', 'info');
        return;
      }
      const hasPremium = Boolean(user?.isPremium || user?.role === 'ADMIN');
      const playable = tracks.filter((t) => !t.isPremium || hasPremium);
      if (!playable.length) {
        navigate('/plans');
        return;
      }
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không thể phát playlist này.', 'error');
    } finally {
      setLoadingPlay(false);
    }
  };

  return (
    <div className="pl-card">
      <div className="pl-card__cover-wrapper" onClick={onOpen}>
        <img
          src={playlist.cover}
          alt={playlist.name}
          className="pl-card__cover"
          loading="lazy"
          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
        />
        <div className="pl-card__overlay" />
        <button
          type="button"
          className="pl-card__play-btn"
          title={isThisPlaylistPlaying ? 'Tạm dừng' : 'Phát Playlist'}
          aria-label={isThisPlaylistPlaying ? `Tạm dừng ${playlist.name}` : `Phát ${playlist.name}`}
          onClick={handlePlayClick}
          disabled={loadingPlay}
        >
          <img src={isThisPlaylistPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
        </button>
      </div>

      <div className="pl-card__body">
        <h3 className="pl-card__name" title={playlist.name} onClick={onOpen} style={{ cursor: 'pointer' }}>
          {playlist.name}
        </h3>
        <p className="pl-card__desc">{playlist.description || 'Danh sách phát trên K-Square'}</p>

        <div className="pl-card__meta">
          <span className="pl-card__visibility">
            {playlist.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
          </span>
          <span className="pl-card__count">{playlist.itemCount || 0} bài</span>
        </div>

        <p className="pl-card__updated">
          Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}
        </p>

        <div className="pl-card__actions">
          <button type="button" className="pl-action-btn" title="Phát" onClick={handlePlayClick} disabled={loadingPlay}>
            <img src={isThisPlaylistPlaying ? '/Pause.svg' : '/Play.svg'} alt="" style={{ width: '16px', height: '16px' }} />
            {isThisPlaylistPlaying ? 'Dừng' : 'Phát'}
          </button>
          {!isSavedTab ? (
            <>
              <button type="button" className="pl-action-btn" title="Sửa" onClick={onEdit}>
                <img src="/admin/admin-edit.svg" alt="" style={{ width: '16px', height: '16px' }} />
                Sửa
              </button>
              <button type="button" className="pl-action-btn pl-action-btn--danger" title="Xóa" onClick={onDelete}>
                <img src="/trash.svg" alt="" style={{ width: '16px', height: '16px' }} />
                Xóa
              </button>
            </>
          ) : (
            <button type="button" className="pl-action-btn pl-action-btn--danger" title="Bỏ lưu" onClick={onUnsave}>
              <img src="/trash.svg" alt="" style={{ width: '16px', height: '16px' }} />
              Bỏ lưu
            </button>
          )}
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

export default function PlaylistList() {
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const addSongId = location.state?.addSongId;

  const [activeTab, setActiveTab] = useState(location.state?.tab === 'saved' ? 'saved' : 'mine');
  const [playlists, setPlaylists] = useState([]);
  const [savedPlaylists, setSavedPlaylists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [showFormModal, setShowFormModal] = useState(Boolean(location.state?.openCreate));
  const [editingPlaylist, setEditingPlaylist] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'mine') {
        const result = await listMyPlaylists({ page, limit: 12, offset: (page - 1) * 12 });
        setPlaylists((result.items || []).map((pl) => ({
          ...pl,
          cover: resolveApiUrl(pl.coverUrl) || '/album.svg'
        })));
        setTotalPages(result.pagination?.totalPages || 1);
      } else {
        const result = await listSavedPlaylists({ page, limit: 12, offset: (page - 1) * 12 });
        setSavedPlaylists((result.items || []).map((pl) => ({
          ...pl,
          cover: resolveApiUrl(pl.coverUrl) || '/album.svg'
        })));
        setTotalPages(result.pagination?.totalPages || 1);
      }
    } catch (e) {
      setError(e.message || 'Không tải được danh sách playlist');
    } finally {
      setLoading(false);
    }
  }, [user, activeTab, page]);

  useEffect(() => { load(); }, [load]);

  if (!user) {
    return (
      <div className="pl-page">
        <div className="pl-container">
          <div className="pl-auth-required">
            <img src="/lock.svg" alt="" className="pl-state__icon-img" />
            <h2>Vui lòng đăng nhập</h2>
            <p>Để quản lý danh sách playlist của bạn</p>
            <button type="button" className="pl-btn pl-btn--pink" onClick={() => navigate('/login')}>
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
        await load();
        notify('Đã cập nhật thông tin playlist', 'success');
      } else {
        const newPlaylist = await createPlaylist(data);
        if (addSongId) {
          await addPlaylistItem(newPlaylist.id, Number(addSongId));
        }
        setShowFormModal(false);
        await load();
        notify('Đã tạo playlist mới', 'success');
        navigate(`/playlists/${newPlaylist.id}`, {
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
    if (!window.confirm('Bạn chắc chắn muốn xóa playlist này?')) return;
    setDeletingId(id);
    try {
      await deletePlaylist(id);
      await load();
      notify('Đã xóa playlist', 'success');
    } catch (err) {
      notify(err.message || 'Xóa playlist thất bại', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleUnsavePlaylist = async (id) => {
    try {
      await unsavePublicPlaylist(id);
      setSavedPlaylists((prev) => prev.filter((p) => p.id !== id));
      notify('Đã bỏ lưu playlist', 'success');
    } catch (err) {
      notify(err.message || 'Không bỏ lưu được playlist', 'error');
    }
  };

  const displayedList = (activeTab === 'mine' ? playlists : savedPlaylists).filter((p) => p.id !== deletingId);

  return (
    <div className="pl-page">
      <div className="pl-container">
        <div className="pl-header">
          <div>
            <h1 className="pl-page-title">Danh Sách Phát</h1>
            <p className="pl-page-subtitle">Tạo, phát và lưu trữ các playlist yêu thích của bạn</p>
            {addSongId && (
              <p className="pl-page-info">Tạo playlist mới để lưu bài hát vừa chọn</p>
            )}
          </div>
          <button
            type="button"
            className="pl-btn pl-btn--pink"
            onClick={() => { setEditingPlaylist(null); setShowFormModal(true); }}
            disabled={isSavingPlaylist}
          >
            + Tạo Playlist
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', marginBottom: '22px' }}>
          <button
            type="button"
            className={`pl-btn ${activeTab === 'mine' ? 'pl-btn--pink' : 'pl-btn--outline'}`}
            onClick={() => { setActiveTab('mine'); setPage(1); }}
          >
            Playlist của tôi
          </button>
          <button
            type="button"
            className={`pl-btn ${activeTab === 'saved' ? 'pl-btn--pink' : 'pl-btn--outline'}`}
            onClick={() => { setActiveTab('saved'); setPage(1); }}
          >
            Playlist đã lưu
          </button>
        </div>

        {loading && (
          <div className="pl-grid">
            {Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        )}

        {error && !loading && (
          <div className="pl-state pl-state--error">
            <img src="/info.svg" alt="" className="pl-state__icon-img" />
            <p className="pl-state__text">Lỗi tải dữ liệu: {error}</p>
            <button type="button" className="pl-btn pl-btn--pink" onClick={load}>Thử lại</button>
          </div>
        )}

        {!loading && !error && displayedList.length === 0 && (
          <div className="pl-state pl-state--empty">
            <img src="/playlist.svg" alt="" className="pl-state__icon-img" />
            <p className="pl-state__text">
              {activeTab === 'mine'
                ? 'Bạn chưa tạo playlist nào.'
                : 'Bạn chưa lưu playlist công khai nào. Hãy khám phá hoặc tìm kiếm playlist để lưu!'}
            </p>
            {activeTab === 'mine' ? (
              <button
                type="button"
                className="pl-btn pl-btn--pink"
                onClick={() => { setEditingPlaylist(null); setShowFormModal(true); }}
              >
                Tạo Playlist Đầu Tiên
              </button>
            ) : (
              <button type="button" className="pl-btn pl-btn--pink" onClick={() => navigate('/search?q=chill')}>
                Khám phá Playlist công khai
              </button>
            )}
          </div>
        )}

        {!loading && !error && displayedList.length > 0 && (
          <>
            <div className="pl-grid">
              {displayedList.map((playlist) => (
                <PlaylistCard
                  key={playlist.id}
                  playlist={playlist}
                  isSavedTab={activeTab === 'saved'}
                  onOpen={() => navigate(`/playlists/${playlist.id}`)}
                  onEdit={() => { setEditingPlaylist(playlist); setShowFormModal(true); }}
                  onDelete={() => handleDeletePlaylist(playlist.id)}
                  onUnsave={() => handleUnsavePlaylist(playlist.id)}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="pl-pagination">
                <button
                  type="button"
                  className="pl-btn pl-btn--outline"
                  disabled={page === 1}
                  onClick={() => { setPage((p) => p - 1); scrollToTop('smooth'); }}
                >
                  Trang trước
                </button>
                <span className="pl-pagination__text">Trang {page} / {totalPages}</span>
                <button
                  type="button"
                  className="pl-btn pl-btn--outline"
                  disabled={page >= totalPages}
                  onClick={() => { setPage((p) => p + 1); scrollToTop('smooth'); }}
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
