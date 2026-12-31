import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import SongTable from '../components/SongTable';
import PlaylistFormModal from '../components/PlaylistFormModal';
import { resolveApiUrl } from '../services/apiClient';
import { normalizeMediaItem } from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  getFavoriteIds,
  getPlaylist,
  removePlaylistItem,
  savePublicPlaylist,
  unsavePublicPlaylist,
  updatePlaylist
} from '../services/userLibraryApi';
import '../assets/css/playlistDetail.css';
import '../assets/css/playlistList.css';
import '../assets/css/song-table.css';

const USE_MOCK = false;

const MOCK_PLAYLISTS = {
  1: {
    id: 1,
    name: 'My Workout Mix',
    description: 'High energy songs for gym and fitness',
    cover: 'https://picsum.photos/300/300?random=301',
    visibility: 'PRIVATE',
    itemCount: 5,
    updatedAt: '2024-12-15T10:30:00Z',
    isOwner: true,
    tracks: [
      { id: 1, title: 'Blinding Lights', artist: 'The Weeknd', cover: 'https://picsum.photos/100/100?random=1', duration: 200, isPremium: false },
      { id: 2, title: 'Anti-Hero', artist: 'Taylor Swift', cover: 'https://picsum.photos/100/100?random=2', duration: 201, isPremium: false },
      { id: 3, title: 'Uptown Funk', artist: 'Mark Ronson ft. Bruno Mars', cover: 'https://picsum.photos/100/100?random=3', duration: 269, isPremium: false },
      { id: 4, title: 'Levitating', artist: 'Dua Lipa', cover: 'https://picsum.photos/100/100?random=4', duration: 203, isPremium: true },
      { id: 5, title: 'Shape of You', artist: 'Ed Sheeran', cover: 'https://picsum.photos/100/100?random=5', duration: 235, isPremium: false },
    ]
  }
};

function usePlaylistDetail(playlistId) {
  const [playlist, setPlaylist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        const found = MOCK_PLAYLISTS[playlistId];
        if (!found) throw new Error('Playlist not found');
        setPlaylist(found);
      } else {
        const data = await getPlaylist(playlistId);
        const tracks = (data.items || []).map((item) => {
          const normalized = normalizeMediaItem(item.mediaItem || item);
          return {
            ...normalized,
            cover: normalized.image,
            position: item.position,
            addedAt: item.addedAt
          };
        });
        setPlaylist({
          ...data,
          cover: resolveApiUrl(data.coverUrl) || tracks[0]?.image || '/album.svg',
          tracks
        });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [playlistId]);

  useEffect(() => { load(); }, [load]);
  return { playlist, loading, error, refetch: load };
}

export default function PlaylistDetail() {
  const { playlistId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);
  const { playSong, currentSong, isPlaying } = usePlayerStore();
  const { playlist, loading, error, refetch } = usePlaylistDetail(playlistId);
  const [deletedTracks, setDeletedTracks] = useState(new Set());
  const [showEditModal, setShowEditModal] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [favoritedIds, setFavoritedIds] = useState([]);

  useEffect(() => {
    if (playlist) setIsSaved(Boolean(playlist.isSaved));
  }, [playlist]);

  useEffect(() => {
    if (!user) {
      setFavoritedIds([]);
      return;
    }
    getFavoriteIds().then((ids) => setFavoritedIds(ids.map(Number))).catch(() => {});
  }, [user]);

  const handleToggleSavePlaylist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (savingBookmark || !playlist) return;
    setSavingBookmark(true);
    const next = !isSaved;
    setIsSaved(next);
    try {
      if (next) await savePublicPlaylist(playlist.id);
      else await unsavePublicPlaylist(playlist.id);
      notify(next ? 'Đã lưu playlist vào thư viện của bạn' : 'Đã bỏ lưu playlist', 'success');
    } catch (err) {
      setIsSaved(!next);
      notify(err?.message || 'Không cập nhật được trạng thái lưu playlist', 'error');
    } finally {
      setSavingBookmark(false);
    }
  };

  const handlePlayAll = (e) => {
    e.stopPropagation();
    if (!playlist?.tracks?.[0]) return;
    const track = playlist.tracks[0];
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (track.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    playSong({ ...track, playlistId: playlist.id }, playlist.tracks.map((item) => ({ ...item, playlistId: playlist.id })));
  };

  const handleDeleteTrack = async (trackId) => {
    if (window.confirm('Xóa bài hát này khỏi playlist?')) {
      setDeletedTracks(prev => new Set([...prev, trackId]));
      try {
        await removePlaylistItem(playlist.id, trackId);
        notify('Đã xóa bài hát khỏi playlist', 'success');
      } catch (err) {
        setDeletedTracks(prev => {
          const next = new Set(prev);
          next.delete(trackId);
          return next;
        });
        notify(err.message || 'Xóa bài khỏi playlist thất bại', 'error');
      }
    }
  };

  const handleAddToPlaylist = async (track) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(track.id);
      notify(`Đã thêm "${track.title}" vào playlist.`, 'success');
    } catch (err) {
      notify(err.message || 'Không thêm được vào playlist', 'error');
    }
  };

  const handleUpdatePlaylist = async (payload) => {
    setSavingEdit(true);
    try {
      await updatePlaylist(playlist.id, payload);
      setShowEditModal(false);
      await refetch();
      notify('Đã cập nhật thông tin playlist', 'success');
    } catch (err) {
      notify(err.message || 'Cập nhật playlist thất bại', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleViewDetail = (track) => {
    navigate(`/media/${track.id}`);
  };

  if (loading) {
    return (
      <div className="pd-page">
        <div className="pd-container">
          <div className="pd-skeleton-header">
            <div className="pd-skeleton pd-skeleton--cover-lg" />
            <div style={{ flex: 1 }}>
              <div className="pd-skeleton pd-skeleton--line" style={{ marginBottom: '16px' }} />
              <div className="pd-skeleton pd-skeleton--line" style={{ marginBottom: '16px', width: '60%' }} />
            </div>
          </div>
          <SongTable
            isLoading={true}
            tableClassName="st"
            skeletonRows={5}
          />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pd-page">
        <div className="pd-container">
          <div className="pd-state pd-state--error">
            <img src="/info.svg" alt="" className="pd-state__icon-img" />
            <p className="pd-state__text">Lỗi tải dữ liệu: {error}</p>
            <button type="button" className="pd-btn pd-btn--pink" onClick={refetch}>Thử lại</button>
          </div>
        </div>
      </div>
    );
  }

  if (!playlist) {
    return (
      <div className="pd-page">
        <div className="pd-container">
          <div className="pd-state pd-state--empty">
            <img src="/playlist.svg" alt="" className="pd-state__icon-img" />
            <p className="pd-state__text">Playlist không tìm thấy.</p>
          </div>
        </div>
      </div>
    );
  }

  const displayedTracks = playlist.tracks.filter(t => !deletedTracks.has(t.id));

  return (
    <div className="pd-page">
      <div className="pd-container">
        <div className="pd-header" style={{
          backgroundImage: `url('${playlist.cover}')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}>
          <div className="pd-header__overlay" />
          <div className="pd-header__content">
            <img
              src={playlist.cover}
              alt={playlist.name}
              className="pd-header__cover"
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
            />

            <div className="pd-header__meta">
              <span className="pd-badge pd-badge--playlist">PLAYLIST</span>
              <h1 className="pd-header__title">{playlist.name}</h1>
              <p className="pd-header__description">{playlist.description}</p>

              <div className="pd-header__stats">
                <span className="pd-header__item">
                  {playlist.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
                </span>
                <span className="pd-header__sep">•</span>
                <span className="pd-header__item">{displayedTracks.length} bài</span>
                <span className="pd-header__sep">•</span>
                <span className="pd-header__item">Cập nhật: {new Date(playlist.updatedAt).toLocaleDateString('vi-VN')}</span>
              </div>

              <div className="pd-header__actions">
                <button type="button" className="pd-btn pd-btn--pink" onClick={handlePlayAll}>
                  <img src="/Play.svg" alt="" className="btn-inline-icon" />
                  Phát tất cả
                </button>
                {playlist.isOwner ? (
                  <button type="button" className="pd-btn pd-btn--outline" onClick={() => setShowEditModal(true)}>
                    <img src="/admin/admin-edit.svg" alt="" className="btn-inline-icon" />
                    Sửa thông tin
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`pd-btn ${isSaved ? 'pd-btn--pink' : 'pd-btn--outline'}`}
                    onClick={handleToggleSavePlaylist}
                    disabled={savingBookmark}
                  >
                    {isSaved ? '✓ Đã lưu vào thư viện' : '+ Lưu vào thư viện'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {displayedTracks && displayedTracks.length > 0 ? (
          <div className="pd-tracks-wrapper">
            <SongTable
              songs={displayedTracks}
              currentTrackId={currentSong?.id}
              isPlaying={isPlaying}
              initialFavoritedIds={favoritedIds}
              onRemove={playlist.isOwner ? handleDeleteTrack : undefined}
              onAddPlaylist={handleAddToPlaylist}
              onViewDetail={handleViewDetail}
              tableClassName="st"
              showArtistColumn={true}
              showRemoveBtn={Boolean(playlist.isOwner)}
            />
          </div>
        ) : (
          <div className="pd-state pd-state--empty">
            <img src="/album.svg" alt="" className="pd-state__icon-img" />
            <p className="pd-state__text">Playlist này chưa có bài hát nào.</p>
          </div>
        )}
      </div>

      <PlaylistFormModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        onSubmit={handleUpdatePlaylist}
        isLoading={savingEdit}
        initialData={playlist}
      />
    </div>
  );
}
