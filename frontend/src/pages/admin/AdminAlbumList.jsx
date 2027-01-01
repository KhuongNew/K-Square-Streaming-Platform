import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminPagination from '../../components/admin/AdminPagination';
import '../../assets/css/admin.css';
import { deleteAdminAlbum, listAdminAlbums, listAdminArtists, unwrapItems } from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';

/**
 * AdminAlbumList Component
 * Route: /admin/albums
 * Server-side paginated & debounced album management across all albums.
 */
function AdminAlbumList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [albums, setAlbums] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [artistFilter, setArtistFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minTrackCount, setMinTrackCount] = useState('');
  const [maxTrackCount, setMaxTrackCount] = useState('');
  const [debouncedTracks, setDebouncedTracks] = useState({ min: '', max: '' });
  const [sortBy, setSortBy] = useState('title');
  const [sortDir, setSortDir] = useState('asc');
  const [artists, setArtists] = useState([]);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 260);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTracks({ min: minTrackCount, max: maxTrackCount });
    }, 300);
    return () => clearTimeout(timer);
  }, [minTrackCount, maxTrackCount]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, artistFilter, statusFilter, debouncedTracks, sortBy, sortDir, itemsPerPage]);

  useEffect(() => {
    listAdminArtists({ limit: 2000, offset: 0, sortBy: 'name', sortDir: 'asc' })
      .then((result) => setArtists(unwrapItems(result)))
      .catch(() => setArtists([]));
  }, []);

  const loadAlbums = useCallback(async (signal) => {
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
      if (artistFilter !== 'all') params.artistId = artistFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (debouncedTracks.min !== '') params.minTrackCount = debouncedTracks.min;
      if (debouncedTracks.max !== '') params.maxTrackCount = debouncedTracks.max;

      const result = await listAdminAlbums(params, signal ? { signal } : {});
      if (reqId !== requestIdRef.current) return;

      const items = unwrapItems(result).map((album) => ({
        id: album.id,
        title: album.title,
        artist: album.artists?.map((artist) => artist.name).join(', ') || album.artistNames || 'No artist',
        releaseDate: album.releaseDate || album.release_date,
        trackCount: Number(album.trackCount || album.track_count || 0),
        status: album.status || 'ACTIVE',
        image: resolveApiUrl(album.coverUrl || album.cover_url) || '/album.svg',
      }));
      setAlbums(items);
      setTotalItems(Number(result?.pagination?.total ?? items.length));
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      if (reqId !== requestIdRef.current) return;
      setError(err.message || 'Could not load albums');
    } finally {
      if (reqId === requestIdRef.current) {
        setFetching(false);
        setInitialLoading(false);
      }
    }
  }, [debouncedSearch, artistFilter, statusFilter, debouncedTracks, sortBy, sortDir, currentPage, itemsPerPage]);

  useEffect(() => {
    const controller = new AbortController();
    loadAlbums(controller.signal);
    return () => controller.abort();
  }, [loadAlbums]);

  const artistOptions = useMemo(
    () => artists.map((artist) => <option key={artist.id} value={artist.id}>{artist.name}</option>),
    [artists]
  );

  const handleDelete = async (id) => {
    if (confirm('Delete this album? Media tracks will not be deleted.')) {
      try {
        await deleteAdminAlbum(id);
        await loadAlbums();
        notify('Album deleted', 'success');
      } catch (err) {
        notify(err.message || 'Delete album failed', 'error');
      }
    }
  };

  if (initialLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading albums...</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Album Management</h1>
        <p className="admin-page-subtitle">Manage all {totalItems.toLocaleString()} music albums and collections</p>
      </div>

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
            placeholder="Search albums, artists, or ID..."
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
          onClick={() => navigate('/admin/albums/new')}
        >
          <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create Album
        </button>
      </div>

      <div className="admin-filter-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <select className="admin-form-select" value={artistFilter} onChange={(e) => setArtistFilter(e.target.value)}>
          <option value="all">All Artists ({artists.length})</option>
          {artistOptions}
        </select>
        <select className="admin-form-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Status</option>
          <option value="DRAFT">Draft</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
        <input className="admin-form-input" type="number" min="0" placeholder="Min tracks" value={minTrackCount} onChange={(e) => setMinTrackCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Max tracks" value={maxTrackCount} onChange={(e) => setMaxTrackCount(e.target.value)} />
        <select className="admin-form-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="title">Sort by Title</option>
          <option value="releaseDate">Sort by Release Date</option>
          <option value="createdAt">Sort by Created</option>
          <option value="trackCount">Sort by Tracks</option>
        </select>
        <select className="admin-form-select" value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </div>

      {error ? (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">!</div>
          <h3 className="admin-empty-title">Albums load failed</h3>
          <p className="admin-empty-description">{error}</p>
          <button className="admin-btn admin-btn-primary" onClick={() => loadAlbums()}>Retry</button>
        </div>
      ) : albums.length > 0 ? (
        <>
          <div className="admin-table-wrapper" style={{ opacity: fetching ? 0.65 : 1, transition: 'opacity 0.15s ease' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: '60px' }}>COVER</th>
                  <th>TITLE</th>
                  <th>ARTIST</th>
                  <th>RELEASE DATE</th>
                  <th style={{ width: '80px' }}>TRACKS</th>
                  <th>STATUS</th>
                  <th style={{ width: '160px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {albums.map((album) => (
                  <tr key={album.id}>
                    <td>
                      <img
                        src={album.image}
                        alt={album.title}
                        loading="lazy"
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '4px',
                          objectFit: 'cover',
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{album.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-light)' }}>#{album.id}</div>
                    </td>
                    <td title={album.artist}>{album.artist}</td>
                    <td style={{ fontSize: '12px', color: 'var(--text-light)' }}>
                      {album.releaseDate ? new Date(album.releaseDate).toLocaleDateString() : '—'}
                    </td>
                    <td style={{ textAlign: 'center' }}>{album.trackCount}</td>
                    <td>
                      <span className={`admin-badge admin-badge--${album.status.toLowerCase()}`}>
                        {album.status}
                      </span>
                    </td>
                    <td>
                      <div className="admin-table-actions">
                        <button
                          className="admin-table-action-btn"
                          title="Edit"
                          onClick={() => navigate(`/admin/albums/${album.id}/edit`)}
                        >
                          <img src="/admin/admin-edit.svg" alt="" style={{ width: '16px', height: '16px' }} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title="Manage Tracks"
                          onClick={() => navigate(`/admin/albums/${album.id}/tracks`)}
                        >
                          <img src="/admin/admin-manage-track.svg" alt="" style={{ width: '16px', height: '16px' }} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          style={{
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            color: '#ef4444',
                          }}
                          title="Delete"
                          onClick={() => handleDelete(album.id)}
                        >
                          <img src="/admin/admin-delete.svg" alt="" style={{ width: '16px', height: '16px' }} />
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
            itemLabel="albums"
            onPageChange={setCurrentPage}
            onPageSizeChange={setItemsPerPage}
          />
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-album.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Albums Found</h3>
          <p className="admin-empty-description">
            {debouncedSearch ? 'No albums match your search.' : 'Create your first album.'}
          </p>
          <button
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/albums/new')}
          >
            <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create First Album
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminAlbumList;
