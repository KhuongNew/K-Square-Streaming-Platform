import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminSearchableSelect from '../../components/admin/AdminSearchableSelect';
import '../../assets/css/admin.css';
import {
  addAlbumTrack,
  getAdminAlbum,
  listAdminMedia,
  listAlbumTracks,
  removeAlbumTrack,
  reorderAlbumTracks,
  unwrapItems
} from '../../services/adminApi';
/**
 * AdminAlbumTracks Component
 * Route: /admin/albums/:id/tracks
 * Quản lý track trong album
 * - Thêm/xóa track
 * - Đặt disc/track number
 * - Kéo thả reorder
 */
function AdminAlbumTracks() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [album, setAlbum] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draggedTrack, setDraggedTrack] = useState(null);
  const [availableMedia, setAvailableMedia] = useState([]);
  const [trackForm, setTrackForm] = useState({ mediaId: '', discNumber: 1, trackNumber: 1 });

  useEffect(() => {
    loadTracks();
  }, [id]);

  const normalizeTrack = (track, index) => ({
    id: track.id || track.media_item_id || track.mediaId,
    title: track.title,
    duration: track.duration_seconds ? `${Math.floor(Number(track.duration_seconds) / 60)}:${String(Math.floor(Number(track.duration_seconds) % 60)).padStart(2, '0')}` : track.duration || '—',
    discNumber: Number(track.discNumber || track.disc_number || 1),
    trackNumber: Number(track.trackNumber || track.track_number || index + 1)
  });

  const loadTracks = async () => {
    setLoading(true);
    try {
      const [albumData, trackData, mediaData] = await Promise.all([
        getAdminAlbum(id),
        listAlbumTracks(id).catch(() => []),
        listAdminMedia({ limit: 2000, offset: 0, status: 'ACTIVE' }).catch(() => ({ items: [] }))
      ]);
      setAlbum({
        id: albumData.id,
        title: albumData.title,
        artist: albumData.artistNames || albumData.artists?.map((artist) => artist.name).join(', ') || ''
      });
      const normalizedTracks = (Array.isArray(trackData) ? trackData : []).map(normalizeTrack);
      setTracks(normalizedTracks);
      setAvailableMedia(unwrapItems(mediaData));
      setTrackForm((prev) => ({ ...prev, trackNumber: normalizedTracks.length + 1 }));
    } catch (err) {
      notify(err.message || 'Load album tracks failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDragStart = (track) => {
    setDraggedTrack(track);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (targetTrack) => {
    if (!draggedTrack || draggedTrack.id === targetTrack.id) return;

    const draggedIndex = tracks.findIndex(t => t.id === draggedTrack.id);
    const targetIndex = tracks.findIndex(t => t.id === targetTrack.id);

    const newTracks = [...tracks];
    newTracks.splice(draggedIndex, 1);
    newTracks.splice(targetIndex, 0, draggedTrack);

    setTracks(newTracks);
    setDraggedTrack(null);
  };

  const handleRemoveTrack = async (trackId) => {
    if (confirm('Remove this track from the album?')) {
      try {
        await removeAlbumTrack(id, trackId);
        setTracks(tracks.filter(t => t.id !== trackId));
      } catch (err) {
        notify(err.message || 'Remove track failed', 'error');
      }
    }
  };

  const handleAddTrack = async () => {
    if (!trackForm.mediaId) {
      notify('Please select a media item', 'info');
      return;
    }
    setSaving(true);
    try {
      await addAlbumTrack(id, {
        mediaId: Number(trackForm.mediaId),
        discNumber: Number(trackForm.discNumber),
        trackNumber: Number(trackForm.trackNumber)
      });
      await loadTracks();
    } catch (err) {
      notify(err.message || 'Add track failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOrder = async () => {
    setSaving(true);
    try {
      const ordered = tracks.map((track, index) => ({
        mediaId: Number(track.id),
        discNumber: Number(track.discNumber || 1),
        trackNumber: index + 1
      }));
      await reorderAlbumTracks(id, ordered);
      notify('Track order saved successfully!', 'success');
      await loadTracks();
    } catch (err) {
      notify(err.message || 'Save track order failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading tracks...</p>
      </div>
    );
  }

  if (!album) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">❌</div>
        <h3 className="admin-empty-title">Album Not Found</h3>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/albums')}
        >
          Back to Albums
        </button>
      </div>
    );
  }

  // Group tracks by disc
  const discs = {};
  tracks.forEach(track => {
    if (!discs[track.discNumber]) {
      discs[track.discNumber] = [];
    }
    discs[track.discNumber].push(track);
  });

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <button
          onClick={() => navigate('/admin/albums')}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--primary-pink)',
            cursor: 'pointer',
            fontSize: '14px',
            marginBottom: '12px',
            textDecoration: 'underline',
          }}
        >
          ← Back to Albums
        </button>
        <h1 className="admin-page-title">Manage Tracks</h1>
        <p className="admin-page-subtitle">{album.title} • {album.artist}</p>
      </div>

      {/* Add Track Section */}
      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <h3 className="admin-form-group-title">Add Tracks to Album</h3>
        <p style={{ color: 'var(--text-light)', marginBottom: '16px', fontSize: '13px' }}>
          Click to add existing media to this album
        </p>
        <div className="admin-form-row">
          <AdminSearchableSelect
            label={`Media (${availableMedia.length} tracks)`}
            value={trackForm.mediaId}
            options={availableMedia.map((item) => ({
              value: item.id,
              label: `${item.title}${item.artist_names ? ` — ${item.artist_names}` : ''} (#${item.id})`
            }))}
            placeholder="Search song title, artist, or ID..."
            onChange={(value) => setTrackForm((prev) => ({ ...prev, mediaId: value }))}
          />
          <div className="admin-form-group">
            <label className="admin-form-label">Disc</label>
            <input className="admin-form-input" type="number" min="1" value={trackForm.discNumber} onChange={(event) => setTrackForm((prev) => ({ ...prev, discNumber: event.target.value }))} />
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Track</label>
            <input className="admin-form-input" type="number" min="1" value={trackForm.trackNumber} onChange={(event) => setTrackForm((prev) => ({ ...prev, trackNumber: event.target.value }))} />
          </div>
        </div>
        <button className="admin-btn admin-btn-primary" onClick={handleAddTrack} disabled={saving}>
          <span>➕</span> Add Track
        </button>
      </div>

      {/* Tracks List */}
      {Object.keys(discs).length > 0 ? (
        <div>
          {Object.keys(discs)
            .sort((a, b) => parseInt(a) - parseInt(b))
            .map(discNum => (
              <div key={discNum} className="admin-form" style={{ marginBottom: '24px' }}>
                <h3 className="admin-form-group-title">Disc {discNum}</h3>
                
                <div>
                  {discs[discNum]
                    .sort((a, b) => a.trackNumber - b.trackNumber)
                    .map((track, index) => (
                      <div
                        key={track.id}
                        draggable
                        onDragStart={() => handleDragStart(track)}
                        onDragOver={handleDragOver}
                        onDrop={() => handleDrop(track)}
                        style={{
                          display: 'flex',
                          gap: '12px',
                          alignItems: 'center',
                          padding: '12px',
                          marginBottom: '8px',
                          backgroundColor: draggedTrack?.id === track.id ? 'rgba(238, 16, 176, 0.2)' : 'rgba(0, 0, 0, 0.3)',
                          borderRadius: '6px',
                          border: draggedTrack?.id === track.id ? '2px dashed var(--primary-pink)' : 'none',
                          cursor: 'grab',
                          opacity: draggedTrack?.id === track.id ? 0.7 : 1,
                          transition: 'all 0.2s ease',
                        }}
                      >
                        <span style={{ color: 'var(--text-light)', fontSize: '14px' }}>⋮⋮</span>
                        <div style={{ fontWeight: '600', minWidth: '30px' }}>#{track.trackNumber}</div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: '600' }}>{track.title}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-light)' }}>
                            ID: {track.id} • {track.duration}
                          </div>
                        </div>
                        <button
                          className="admin-table-action-btn"
                          style={{
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            color: '#ef4444',
                          }}
                          onClick={() => handleRemoveTrack(track.id)}
                        >
                          <img src="/admin/admin-delete.svg" alt="Remove" width="16" height="16" />
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            ))}
        </div>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-media.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Tracks Yet</h3>
          <p className="admin-empty-description">Add tracks to organize your album</p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={handleAddTrack}
          >
            <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Add First Track
          </button>
        </div>
      )}

      {/* Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'flex-end',
        marginTop: '24px',
      }}>
        <button
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/albums')}
          disabled={saving}
        >
          Cancel
        </button>
        {Object.keys(discs).length > 0 && (
          <button
            className="admin-btn admin-btn-primary"
            onClick={handleSaveOrder}
            disabled={saving}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {saving && <div className="admin-loading-spinner" style={{ width: '14px', height: '14px' }} />}
            Save Track Order
          </button>
        )}
      </div>
    </div>
  );
}

export default AdminAlbumTracks;
