import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import '../../assets/css/admin.css';
import { scrollToTop } from '../../utils/scroll';
import { deleteAdminArtist, listAdminArtists, unwrapItems, updateAdminArtist } from '../../services/adminApi';
import { resolveApiUrl } from '../../services/apiClient';
/**
 * AdminArtistList Component
 * Route: /admin/artists
 * Quản lý danh sách nghệ sĩ
 */
function AdminArtistList() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [artists, setArtists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minAlbumCount, setMinAlbumCount] = useState('');
  const [maxAlbumCount, setMaxAlbumCount] = useState('');
  const [minMediaCount, setMinMediaCount] = useState('');
  const [maxMediaCount, setMaxMediaCount] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const itemsPerPage = 10;

  useEffect(() => {
    loadArtists();
    setCurrentPage(1);
  }, [searchTerm, statusFilter, minAlbumCount, maxAlbumCount, minMediaCount, maxMediaCount, sortBy, sortDir]);

  const loadArtists = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { limit: 100, offset: 0, sortBy, sortDir };
      if (searchTerm.trim()) params.q = searchTerm.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      if (minAlbumCount !== '') params.minAlbumCount = minAlbumCount;
      if (maxAlbumCount !== '') params.maxAlbumCount = maxAlbumCount;
      if (minMediaCount !== '') params.minMediaCount = minMediaCount;
      if (maxMediaCount !== '') params.maxMediaCount = maxMediaCount;
      const result = await listAdminArtists(params);
      setArtists(unwrapItems(result).map((artist) => ({
        id: artist.id,
        name: artist.name,
        bio: artist.bio || artist.biography || '',
        followers: 0,
        mediaCount: Number(artist.mediaCount || artist.media_count || 0),
        albumCount: Number(artist.albumCount || artist.album_count || 0),
        status: artist.status || 'ACTIVE',
        image: resolveApiUrl(artist.avatarUrl || artist.avatar_url || artist.image_url || artist.imageUrl) || '/default_user_image.svg'
      })));
    } catch (err) {
      setError(err.message || 'Could not load artists');
    } finally {
      setLoading(false);
    }
  };

  const filtered = artists;

  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const paginatedArtists = filtered.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleDelete = async (id) => {
    if (confirm('Are you sure? This will remove the artist from the system.')) {
      try {
        await deleteAdminArtist(id);
        setArtists(artists.filter(a => a.id !== id));
      } catch (err) {
        notify(err.message || 'Delete artist failed', 'error');
      }
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    try {
      await updateAdminArtist(id, { status: newStatus });
      setArtists(artists.map(a => a.id === id ? { ...a, status: newStatus } : a));
    } catch (err) {
      notify(err.message || 'Update artist status failed', 'error');
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading artists...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">!</div>
        <h3 className="admin-empty-title">Artists load failed</h3>
        <p className="admin-empty-description">{error}</p>
        <button className="admin-btn admin-btn-primary" onClick={loadArtists}>Retry</button>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Artist Management</h1>
        <p className="admin-page-subtitle">Manage your music artists</p>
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
            placeholder="Search artists..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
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
          <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create Artist
        </button>
      </div>

      <div className="admin-filter-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        <input className="admin-form-input" type="number" min="0" placeholder="Min albums" value={minAlbumCount} onChange={(e) => setMinAlbumCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Max albums" value={maxAlbumCount} onChange={(e) => setMaxAlbumCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Min media" value={minMediaCount} onChange={(e) => setMinMediaCount(e.target.value)} />
        <input className="admin-form-input" type="number" min="0" placeholder="Max media" value={maxMediaCount} onChange={(e) => setMaxMediaCount(e.target.value)} />
        <select className="admin-form-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="name">Sort by Name</option>
          <option value="createdAt">Sort by Created</option>
          <option value="albumCount">Sort by Albums</option>
          <option value="mediaCount">Sort by Media</option>
        </select>
        <select className="admin-form-select" value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </div>

      {paginatedArtists.length > 0 ? (
        <>
          <div className="admin-table-wrapper">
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
                  <th style={{ width: '140px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {paginatedArtists.map((artist) => (
                  <tr key={artist.id}>
                    <td>
                      <img
                        src={artist.image}
                        alt={artist.name}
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
                    <td style={{ fontSize: '12px', color: 'var(--text-light)' }}>
                      {(artist.bio || '').substring(0, 30)}{artist.bio?.length > 30 ? '...' : ''}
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
                          <img src="/admin/admin-edit.svg" style={{width:'16px',height:'16px'}} />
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
            Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filtered.length)} of {filtered.length} artists
          </div>
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon"><img src="/admin/admin-artist.svg" alt="" width="36" height="36" /></div>
          <h3 className="admin-empty-title">No Artists Found</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No artists match your search.' : 'Start by creating your first artist.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => navigate('/admin/artists/new')}
          >
            <img src="/admin/admin-create.svg" className="admin-btn-icon" /> Create First Artist
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminArtistList;
