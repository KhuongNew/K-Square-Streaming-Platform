import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
import '../../assets/css/smartMood.css';
import {
  getAiSegmentStats,
  listAdminAlbums,
  listAdminArtists,
  listAdminMedia,
  listAiModels,
  unwrapItems
} from '../../services/adminApi';
import { formatPercent } from '../../constants/smartMood';
import { listPopularMedia, listTrendingMedia } from '../../services/mediaApi';
import { resolveApiUrl } from '../../services/apiClient';
/**
 * AdminDashboard Component
 * Route: /admin
 * Hiển thị trang chính của Admin Dashboard
 * - Popular Media, Artists, Albums
 * - Recent Media
 * - Tổng số item từ pagination
 * - Các nút quick action
 */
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
  const [error, setError] = useState(null);

  useEffect(() => {
    loadDashboard();
  }, []);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const [mediaResult, draftResult, activeResult, artistsResult, albumsResult, popularResult, trendingResult, aiModelsRes, aiStatsRes] = await Promise.all([
        listAdminMedia({ limit: 10, offset: 0 }),
        listAdminMedia({ limit: 1, offset: 0, status: 'DRAFT' }),
        listAdminMedia({ limit: 1, offset: 0, status: 'ACTIVE' }),
        listAdminArtists({ limit: 1 }),
        listAdminAlbums({ limit: 1 }),
        listPopularMedia({ limit: 5 }).catch(() => ({ items: [] })),
        listTrendingMedia({ limit: 5 }).catch(() => ({ items: [] })),
        listAiModels().catch(() => null),
        getAiSegmentStats().catch(() => null)
      ]);
      const mediaItems = unwrapItems(mediaResult);
      const artists = unwrapItems(artistsResult);
      const albums = unwrapItems(albumsResult);
      const aiModels = aiModelsRes?.models || aiModelsRes?.items || [];
      const activeAiModel = aiModels.find((m) => m.is_active) || aiModels[0] || null;
      const aiCleanFb = aiStatsRes?.segments
        ? aiStatsRes.segments.reduce((sum, s) => sum + Number(s.likes || 0) + Number(s.dislikes || 0), 0)
        : 0;
      const aiPoisonFb = aiStatsRes?.poisoning?.total_suspects
        ?? (aiStatsRes?.segments ? aiStatsRes.segments.reduce((sum, s) => sum + Number(s.poison_suspect_count ?? s.poison_suspects ?? 0), 0) : 0);
      const toMediaCard = (item) => ({
        id: item.id,
        title: item.title,
        artist: item.artist_names || item.artist || item.artists?.map((artist) => artist.name).join(', ') || 'Unknown Artist',
        plays: Number(item.play_count || item.plays || 0),
        image: resolveApiUrl(item.cover_url || item.coverUrl) || '/album.svg'
      });
      setStats({
        totalMedia: mediaResult.pagination?.total || mediaResult.pagination?.count || mediaItems.length,
        totalArtists: artistsResult.pagination?.total || artistsResult.pagination?.count || artists.length,
        totalAlbums: albumsResult.pagination?.total || albumsResult.pagination?.count || albums.length,
        draftMedia: draftResult.pagination?.total || draftResult.pagination?.count || unwrapItems(draftResult).length,
        activeMedia: activeResult.pagination?.total || activeResult.pagination?.count || unwrapItems(activeResult).length,
        aiSummary: {
          activeModel: activeAiModel,
          modelCount: aiModels.length,
          cleanFeedback: aiCleanFb,
          poisonFeedback: aiPoisonFb
        },
        popularMedia: unwrapItems(popularResult).map(toMediaCard),
        popularArtists: artists.slice(0, 5).map((artist) => ({
          id: artist.id,
          name: artist.name,
          followers: Number(artist.followerCount ?? artist.follower_count ?? 0),
          mediaCount: Number(artist.mediaCount || artist.media_count || 0),
          image: resolveApiUrl(artist.avatarUrl || artist.image_url) || '/default_user_image.svg'
        })),
        popularAlbums: albums.slice(0, 5).map((album) => ({
          id: album.id,
          title: album.title,
          artist: album.artists?.map((artist) => artist.name).join(', ') || album.artistNames || 'No artist',
          tracks: Number(album.trackCount || album.track_count || 0),
          image: resolveApiUrl(album.coverUrl || album.cover_url) || '/album.svg'
        })),
        recentMedia: mediaItems.slice(0, 5).map((item) => ({
          id: item.id,
          title: item.title,
          artist: item.artist_names || item.artists?.map((artist) => artist.name).join(', ') || 'Unknown Artist',
          status: item.status,
          createdAt: item.updated_at || item.created_at
        })),
        trendingMedia: unwrapItems(trendingResult).map(toMediaCard)
      });
    } catch (err) {
      setError(err.message || 'Could not load admin dashboard');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading dashboard...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">!</div>
        <h3 className="admin-empty-title">Dashboard load failed</h3>
        <p className="admin-empty-description">{error}</p>
        <button className="admin-btn admin-btn-primary" onClick={loadDashboard}>Refresh dashboard</button>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '28px' }}>
        <h1 className="admin-page-title">Bảng Điều Khiển Quản Trị K-Square</h1>
        <p className="admin-page-subtitle">Theo dõi kho nhạc, người theo dõi nghệ sĩ và hệ thống gợi ý thông minh Smart Mood AI</p>
      </div>

      {/* Quick Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        marginBottom: '28px',
        flexWrap: 'wrap',
      }}>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/media/new')}
        >
          <img src="/admin/admin-create.svg" className="admin-btn-icon" alt="" /> Thêm bài hát
        </button>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/artists/new')}
        >
          <img src="/admin/admin-create.svg" className="admin-btn-icon" alt="" /> Thêm nghệ sĩ
        </button>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/albums/new')}
        >
          <img src="/admin/admin-create.svg" className="admin-btn-icon" alt="" /> Thêm album
        </button>
        <button 
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/ai-models')}
        >
          <img src="/admin/admin-ai-model.svg" className="admin-btn-icon" alt="" /> Quản trị Smart Mood AI
        </button>
        <button 
          className="admin-btn admin-btn-secondary"
          onClick={loadDashboard}
        >
          <span>↻</span> Làm mới
        </button>
      </div>

      {/* Smart Mood AI Live Banner */}
      <div className="aim-overview-banner" style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
          <div>
            <strong style={{ fontSize: '16px', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <img src="/admin/admin-ai-model.svg" alt="" style={{ width: '18px', height: '18px', filter: 'brightness(0) invert(1)' }} />
              Trạng thái Hệ thống Thông minh (Smart Mood AI)
            </strong>
            <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.65)', marginTop: '2px' }}>
              Mô hình phân loại cảm xúc 4 phân khúc &amp; bộ lọc chống đầu độc phản hồi người dùng
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="admin-btn admin-btn-primary" onClick={() => navigate('/admin/ai-models')}>
              Quản lý mô hình .sav
            </button>
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => navigate('/admin/ai-models?tab=stats')}>
              Xem thống kê 4 phân khúc
            </button>
          </div>
        </div>
        <div className="aim-overview-kpis" style={{ marginBottom: 0 }}>
          <div className="aim-kpi">
            <span className="aim-kpi__label">Phiên bản đang chạy</span>
            <span className="aim-kpi__value">{stats?.aiSummary?.activeModel?.version || '—'}</span>
            <span className="aim-kpi__sub">{stats?.aiSummary?.activeModel?.algorithm_name || 'Chưa kích hoạt'}</span>
          </div>
          <div className="aim-kpi">
            <span className="aim-kpi__label">Độ chính xác (Accuracy)</span>
            <span className="aim-kpi__value">
              {stats?.aiSummary?.activeModel ? formatPercent(stats.aiSummary.activeModel.accuracy, 2) : '—'}
            </span>
            <span className="aim-kpi__sub">{stats?.aiSummary?.modelCount || 0} phiên bản .sav đã lưu</span>
          </div>
          <div className="aim-kpi">
            <span className="aim-kpi__label">Phản hồi gợi ý sạch</span>
            <span className="aim-kpi__value">{stats?.aiSummary?.cleanFeedback ?? 0}</span>
            <span className="aim-kpi__sub">Đủ điều kiện tái huấn luyện</span>
          </div>
          <div className="aim-kpi">
            <span className="aim-kpi__label">Mẫu nghi đầu độc đã chặn</span>
            <span className="aim-kpi__value">{stats?.aiSummary?.poisonFeedback ?? 0}</span>
            <span className="aim-kpi__sub">Tự động cách ly bởi bộ lọc</span>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '16px',
        marginBottom: '32px',
      }}>
        <StatCard
          icon={<img src="/admin/admin-manage-track.svg" style={{width:'28px',height:'28px'}} />}
          label="Total Media"
          value={stats?.totalMedia || 0}
        />
        <StatCard
          icon={<img src="/admin/admin-artist.svg" style={{width:'28px',height:'28px'}} />}
          label="Total Artists"
          value={stats?.totalArtists || 0}
        />
        <StatCard
          icon={<img src="/admin/admin-album.svg" style={{width:'28px',height:'28px'}} />}
          label="Total Albums"
          value={stats?.totalAlbums || 0}
        />
        <StatCard
          icon={<img src="/admin/admin-draft-media.svg" style={{width:'28px',height:'28px'}} />}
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
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <img src="/admin/admin-popular-media.svg" style={{width:'20px',height:'20px'}} />
            Popular Media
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
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <img src="/admin/admin-artist.svg" style={{width:'20px',height:'20px'}} />
            Popular Artists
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
                    {artist.followers.toLocaleString('vi-VN')} người theo dõi • {artist.mediaCount} bài hát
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
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <img src="/admin/admin-album.svg" style={{width:'20px',height:'20px'}} />
            Popular Albums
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
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <img src="/admin/admin-clock.svg" style={{width:'20px',height:'20px'}} />
            Recent Media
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
