import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
import { deleteAdminAlbum, listAdminAlbums, unwrapItems } from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';
/**
 * AdminAlbumList Component
 * Route: /admin/albums
 * Quản lý danh sách album
 */
function AdminAlbumList() {
  const navigate = useNavigate();
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const itemsPerPage = 10;

  useEffect(() => {
    loadAlbums();
  }, []);

  const loadAlbums = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listAdminAlbums({ limit: 100, offset: 0 });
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

  // Filter
  let filtered = albums;
  if (searchTerm) {
    filtered = albums.filter(a =>
      a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.artist.toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(a.id).toLowerCase().includes(searchTerm.toLowerCase())
    );
  }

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
      } catch (err) {
        alert(err.message || 'Delete album failed');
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
          <span>➕</span> Create Album
        </button>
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
                          ✏️
                        </button>
                        <button
                          className="admin-table-action-btn"
                          title="Manage Tracks"
                          onClick={() => navigate(`/admin/albums/${album.id}/tracks`)}
                        >
                          📋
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
                          🗑️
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
              <button
                className="admin-pagination-btn"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => p + 1)}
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
          <div className="admin-empty-icon">💿</div>
          <h3 className="admin-empty-title">No Albums Found</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No albums match your search.' : 'Create your first album.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/albums/new')}
          >
            <span>➕</span> Create First Album
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminAlbumList;
