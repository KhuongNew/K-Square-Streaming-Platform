import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminPagination from '../../components/admin/AdminPagination';
import '../../assets/css/admin.css';
import { deleteAdminArtist, listAdminArtists, unwrapItems, updateAdminArtist } from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';

/**
 * AdminArtistList Component
 * Route: /admin/artists
 * Server-side paginated & debounced artist management across all artists.
 */
function AdminArtistList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [artists, setArtists] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minAlbumCount, setMinAlbumCount] = useState('');
  const [maxAlbumCount, setMaxAlbumCount] = useState('');
  const [minMediaCount, setMinMediaCount] = useState('');
  const [maxMediaCount, setMaxMediaCount] = useState('');
  const [debouncedCounts, setDebouncedCounts] = useState({ minA: '', maxA: '', minM: '', maxM: '' });
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const requestIdRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 260);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedCounts({ minA: minAlbumCount, maxA: maxAlbumCount, minM: minMediaCount, maxM: maxMediaCount });
    }, 300);
    return () => clearTimeout(timer);
  }, [minAlbumCount, maxAlbumCount, minMediaCount, maxMediaCount]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, debouncedCounts, sortBy, sortDir, itemsPerPage]);

  const loadArtists = useCallback(async (signal) => {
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
      if (statusFilter !== 'all') params.status = statusFilter;
      if (debouncedCounts.minA !== '') params.minAlbumCount = debouncedCounts.minA;
      if (debouncedCounts.maxA !== '') params.maxAlbumCount = debouncedCounts.maxA;
      if (debouncedCounts.minM !== '') params.minMediaCount = debouncedCounts.minM;
      if (debouncedCounts.maxM !== '') params.maxMediaCount = debouncedCounts.maxM;

      const result = await listAdminArtists(params, signal ? { signal } : {});
      if (reqId !== requestIdRef.current) return;

      const items = unwrapItems(result).map((artist) => ({
        id: artist.id,
        name: artist.name,
        bio: artist.bio || artist.biography || '',
        followers: Number(artist.followerCount || artist.follower_count || 0),
        mediaCount: Number(artist.mediaCount || artist.media_count || 0),
        albumCount: Number(artist.albumCount || artist.album_count || 0),
        status: artist.status || 'ACTIVE',
        image: resolveApiUrl(artist.avatarUrl || artist.avatar_url || artist.image_url || artist.imageUrl) || '/default_user_image.svg'
      }));
      setArtists(items);
      setTotalItems(Number(result?.pagination?.total ?? items.length));
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      if (reqId !== requestIdRef.current) return;
      setError(err.message || 'Could not load artists');
    } finally {
      if (reqId === requestIdRef.current) {
        setFetching(false);
        setInitialLoading(false);
      }
    }
  }, [debouncedSearch, statusFilter, debouncedCounts, sortBy, sortDir, currentPage, itemsPerPage]);

  useEffect(() => {
    const controller = new AbortController();
    loadArtists(controller.signal);
    return () => controller.abort();
  }, [loadArtists]);

  const handleDelete = async (id) => {
    if (confirm('Are you sure? This will remove the artist from the system.')) {
      try {
        await deleteAdminArtist(id);
        await loadArtists();
      } catch (err) {
        notify(err.message || 'Delete artist failed', 'error');
      }
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    try {
      await updateAdminArtist(id, { status: newStatus });
      setArtists((prev) => prev.map((a) => (a.id === id ? { ...a, status: newStatus } : a)));
    } catch (err) {
      notify(err.message || 'Update artist status failed', 'error');
    }
  };

  if (initialLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading artists...</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Artist Management</h1>
        <p className="admin-page-subtitle">Manage all {totalItems.toLocaleString()} music artists</p>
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
            placeholder="Search artists by name, slug, or ID..."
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
        <select
          className="admin-form-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ width: 'auto', minWidth: '140px' }}
        >
          <option value="all">All Status</option>
          <option value="DRAFT">Draft</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
        <button
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/artists/new')}
        >
          <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create Artist
        </button>
      </div>

      <div className="admin-filter-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <input className="admin-form-input" type="number" min="0" placeholder="Min albums" value={minAlbumCount} onChange={(e) => setMinAlbumCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Max albums" value={maxAlbumCount} onChange={(e) => setMaxAlbumCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Min media" value={minMediaCount} onChange={(e) => setMinMediaCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Max media" value={maxMediaCount} onChange={(e) => setMaxMediaCount(e.target.value)} />
        <select className="admin-form-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="name">Sort by Name</option>
          <option value="followerCount">Sort by Followers</option>
          <option value="createdAt">Sort by Created</option>
          <option value="albumCount">Sort by Albums</option>
          <option value="mediaCount">Sort by Media</option>
        </select>
        <select className="admin-form-select" value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </div>

      {error ? (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">!</div>
          <h3 className="admin-empty-title">Artists load failed</h3>
          <p className="admin-empty-description">{error}</p>
          <button className="admin-btn admin-btn-primary" onClick={() => loadArtists()}>Retry</button>
        </div>
      ) : artists.length > 0 ? (
        <>
          <div className="admin-table-wrapper" style={{ opacity: fetching ? 0.65 : 1, transition: 'opacity 0.15s ease' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: '60px' }}>AVATAR</th>
                  <th>NAME</th>
                  <th>ID</th>
                  <th>BIO</th>
                  <th style={{ width: '100px' }}>FOLLOWERS</th>
                  <th style={{ width: '80px' }}>MEDIA</th>
                  <th style={{ width: '80px' }}>ALBUMS</th>
                  <th>STATUS</th>
                  <th style={{ width: '120px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {artists.map((artist) => (
                  <tr key={artist.id}>
                    <td>
                      <img
                        src={artist.image}
                        alt={artist.name}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = '/default_user_image.svg';
                        }}
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          objectFit: 'cover',
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{artist.name}</div>
                    </td>
                    <td style={{ fontSize: '12px', color: 'var(--text-light)' }}>{artist.id}</td>
                    <td style={{ fontSize: '12px', color: 'var(--text-light)' }} title={artist.bio}>
                      {(artist.bio || '').substring(0, 36)}{artist.bio?.length > 36 ? '...' : ''}
                    </td>
                    <td>{artist.followers.toLocaleString()}</td>
                    <td style={{ textAlign: 'center' }}>{artist.mediaCount}</td>
                    <td style={{ textAlign: 'center' }}>{artist.albumCount}</td>
                    <td>
                      <div className="admin-toggle-group" style={{ width: 'auto' }}>
                        <button
                          type="button"
                          className={`admin-toggle-btn ${artist.status === 'ACTIVE' ? 'active' : ''}`}
                          onClick={() => handleStatusChange(artist.id, 'ACTIVE')}
                          style={{ padding: '4px 12px', fontSize: '12px' }}
                        >
                          Active
                        </button>
                        <button
                          type="button"
                          className={`admin-toggle-btn ${artist.status === 'INACTIVE' ? 'active' : ''}`}
                          onClick={() => handleStatusChange(artist.id, 'INACTIVE')}
                          style={{ padding: '4px 12px', fontSize: '12px' }}
                        >
                          Inactive
                        </button>
                      </div>
                    </td>
                    <td>
                      <div className="admin-table-actions">
                        <button
                          className="admin-table-action-btn"
                          title="Edit"
                          onClick={() => navigate(`/admin/artists/${artist.id}/edit`)}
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
                          onClick={() => handleDelete(artist.id)}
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
            itemLabel="artists"
            onPageChange={setCurrentPage}
            onPageSizeChange={setItemsPerPage}
          />
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-artist.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Artists Found</h3>
          <p className="admin-empty-description">
            {debouncedSearch ? 'No artists match your search.' : 'Start by creating your first artist.'}
          </p>
          <button
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/artists/new')}
          >
            <img src="/admin/admin-create.svg" alt="" className="admin-btn-icon" /> Create First Artist
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminArtistList;
