import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import '../../assets/css/admin.css';
import {
  deleteAdminMedia,
  listAdminAlbums,
  listAdminArtists,
  listAdminMedia,
  unwrapItems,
  updateAdminMediaStatus,
  updateAdminMediaVisibility
} from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';
import { scrollToTop } from '../../utils/scroll';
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
  const { notify } = useToast();
  const [media, setMedia] = useState([]);
  const [filteredMedia, setFilteredMedia] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState('all');
  const [albumFilter, setAlbumFilter] = useState('all');
  const [artistFilter, setArtistFilter] = useState('all');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [albums, setAlbums] = useState([]);
  const [artists, setArtists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    loadOptions();
  }, []);

  useEffect(() => {
    loadMedia();
  }, [activeTab, searchTerm, mediaTypeFilter, albumFilter, artistFilter, sortBy, sortDir]);

  const loadOptions = async () => {
    const [albumResult, artistResult] = await Promise.all([
      listAdminAlbums({ limit: 100, offset: 0 }).catch(() => ({ items: [] })),
      listAdminArtists({ limit: 100, offset: 0 }).catch(() => ({ items: [] })),
    ]);
    setAlbums(unwrapItems(albumResult));
    setArtists(unwrapItems(artistResult));
  };

  const loadMedia = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { limit: 100, offset: 0, sortBy, sortDir };
      if (searchTerm.trim()) params.q = searchTerm.trim();
      if (activeTab === 'draft') params.status = 'DRAFT';
      if (activeTab === 'public') params.visibility = 'PUBLIC';
      if (activeTab === 'active') params.status = 'ACTIVE';
      if (mediaTypeFilter !== 'all') params.mediaType = mediaTypeFilter;
      if (albumFilter !== 'all') params.albumId = albumFilter;
      if (artistFilter !== 'all') params.artistId = artistFilter;
      const result = await listAdminMedia(params);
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
    setFilteredMedia(media);
    setCurrentPage(1); // Reset to first page
  }, [media]);

  const handlePageChange = (nextOrUpdater) => {
    setCurrentPage(nextOrUpdater);
    scrollToTop('smooth');
  };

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
        await loadOptions();
      } catch (err) {
        if (err.code === 'MEDIA_NOT_FOUND' || err.status === 404) {
          setMedia((items) => items.filter(m => m.id !== id));
          notify('Media was already deleted. The list has been refreshed.', 'info');
          return;
        }
        notify(err.message || 'Delete failed', 'error');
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
      notify(err.message || 'Publish update failed', 'error');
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
          <img src="/admin/admin-folder.svg" style={{width:'16px',height:'16px'}} />
          All
          <span className="admin-tab-badge">{media.length}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'draft' ? 'active' : ''}`}
          onClick={() => setActiveTab('draft')}
        >
          <img src="/admin/admin-draft-media.svg" style={{width:'16px',height:'16px'}} />
          Draft
          <span className="admin-tab-badge">{draftCount}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'public' ? 'active' : ''}`}
          onClick={() => setActiveTab('public')}
        >
          <img src="/admin/admin-public.svg" style={{width:'16px',height:'16px'}} />
          Public
          <span className="admin-tab-badge">{publicCount}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'active' ? 'active' : ''}`}
          onClick={() => setActiveTab('active')}
        >
          <img src="/admin/admin-active.svg" style={{width:'16px',height:'16px'}} />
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
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/media/new')}
        >
          <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create Media
        </button>
      </div>

      <div className="admin-filter-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <select className="admin-form-select" value={mediaTypeFilter} onChange={(e) => setMediaTypeFilter(e.target.value)}>
          <option value="all">All Media Types</option>
          <option value="AUDIO">Audio</option>
          <option value="VIDEO">Video</option>
          <option value="PODCAST">Podcast</option>
        </select>
        <select className="admin-form-select" value={albumFilter} onChange={(e) => setAlbumFilter(e.target.value)}>
          <option value="all">All Albums</option>
          {albums.map((album) => <option key={album.id} value={album.id}>{album.title}</option>)}
        </select>
        <select className="admin-form-select" value={artistFilter} onChange={(e) => setArtistFilter(e.target.value)}>
          <option value="all">All Artists</option>
          {artists.map((artist) => <option key={artist.id} value={artist.id}>{artist.name}</option>)}
        </select>
        <select className="admin-form-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="title">Sort by Title</option>
          <option value="createdAt">Sort by Created</option>
          <option value="updatedAt">Sort by Updated</option>
          <option value="duration">Sort by Duration</option>
          <option value="playCount">Sort by Plays</option>
        </select>
        <select className="admin-form-select" value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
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
                          <img src="/admin/admin-edit.svg" style={{width:'16px',height:'16px'}} />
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
                          <img src="/admin/admin-delete.svg" alt="" style={{ width: '16px', height: '16px' }} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title="View Details"
                          onClick={() => navigate(`/admin/media/${item.id}/edit`)}
                        >
                          <img src="/admin/admin-search.svg" style={{width:'16px',height:'16px'}} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title={item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? 'Make Private' : 'Publish'}
                          onClick={() => handlePublishToggle(item)}
                        >
                          <img src={item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? '/lock.svg' : '/admin/admin-public.svg'} alt="" style={{ width: '16px', height: '16px' }} />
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
                onClick={() => handlePageChange(p => p - 1)}
              >
                ← Prev
              </button>
              {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                const page = i + 1;
                return (
                  <button
                    key={page}
                    className={`admin-pagination-btn ${currentPage === page ? 'active' : ''}`}
                    onClick={() => handlePageChange(page)}
                  >
                    {page}
                  </button>
                );
              })}
              {totalPages > 5 && <span style={{ color: 'var(--text-light)' }}>...</span>}
              {totalPages > 5 && (
                <button
                  className={`admin-pagination-btn ${currentPage === totalPages ? 'active' : ''}`}
                  onClick={() => handlePageChange(totalPages)}
                >
                  {totalPages}
                </button>
              )}
              <button
                className="admin-pagination-btn"
                disabled={currentPage === totalPages}
                onClick={() => handlePageChange(p => p + 1)}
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
          <div className="admin-empty-icon"><img src="/admin/admin-media.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Media Found</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No media matches your search criteria.' : 'No media available in this category.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/media/new')}
          >
            <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create First Media
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminMediaList;
