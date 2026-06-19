import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
/**
 * AdminDashboard Component
 * Route: /admin
 * Hiển thị trang chính của Admin Dashboard
 * - Popular Media, Artists, Albums
 * - Recent Media
 * - Tổng số item từ pagination
 * - Các nút quick action
 */
const USE_MOCK = true;

const MOCK_STATS = {
  totalMedia: 257,
  totalArtists: 42,
  totalAlbums: 18,
  draftMedia: 23,
  popularMedia: [
    { id: 1, title: 'Neon Dreams', artist: 'Luna Wave', plays: 15420, image: 'https://picsum.photos/80/80?random=1' },
    { id: 2, title: 'Golden Hour', artist: 'Sunset Boulevard', plays: 12890, image: 'https://picsum.photos/80/80?random=2' },
    { id: 3, title: 'Fading Echoes', artist: 'Midnight Riders', plays: 10567, image: 'https://picsum.photos/80/80?random=3' },
  ],
  popularArtists: [
    { id: 1, name: 'Luna Wave', followers: 8420, image: 'https://picsum.photos/80/80?random=10' },
    { id: 2, name: 'Sunset Boulevard', followers: 7230, image: 'https://picsum.photos/80/80?random=11' },
    { id: 3, name: 'The Noise Division', followers: 6150, image: 'https://picsum.photos/80/80?random=12' },
  ],
  popularAlbums: [
    { id: 1, title: 'Synthwave Dreams', artist: 'Luna Wave', tracks: 12, image: 'https://picsum.photos/80/80?random=20' },
    { id: 2, title: 'Sunset Paradise', artist: 'Sunset Boulevard', tracks: 10, image: 'https://picsum.photos/80/80?random=21' },
    { id: 3, title: 'Neon City', artist: 'Midnight Riders', tracks: 15, image: 'https://picsum.photos/80/80?random=22' },
  ],
  recentMedia: [
    { id: 1, title: 'Lost in the Static', artist: 'The Noise Division', status: 'DRAFT', createdAt: '2 hours ago' },
    { id: 2, title: 'Echoes in the Night', artist: 'Luna Wave', status: 'PROCESSING', createdAt: '4 hours ago' },
    { id: 3, title: 'Digital Sunset', artist: 'Astral Drift', status: 'ACTIVE', createdAt: '1 day ago' },
  ],
};

function StatCard({ icon, label, value, trend, color = 'pink' }) {
  return (
    <div style={{
      backgroundColor: 'var(--dark-card)',
      border: '1px solid var(--border-color)',
      borderRadius: 'var(--border-radius)',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
    }}>
      <div style={{
        fontSize: '28px',
        marginBottom: '8px',
      }}>
        {icon}
      </div>
      <div style={{
        fontSize: '13px',
        color: 'var(--text-light)',
      }}>
        {label}
      </div>
      <div style={{
        fontSize: '32px',
        fontWeight: '700',
        color: 'var(--text-white)',
      }}>
        {value}
      </div>
      {trend && (
        <div style={{
          fontSize: '12px',
          color: trend.increase ? '#10b981' : '#ef4444',
          marginTop: '4px',
        }}>
          {trend.increase ? '↑' : '↓'} {trend.value}% from last month
        </div>
      )}
    </div>
  );
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Simulate loading
    const timer = setTimeout(() => {
      if (USE_MOCK) {
        setStats(MOCK_STATS);
      }
      setLoading(false);
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading dashboard...</p>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '32px' }}>
        <h1 className="admin-page-title">Welcome to Admin Dashboard</h1>
        <p className="admin-page-subtitle">Manage and organize your music library</p>
      </div>

      {/* Quick Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        marginBottom: '32px',
        flexWrap: 'wrap',
      }}>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/media/new')}
        >
          <span>➕</span> Create Media
        </button>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/artists/new')}
        >
          <span>➕</span> Create Artist
        </button>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/albums/new')}
        >
          <span>➕</span> Create Album
        </button>
        <button 
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/media')}
        >
          <span>📊</span> Manage Media
        </button>
        <button 
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/ai-lyrics')}
        >
          <span>✨</span> AI Jobs
        </button>
      </div>

      {/* Stats Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '16px',
        marginBottom: '32px',
      }}>
        <StatCard 
          icon="🎵" 
          label="Total Media" 
          value={stats?.totalMedia || 0}
          trend={{ increase: true, value: 12 }}
        />
        <StatCard 
          icon="🎤" 
          label="Total Artists" 
          value={stats?.totalArtists || 0}
          trend={{ increase: true, value: 8 }}
        />
        <StatCard 
          icon="💿" 
          label="Total Albums" 
          value={stats?.totalAlbums || 0}
          trend={{ increase: false, value: 3 }}
        />
        <StatCard 
          icon="📝" 
          label="Draft Media" 
          value={stats?.draftMedia || 0}
          color="purple"
        />
      </div>

      {/* Content Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
        gap: '24px',
      }}>
        {/* Popular Media */}
        <div style={{
          backgroundColor: 'var(--dark-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--border-radius)',
          padding: '20px',
        }}>
          <h3 style={{
            fontSize: '16px',
            fontWeight: '600',
            marginBottom: '16px',
            color: 'var(--text-white)',
          }}>
            📊 Popular Media
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {stats?.popularMedia?.map((media) => (
              <div
                key={media.id}
                style={{
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'center',
                  padding: '12px',
                  backgroundColor: 'rgba(0, 0, 0, 0.3)',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.3)';
                }}
                onClick={() => navigate(`/admin/media/${media.id}/edit`)}
              >
                <img
                  src={media.image}
                  alt={media.title}
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '4px',
                    objectFit: 'cover',
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: '13px',
                    fontWeight: '600',
                    color: 'var(--text-white)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}>
                    {media.title}
                  </div>
                  <div style={{
                    fontSize: '12px',
                    color: 'var(--text-light)',
                  }}>
                    {media.artist} • {media.plays.toLocaleString()} plays
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Popular Artists */}
        <div style={{
          backgroundColor: 'var(--dark-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--border-radius)',
          padding: '20px',
        }}>
          <h3 style={{
            fontSize: '16px',
            fontWeight: '600',
            marginBottom: '16px',
            color: 'var(--text-white)',
          }}>
            🎤 Popular Artists
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {stats?.popularArtists?.map((artist) => (
              <div
                key={artist.id}
                style={{
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'center',
                  padding: '12px',
                  backgroundColor: 'rgba(0, 0, 0, 0.3)',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.3)';
                }}
                onClick={() => navigate(`/admin/artists/${artist.id}/edit`)}
              >
                <img
                  src={artist.image}
                  alt={artist.name}
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    objectFit: 'cover',
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: '13px',
                    fontWeight: '600',
                    color: 'var(--text-white)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}>
                    {artist.name}
                  </div>
                  <div style={{
                    fontSize: '12px',
                    color: 'var(--text-light)',
                  }}>
                    {artist.followers.toLocaleString()} followers
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Popular Albums */}
        <div style={{
          backgroundColor: 'var(--dark-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--border-radius)',
          padding: '20px',
        }}>
          <h3 style={{
            fontSize: '16px',
            fontWeight: '600',
            marginBottom: '16px',
            color: 'var(--text-white)',
          }}>
            💿 Popular Albums
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {stats?.popularAlbums?.map((album) => (
              <div
                key={album.id}
                style={{
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'center',
                  padding: '12px',
                  backgroundColor: 'rgba(0, 0, 0, 0.3)',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.3)';
                }}
                onClick={() => navigate(`/admin/albums/${album.id}/edit`)}
              >
                <img
                  src={album.image}
                  alt={album.title}
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '4px',
                    objectFit: 'cover',
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: '13px',
                    fontWeight: '600',
                    color: 'var(--text-white)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}>
                    {album.title}
                  </div>
                  <div style={{
                    fontSize: '12px',
                    color: 'var(--text-light)',
                  }}>
                    {album.artist} • {album.tracks} tracks
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Media */}
        <div style={{
          backgroundColor: 'var(--dark-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--border-radius)',
          padding: '20px',
          gridColumn: 'span 1',
        }}>
          <h3 style={{
            fontSize: '16px',
            fontWeight: '600',
            marginBottom: '16px',
            color: 'var(--text-white)',
          }}>
            ⏱️ Recent Media
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {stats?.recentMedia?.map((media) => (
              <div
                key={media.id}
                style={{
                  padding: '12px',
                  backgroundColor: 'rgba(0, 0, 0, 0.3)',
                  borderRadius: '6px',
                  borderLeft: `3px solid ${
                    media.status === 'DRAFT' ? '#9c88f0' :
                    media.status === 'PROCESSING' ? '#7c3aed' :
                    media.status === 'ACTIVE' ? '#10b981' : '#ef4444'
                  }`,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.3)';
                }}
                onClick={() => navigate(`/admin/media/${media.id}/edit`)}
              >
                <div style={{
                  fontSize: '13px',
                  fontWeight: '600',
                  color: 'var(--text-white)',
                  marginBottom: '4px',
                }}>
                  {media.title}
                </div>
                <div style={{
                  fontSize: '12px',
                  color: 'var(--text-light)',
                  marginBottom: '8px',
                }}>
                  {media.artist} • {media.createdAt}
                </div>
                <span className={`admin-badge admin-badge--${media.status.toLowerCase()}`}>
                  {media.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
