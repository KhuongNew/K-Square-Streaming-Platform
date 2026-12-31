import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import '../../assets/css/admin.css';
import { scrollToTop } from '../../utils/scroll';
import { deleteAdminAlbum, listAdminAlbums, listAdminArtists, unwrapItems } from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';
/**
 * AdminAlbumList Component
 * Route: /admin/albums
 * Quản lý danh sách album
 */
function AdminAlbumList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [artistFilter, setArtistFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minTrackCount, setMinTrackCount] = useState('');
  const [maxTrackCount, setMaxTrackCount] = useState('');
  const [sortBy, setSortBy] = useState('title');
  const [sortDir, setSortDir] = useState('asc');
  const [artists, setArtists] = useState([]);
  const itemsPerPage = 10;

  useEffect(() => {
    loadArtists();
  }, []);

  useEffect(() => {
    loadAlbums();
    setCurrentPage(1);
  }, [searchTerm, artistFilter, statusFilter, minTrackCount, maxTrackCount, sortBy, sortDir]);

  const loadArtists = async () => {
    const result = await listAdminArtists({ limit: 100, offset: 0 }).catch(() => ({ items: [] }));
    setArtists(unwrapItems(result));
  };

  const loadAlbums = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { limit: 100, offset: 0, sortBy, sortDir };
      if (searchTerm.trim()) params.q = searchTerm.trim();
      if (artistFilter !== 'all') params.artistId = artistFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (minTrackCount !== '') params.minTrackCount = minTrackCount;
      if (maxTrackCount !== '') params.maxTrackCount = maxTrackCount;
      const result = await listAdminAlbums(params);
      setAlbums(unwrapItems(result).map((album) => ({
        id: album.id,
        title: album.title,
        artist: album.artists?.map((artist) => artist.name).join(', ') || album.artistNames || 'No artist',
        releaseDate: album.releaseDate || album.release_date,
        trackCount: Number(album.trackCount || album.track_count || 0),
        status: album.status || 'ACTIVE',
        image: resolveApiUrl(album.coverUrl || album.cover_url) || '/album.svg',
      })));
    } catch (err) {
      setError(err.message || 'Could not load albums');
    } finally {
      setLoading(false);
    }
  };

  const filtered = albums;

  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const paginatedAlbums = filtered.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleDelete = async (id) => {
    if (confirm('Delete this album? Media tracks will not be deleted.')) {
      try {
        await deleteAdminAlbum(id);
        setAlbums(albums.filter(a => a.id !== id));
        notify('Album deleted', 'success');
      } catch (err) {
        notify(err.message || 'Delete album failed', 'error');
      }
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading albums...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">!</div>
        <h3 className="admin-empty-title">Albums load failed</h3>
        <p className="admin-empty-description">{error}</p>
        <button className="admin-btn admin-btn-primary" onClick={loadAlbums}>Retry</button>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Album Management</h1>
        <p className="admin-page-subtitle">Manage your music albums and collections</p>
      </div>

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
            placeholder="Search albums..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => navigate('/admin/albums/new')}
        >
          <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create Album
        </button>
      </div>

      <div className="admin-filter-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <select className="admin-form-select" value={artistFilter} onChange={(e) => setArtistFilter(e.target.value)}>
          <option value="all">All Artists</option>
          {artists.map((artist) => <option key={artist.id} value={artist.id}>{artist.name}</option>)}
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

      {paginatedAlbums.length > 0 ? (
        <>
          <div className="admin-table-wrapper">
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
                {paginatedAlbums.map((album) => (
                  <tr key={album.id}>
                    <td>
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
                    </td>
                    <td>
                      <div style={{ fontWeight: '600' }}>{album.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-light)' }}>{album.id}</div>
                    </td>
                    <td>{album.artist}</td>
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
                          <img src="/admin/admin-edit.svg" style={{width:'16px',height:'16px'}} />
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title="Manage Tracks"
                          onClick={() => navigate(`/admin/albums/${album.id}/tracks`)}
                        >
                          <img src="/admin/admin-manage-track.svg" style={{width:'16px',height:'16px'}} />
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
                          <img src="/admin/admin-delete.svg" style={{width:'16px',height:'16px'}} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="admin-pagination">
              <button
                className="admin-pagination-btn"
                disabled={currentPage === 1}
                onClick={() => { setCurrentPage(p => p - 1); scrollToTop('smooth'); }}
              >
                ← Prev
              </button>
              {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                const page = i + 1;
                return (
                  <button
                    key={page}
                    className={`admin-pagination-btn ${currentPage === page ? 'active' : ''}`}
                    onClick={() => { setCurrentPage(page); scrollToTop('smooth'); }}
                  >
                    {page}
                  </button>
                );
              })}
              <button
                className="admin-pagination-btn"
                disabled={currentPage === totalPages}
                onClick={() => { setCurrentPage(p => p + 1); scrollToTop('smooth'); }}
              >
                Next →
              </button>
            </div>
          )}

          <div style={{
            marginTop: '16px',
            fontSize: '13px',
            color: 'var(--text-light)',
            textAlign: 'center',
          }}>
            Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filtered.length)} of {filtered.length} albums
          </div>
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-album.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Albums Found</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No albums match your search.' : 'Create your first album.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/albums/new')}
          >
            <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create First Album
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminAlbumList;
