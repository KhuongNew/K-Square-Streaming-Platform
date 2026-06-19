import { useState } from 'react';

// Mock data giống hệt trong ảnh thiết kế
const mockMediaData = [
  { id: 1, title: 'Neon Dreams', time: '03:42', artist: 'Luna Wave', genre: 'Synthwave', mode: 'Premium', cover: 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&w=100&q=80' },
  { id: 2, title: 'Golden Hour', time: '04:18', artist: 'Sunset Boulevard', genre: 'Pop', mode: 'Free', cover: 'https://images.unsplash.com/photo-1557672172-298e090bd0f1?auto=format&fit=crop&w=100&q=80' },
  { id: 3, title: 'Fading Echoes', time: '03:59', artist: 'Midnight Riders', genre: 'Alternative Rock', mode: 'Premium', cover: 'https://images.unsplash.com/photo-1493225457124-a1a2a5f5f9af?auto=format&fit=crop&w=100&q=80' },
  { id: 4, title: 'Lost in the Static', time: '04:05', artist: 'The Noise Division', genre: 'Electronic', mode: 'Free', cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=100&q=80' },
  { id: 5, title: 'Infinite Skies', time: '05:21', artist: 'Astral Drift', genre: 'Ambient', mode: 'Premium', cover: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=100&q=80' },
  { id: 6, title: 'Broken Mirrors', time: '03:47', artist: 'Glass Hearts', genre: 'Indie Pop', mode: 'Free', cover: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?auto=format&fit=crop&w=100&q=80' },
];

function MediaManage() {
  const [activeTab, setActiveTab] = useState('active');

  return (
    <div className="media-manage-page">
      <div className="page-header">
        <h1>Media Management</h1>
        <p>Manage and organize your music library</p>
      </div>

      {/* Toolbar: Tabs & Search */}
      <div className="table-toolbar">
        <div className="status-tabs">
          <button className={`tab-btn ${activeTab === 'draft' ? 'active' : ''}`} onClick={() => setActiveTab('draft')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            Draft <span className="badge">23</span>
          </button>
          <button className={`tab-btn ${activeTab === 'public' ? 'active' : ''}`} onClick={() => setActiveTab('public')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            Public <span className="badge">68</span>
          </button>
          <button className={`tab-btn ${activeTab === 'active' ? 'active' : ''}`} onClick={() => setActiveTab('active')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            Active <span className="badge highlight">142</span>
          </button>
        </div>

        <div className="toolbar-actions">
          <div className="search-box">
            <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input type="text" placeholder="Search songs, artists, genres..." />
          </div>
          <button className="filter-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
            Filters
          </button>
        </div>
      </div>

      {/* Data Table */}
      <div className="table-container">
        <table className="media-table">
          <thead>
            <tr>
              <th>SONG TITLE</th>
              <th>ARTIST <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg></th>
              <th>GENRE <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg></th>
              <th>ACCESS MODE <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg></th>
              <th className="text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {mockMediaData.map((item) => (
              <tr key={item.id}>
                <td>
                  <div className="song-cell">
                    <img src={item.cover} alt="cover" className="song-thumb" />
                    <div className="song-info">
                      <span className="song-title">{item.title}</span>
                      <span className="song-time">{item.time}</span>
                    </div>
                  </div>
                </td>
                <td className="artist-cell">{item.artist}</td>
                <td className="genre-cell">{item.genre}</td>
                <td>
                  <span className={`access-badge ${item.mode.toLowerCase()}`}>
                    {item.mode === 'Premium' ? (
                       <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                    ) : (
                       <svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
                    )}
                    {item.mode}
                  </span>
                </td>
                <td className="actions-cell">
                  <button className="action-btn edit" title="Edit">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  </button>
                  <button className="action-btn delete" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                  <button className="action-btn key" title="Permissions">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pagination */}
        <div className="table-footer">
          <span className="showing-text">Showing 1 to 6 of 142 results</span>
          <div className="pagination">
            <button className="page-btn"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg></button>
            <button className="page-btn active">1</button>
            <button className="page-btn">2</button>
            <button className="page-btn">3</button>
            <span className="page-dots">...</span>
            <button className="page-btn">24</button>
            <button className="page-btn"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg></button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MediaManage;