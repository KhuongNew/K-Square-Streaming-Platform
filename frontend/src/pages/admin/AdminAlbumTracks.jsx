import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
/**
 * AdminAlbumTracks Component
 * Route: /admin/albums/:id/tracks
 * Quản lý track trong album
 * - Thêm/xóa track
 * - Đặt disc/track number
 * - Kéo thả reorder
 */
const USE_MOCK = true;

const MOCK_ALBUM = {
  id: 'ALBUM-0001',
  title: 'Synthwave Dreams',
  artist: 'Luna Wave',
};

const MOCK_TRACKS = [
  { id: 'MEDIA-001', title: 'Neon Dreams', duration: '3:42', discNumber: 1, trackNumber: 1 },
  { id: 'MEDIA-002', title: 'Synthwave Nights', duration: '4:15', discNumber: 1, trackNumber: 2 },
  { id: 'MEDIA-003', title: 'Digital Horizon', duration: '3:58', discNumber: 1, trackNumber: 3 },
  { id: 'MEDIA-004', title: 'Electric Dreams', duration: '4:32', discNumber: 2, trackNumber: 1 },
  { id: 'MEDIA-005', title: 'Cosmic Journey', duration: '5:01', discNumber: 2, trackNumber: 2 },
];

function AdminAlbumTracks() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [album, setAlbum] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draggedTrack, setDraggedTrack] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (USE_MOCK) {
        setAlbum(MOCK_ALBUM);
        setTracks(MOCK_TRACKS);
      }
      setLoading(false);
    }, 500);
    return () => clearTimeout(timer);
  }, []);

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

  const handleRemoveTrack = (trackId) => {
    if (confirm('Remove this track from the album?')) {
      setTracks(tracks.filter(t => t.id !== trackId));
    }
  };

  const handleSaveOrder = async () => {
    setSaving(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    alert('Track order saved successfully!');
    setSaving(false);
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
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => alert('Open media selection dialog')}
        >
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
                          🗑️
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            ))}
        </div>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">🎵</div>
          <h3 className="admin-empty-title">No Tracks Yet</h3>
          <p className="admin-empty-description">Add tracks to organize your album</p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => alert('Open media selection dialog')}
          >
            <span>➕</span> Add First Track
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
