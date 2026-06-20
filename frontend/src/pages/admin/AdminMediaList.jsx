import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
import {
  deleteAdminMedia,
  listAdminMedia,
  unwrapItems,
  updateAdminMediaStatus,
  updateAdminMediaVisibility
} from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';
/**
 * AdminMediaList Component
 * Route: /admin/media
 * Quản lý danh sách Media với các tính năng:
 * - Lọc theo status (Draft, Public, Active)
 * - Search theo từ khóa
 * - Hiển thị bảng với: Thumbnail, Title, Artist, Genre, Access Mode, Actions
 * - Nút Edit, Delete, Search icon cho từng media
 */
function AdminMediaList() {
  const navigate = useNavigate();
  const [media, setMedia] = useState([]);
  const [filteredMedia, setFilteredMedia] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    loadMedia();
  }, []);

  const loadMedia = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listAdminMedia({ limit: 100, offset: 0 });
      const items = unwrapItems(result).filter((item) => item.status !== 'DELETED').map((item) => ({
        id: item.id,
        title: item.title,
        artist: item.artist_names || item.artists?.map((artist) => artist.name).join(', ') || 'Unknown Artist',
        genre: item.genre_names || item.genres?.map((genre) => genre.name).join(', ') || 'General',
        duration: item.duration_seconds ? `${Math.floor(Number(item.duration_seconds) / 60)}:${String(Math.floor(Number(item.duration_seconds) % 60)).padStart(2, '0')}` : '—',
        status: item.status,
        visibility: item.visibility,
        mediaType: item.media_type,
        accessLevel: item.access_tier === 'PREMIUM' ? 'Premium' : 'Free',
        image: resolveApiUrl(item.cover_url) || '/album.svg'
      }));
      setMedia(items);
    } catch (err) {
      setError(err.message || 'Could not load media');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Filter media based on active tab and search term
    let filtered = media;

    // Apply tab filter
    if (activeTab === 'draft') {
      filtered = filtered.filter(m => m.status === 'DRAFT');
    } else if (activeTab === 'public') {
      filtered = filtered.filter(m => m.visibility === 'PUBLIC');
    } else if (activeTab === 'active') {
      filtered = filtered.filter(m => m.status === 'ACTIVE');
    }

    // Apply search filter
    if (searchTerm) {
      filtered = filtered.filter(m =>
        m.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        m.artist.toLowerCase().includes(searchTerm.toLowerCase()) ||
        m.genre.toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(m.id).toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    setFilteredMedia(filtered);
    setCurrentPage(1); // Reset to first page
  }, [media, activeTab, searchTerm]);

  // Pagination
  const totalPages = Math.ceil(filteredMedia.length / itemsPerPage);
  const paginatedMedia = filteredMedia.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleDelete = async (id) => {
    if (confirm(`Are you sure you want to delete this media? This action cannot be undone.`)) {
      try {
        await deleteAdminMedia(id);
        setMedia((items) => items.filter(m => m.id !== id));
      } catch (err) {
        if (err.code === 'MEDIA_NOT_FOUND' || err.status === 404) {
          setMedia((items) => items.filter(m => m.id !== id));
          alert('Media was already deleted. The list has been refreshed.');
          return;
        }
        alert(err.message || 'Delete failed');
      }
    }
  };

  const handlePublishToggle = async (item) => {
    try {
      if (item.visibility === 'PUBLIC' && item.status === 'ACTIVE') {
        await updateAdminMediaVisibility(item.id, 'PRIVATE');
      } else {
        await updateAdminMediaStatus(item.id, 'ACTIVE');
        await updateAdminMediaVisibility(item.id, 'PUBLIC');
      }
      await loadMedia();
    } catch (err) {
      alert(err.message || 'Publish update failed');
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading media library...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">!</div>
        <h3 className="admin-empty-title">Media load failed</h3>
        <p className="admin-empty-description">{error}</p>
        <button className="admin-btn admin-btn-primary" onClick={loadMedia}>Retry</button>
      </div>
    );
  }

  // Tab counts
  const draftCount = media.filter(m => m.status === 'DRAFT').length;
  const publicCount = media.filter(m => m.visibility === 'PUBLIC').length;
  const activeCount = media.filter(m => m.status === 'ACTIVE').length;

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Media Management</h1>
        <p className="admin-page-subtitle">Manage and organize your music library</p>
      </div>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          className={`admin-tab ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          <span>📂</span>
          All
          <span className="admin-tab-badge">{media.length}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'draft' ? 'active' : ''}`}
          onClick={() => setActiveTab('draft')}
        >
          <span>📝</span>
          Draft
          <span className="admin-tab-badge">{draftCount}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'public' ? 'active' : ''}`}
          onClick={() => setActiveTab('public')}
        >
          <span>🌐</span>
          Public
          <span className="admin-tab-badge">{publicCount}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'active' ? 'active' : ''}`}
          onClick={() => setActiveTab('active')}
        >
          <span>✅</span>
          Active
          <span className="admin-tab-badge">{activeCount}</span>
        </button>
      </div>

      {/* Search & Filters */}
      <div style={{
        display: 'flex',
        gap: '12px',
        marginBottom: '24px',
        alignItems: 'center',
        flexWrap: 'wrap',
      }}>
        <div className="admin-search-bar" style={{ flex: 1, minWidth: '250px' }}>
          <svg className="admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <circle cx="11" cy="11" r="8"></circle>
            <path d="m21 21-4.35-4.35"></path>
          </svg>
          <input
            type="text"
            placeholder="Search songs, artists, genres..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <button className="admin-filter-btn">
          <span>⚙️</span> Filters
        </button>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/media/new')}
        >
          <span>➕</span> Create Media
        </button>
      </div>

      {/* Table */}
      {paginatedMedia.length > 0 ? (
        <>
          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: '50px' }}>COVER</th>
                  <th>SONG TITLE</th>
                  <th>ARTIST</th>
                  <th>GENRE</th>
                  <th style={{ width: '80px' }}>DURATION</th>
                  <th>ACCESS MODE</th>
                  <th>VISIBILITY</th>
                  <th>STATUS</th>
                  <th style={{ width: '120px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {paginatedMedia.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <img
                        src={item.image}
                        alt={item.title}
                        className="admin-table-image"
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{item.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-light)' }}>{item.duration}</div>
                    </td>
                    <td>{item.artist}</td>
                    <td>{item.genre}</td>
                    <td style={{ fontSize: '12px', color: 'var(--text-light)' }}>{item.duration}</td>
                    <td>
                      <span className={`admin-badge admin-badge--${item.accessLevel.toLowerCase()}`}>
                        {item.accessLevel}
                      </span>
                    </td>
                    <td>
                      <span className={`admin-badge admin-badge--${String(item.visibility).toLowerCase()}`}>
                        {item.visibility}
                      </span>
                    </td>
                    <td>
                      <span className={`admin-badge admin-badge--${item.status.toLowerCase()}`}>
                        {item.status}
                      </span>
                    </td>
                    <td>
                      <div className="admin-table-actions">
                        <button
                          className="admin-table-action-btn"
                          title="Edit"
                          onClick={() => navigate(`/admin/media/${item.id}/edit`)}
                        >
                          ✏️
                        </button>
                        <button
                          className="admin-table-action-btn"
                          style={{
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            color: '#ef4444',
                          }}
                          title="Delete"
                          onClick={() => handleDelete(item.id)}
                        >
                          🗑️
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title="View Details"
                          onClick={() => navigate(`/admin/media/${item.id}/edit`)}
                        >
                          🔍
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title={item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? 'Make Private' : 'Publish'}
                          onClick={() => handlePublishToggle(item)}
                        >
                          {item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? '🔒' : '🌐'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="admin-pagination">
              <button
                className="admin-pagination-btn"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(p => p - 1)}
              >
                ← Prev
              </button>
              {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                const page = i + 1;
                return (
                  <button
                    key={page}
                    className={`admin-pagination-btn ${currentPage === page ? 'active' : ''}`}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </button>
                );
              })}
              {totalPages > 5 && <span style={{ color: 'var(--text-light)' }}>...</span>}
              {totalPages > 5 && (
                <button
                  className={`admin-pagination-btn ${currentPage === totalPages ? 'active' : ''}`}
                  onClick={() => setCurrentPage(totalPages)}
                >
                  {totalPages}
                </button>
              )}
              <button
                className="admin-pagination-btn"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => p + 1)}
              >
                Next →
              </button>
            </div>
          )}

          {/* Results Info */}
          <div style={{
            marginTop: '16px',
            fontSize: '13px',
            color: 'var(--text-light)',
            textAlign: 'center',
          }}>
            Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredMedia.length)} of {filteredMedia.length} results
          </div>
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">🎵</div>
          <h3 className="admin-empty-title">No Media Found</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No media matches your search criteria.' : 'No media available in this category.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/media/new')}
          >
            <span>➕</span> Create First Media
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminMediaList;
