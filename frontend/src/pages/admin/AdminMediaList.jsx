import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminPagination from '../../components/admin/AdminPagination';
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

/**
 * AdminMediaList Component
 * Route: /admin/media
 * Server-side paginated & debounced media management across the entire catalog.
 */
function AdminMediaList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [media, setMedia] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [summary, setSummary] = useState({ all: 0, draft: 0, public: 0, active: 0 });
  const [activeTab, setActiveTab] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState('all');
  const [albumFilter, setAlbumFilter] = useState('all');
  const [artistFilter, setArtistFilter] = useState('all');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [albums, setAlbums] = useState([]);
  const [artists, setArtists] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 260);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, debouncedSearch, mediaTypeFilter, albumFilter, artistFilter, sortBy, sortDir, itemsPerPage]);

  const loadOptions = useCallback(async () => {
    const [albumResult, artistResult] = await Promise.all([
      listAdminAlbums({ limit: 2000, offset: 0, sortBy: 'title', sortDir: 'asc' }).catch(() => ({ items: [] })),
      listAdminArtists({ limit: 2000, offset: 0, sortBy: 'name', sortDir: 'asc' }).catch(() => ({ items: [] })),
    ]);
    setAlbums(unwrapItems(albumResult));
    setArtists(unwrapItems(artistResult));
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const loadMedia = useCallback(async (signal) => {
    const reqId = ++requestIdRef.current;
    setFetching(true);
    setError(null);
    try {
      const params = {
        limit: itemsPerPage,
        offset: (currentPage - 1) * itemsPerPage,
        sortBy,
        sortDir
      };
      if (debouncedSearch) params.q = debouncedSearch;
      if (activeTab === 'draft') params.status = 'DRAFT';
      if (activeTab === 'public') params.visibility = 'PUBLIC';
      if (activeTab === 'active') params.status = 'ACTIVE';
      if (mediaTypeFilter !== 'all') params.mediaType = mediaTypeFilter;
      if (albumFilter !== 'all') params.albumId = albumFilter;
      if (artistFilter !== 'all') params.artistId = artistFilter;

      const result = await listAdminMedia(params, signal ? { signal } : {});
      if (reqId !== requestIdRef.current) return;

      const items = unwrapItems(result).filter((item) => item.status !== 'DELETED').map((item) => ({
        id: item.id,
        title: item.title,
        artist: item.artist_names || item.artists?.map((artist) => artist.name).join(', ') || 'Unknown Artist',
        genre: item.genre_names || item.genres?.map((genre) => genre.name).join(', ') || 'General',
        duration: item.duration_seconds
          ? `${Math.floor(Number(item.duration_seconds) / 60)}:${String(Math.floor(Number(item.duration_seconds) % 60)).padStart(2, '0')}`
          : '—',
        status: item.status,
        visibility: item.visibility,
        mediaType: item.media_type,
        accessLevel: item.access_tier === 'PREMIUM' ? 'Premium' : 'Free',
        image: resolveApiUrl(item.cover_url) || '/album.svg'
      }));
      setMedia(items);
      setTotalItems(Number(result?.pagination?.total ?? items.length));
      if (result?.summary) {
        setSummary(result.summary);
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      if (reqId !== requestIdRef.current) return;
      setError(err.message || 'Could not load media');
    } finally {
      if (reqId === requestIdRef.current) {
        setFetching(false);
        setInitialLoading(false);
      }
    }
  }, [activeTab, debouncedSearch, mediaTypeFilter, albumFilter, artistFilter, sortBy, sortDir, currentPage, itemsPerPage]);

  useEffect(() => {
    const controller = new AbortController();
    loadMedia(controller.signal);
    return () => controller.abort();
  }, [loadMedia]);

  const albumOptions = useMemo(
    () => albums.map((album) => <option key={album.id} value={album.id}>{album.title}</option>),
    [albums]
  );

  const artistOptions = useMemo(
    () => artists.map((artist) => <option key={artist.id} value={artist.id}>{artist.name}</option>),
    [artists]
  );

  const handleDelete = async (id) => {
    if (confirm('Are you sure you want to delete this media? This action cannot be undone.')) {
      try {
        await deleteAdminMedia(id);
        await loadMedia();
        await loadOptions();
      } catch (err) {
        if (err.code === 'MEDIA_NOT_FOUND' || err.status === 404) {
          await loadMedia();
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

  if (initialLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading media library...</p>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Media Management</h1>
        <p className="admin-page-subtitle">
          Manage and organize all {summary.all.toLocaleString()} tracks in your music library
        </p>
      </div>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          className={`admin-tab ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          <img src="/admin/admin-folder.svg" alt="" style={{ width: '16px', height: '16px' }} />
          All
          <span className="admin-tab-badge">{summary.all.toLocaleString()}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'draft' ? 'active' : ''}`}
          onClick={() => setActiveTab('draft')}
        >
          <img src="/admin/admin-draft-media.svg" alt="" style={{ width: '16px', height: '16px' }} />
          Draft
          <span className="admin-tab-badge">{summary.draft.toLocaleString()}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'public' ? 'active' : ''}`}
          onClick={() => setActiveTab('public')}
        >
          <img src="/admin/admin-public.svg" alt="" style={{ width: '16px', height: '16px' }} />
          Public
          <span className="admin-tab-badge">{summary.public.toLocaleString()}</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'active' ? 'active' : ''}`}
          onClick={() => setActiveTab('active')}
        >
          <img src="/admin/admin-active.svg" alt="" style={{ width: '16px', height: '16px' }} />
          Active
          <span className="admin-tab-badge">{summary.active.toLocaleString()}</span>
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
        <div className="admin-search-bar" style={{ flex: 1, minWidth: '250px', position: 'relative' }}>
          <svg className="admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <circle cx="11" cy="11" r="8"></circle>
            <path d="m21 21-4.35-4.35"></path>
          </svg>
          <input
            type="text"
            placeholder="Search songs, artists, albums, genres, or ID..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ paddingRight: searchInput ? '68px' : '16px' }}
          />
          {fetching && (
            <span style={{
              position: 'absolute',
              right: searchInput ? '36px' : '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: '11px',
              color: 'var(--text-light)'
            }}>
              ...
            </span>
          )}
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              style={{
                position: 'absolute',
                right: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                color: 'var(--text-light)',
                cursor: 'pointer',
                fontSize: '16px',
                lineHeight: 1
              }}
            >
              ×
            </button>
          )}
        </div>
        <button
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/media/new')}
        >
          <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create Media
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
          <option value="all">All Albums ({albums.length})</option>
          {albumOptions}
        </select>
        <select className="admin-form-select" value={artistFilter} onChange={(e) => setArtistFilter(e.target.value)}>
          <option value="all">All Artists ({artists.length})</option>
          {artistOptions}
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

      {error ? (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">!</div>
          <h3 className="admin-empty-title">Media load failed</h3>
          <p className="admin-empty-description">{error}</p>
          <button className="admin-btn admin-btn-primary" onClick={() => loadMedia()}>Retry</button>
        </div>
      ) : media.length > 0 ? (
        <>
          <div className="admin-table-wrapper" style={{ opacity: fetching ? 0.65 : 1, transition: 'opacity 0.15s ease' }}>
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
                  <th style={{ width: '130px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {media.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <img
                        src={item.image}
                        alt={item.title}
                        loading="lazy"
                        className="admin-table-image"
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{item.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-light)' }}>#{item.id} • {item.duration}</div>
                    </td>
                    <td title={item.artist}>{item.artist}</td>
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
                          <img src="/admin/admin-edit.svg" alt="" style={{ width: '16px', height: '16px' }} />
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
                          <img src="/admin/admin-search.svg" alt="" style={{ width: '16px', height: '16px' }} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title={item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? 'Make Private' : 'Publish'}
                          onClick={() => handlePublishToggle(item)}
                        >
                          <img
                            src={item.visibility === 'PUBLIC' && item.status === 'ACTIVE' ? '/lock.svg' : '/admin/admin-public.svg'}
                            alt=""
                            style={{ width: '16px', height: '16px' }}
                          />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            currentPage={currentPage}
            totalItems={totalItems}
            itemsPerPage={itemsPerPage}
            itemLabel="songs"
            onPageChange={setCurrentPage}
            onPageSizeChange={setItemsPerPage}
          />
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-music.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Media Found</h3>
          <p className="admin-empty-description">
            {debouncedSearch ? 'No songs match your search query.' : 'Start by creating your first media item.'}
          </p>
          <button
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/media/new')}
          >
            <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create Media
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminMediaList;
