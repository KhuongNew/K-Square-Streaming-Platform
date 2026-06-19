import { useEffect, useState } from 'react';
import '../../assets/css/admin.css';

/**
 * AdminAILyrics Component
 * Route: /admin/ai-lyrics
 * Giám sát công việc tạo lyrics bằng AI
 * - Bảng hiển thị danh sách jobs
 * - Status: Queued, Processing, Completed, Failed
 * - Progress bar cho jobs đang xử lý
 * - Download buttons cho artifacts khi hoàn thành
 * - Retry button khi thất bại
 */
const USE_MOCK = true;

const MOCK_JOBS = [
  {
    id: 'JOB-45821',
    jobHash: '8f3c2a1d',
    title: 'Golden Hour',
    artist: 'Sunset Boulevard',
    mediaId: 'MEDIA-98231',
    status: 'QUEUED',
    progress: 0,
    createdAt: 'May 24, 2025 10:21 AM',
    image: 'https://picsum.photos/50/50?random=1',
    engine: 'Whisper AI',
    engineVersion: 'Large-v3',
  },
  {
    id: 'JOB-45822',
    jobHash: '7a9d3b2e',
    title: 'Neon Dreams',
    artist: 'Luna Wave',
    mediaId: 'MEDIA-98232',
    status: 'PROCESSING',
    progress: 45,
    createdAt: 'May 24, 2025 10:24 AM',
    image: 'https://picsum.photos/50/50?random=2',
    engine: 'Whisper AI',
    engineVersion: 'Large-v3',
    currentStage: 'Audio Processing',
  },
  {
    id: 'JOB-45823',
    jobHash: '5d7f9c8a',
    title: 'Lost in the Static',
    artist: 'The Noise Division',
    mediaId: 'MEDIA-98233',
    status: 'COMPLETED',
    progress: 100,
    createdAt: 'May 24, 2025 10:28 AM',
    image: 'https://picsum.photos/50/50?random=3',
    engine: 'Whisper AI',
    engineVersion: 'Large-v3',
    artifacts: ['srt', 'lrc', 'vtt', 'json'],
  },
  {
    id: 'JOB-45824',
    jobHash: '3c1e6b7f',
    title: 'Fading Echoes',
    artist: 'Midnight Riders',
    mediaId: 'MEDIA-98234',
    status: 'FAILED',
    progress: 0,
    createdAt: 'May 24, 2025 10:30 AM',
    image: 'https://picsum.photos/50/50?random=4',
    engine: 'Whisper AI',
    engineVersion: 'Large-v3',
    errorReason: 'Low audio quality',
  },
];

function AdminAILyrics() {
  const [jobs, setJobs] = useState([]);
  const [filteredJobs, setFilteredJobs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const itemsPerPage = 10;

  useEffect(() => {
    // Simulate loading
    const timer = setTimeout(() => {
      if (USE_MOCK) {
        setJobs(MOCK_JOBS);
      }
      setLoading(false);
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  // Auto-refresh processing jobs every 3 seconds (simulation)
  useEffect(() => {
    const interval = setInterval(() => {
      setJobs(prevJobs =>
        prevJobs.map(job => {
          if (job.status === 'PROCESSING' && job.progress < 100) {
            const newProgress = Math.min(job.progress + Math.random() * 15, 99);
            return { ...job, progress: Math.round(newProgress) };
          }
          return job;
        })
      );
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    // Filter jobs based on search term
    let filtered = jobs;
    if (searchTerm) {
      filtered = jobs.filter(j =>
        j.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        j.mediaId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        j.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        j.artist.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    setFilteredJobs(filtered);
    setCurrentPage(1);
  }, [jobs, searchTerm]);

  // Pagination
  const totalPages = Math.ceil(filteredJobs.length / itemsPerPage);
  const paginatedJobs = filteredJobs.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleRetry = (jobId) => {
    alert(`Retrying job ${jobId}...`);
    setJobs(jobs.map(j => j.id === jobId ? { ...j, status: 'QUEUED', progress: 0 } : j));
  };

  const handleDownload = (format) => {
    alert(`Downloading ${format.toUpperCase()} file...`);
  };

  const getStatusBadge = (status) => {
    const statusMap = {
      QUEUED: { label: 'Queued', icon: '⏳' },
      PROCESSING: { label: 'Processing', icon: '⚙️' },
      COMPLETED: { label: 'Completed', icon: '✅' },
      FAILED: { label: 'Failed', icon: '❌' },
    };
    return statusMap[status] || { label: status, icon: '?' };
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading AI jobs...</p>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">AI Lyrics Job Monitor</h1>
        <p className="admin-page-subtitle">Track and manage automatic lyrics generation jobs</p>
      </div>

      {/* Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        marginBottom: '24px',
        alignItems: 'center',
        flexWrap: 'wrap',
      }}>
        <button 
          className="admin-btn admin-btn-primary"
          onClick={() => alert('Navigate to create new job')}
        >
          <span>➕</span> Request Auto-Lyrics Generation
        </button>
        <div className="admin-search-bar" style={{ flex: 1, minWidth: '250px' }}>
          <svg className="admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <circle cx="11" cy="11" r="8"></circle>
            <path d="m21 21-4.35-4.35"></path>
          </svg>
          <input
            type="text"
            placeholder="Search by Media ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* Table */}
      {paginatedJobs.length > 0 ? (
        <>
          <div className="admin-table-wrapper">
            <table className="admin-table" style={{ fontSize: '12px' }}>
              <thead>
                <tr>
                  <th style={{ width: '90px' }}>JOB ID</th>
                  <th style={{ width: '140px' }}>MEDIA INFO</th>
                  <th style={{ width: '100px' }}>MEDIA ID</th>
                  <th style={{ width: '100px' }}>AI ENGINE</th>
                  <th style={{ width: '80px' }}>STATUS</th>
                  <th style={{ width: '120px' }}>PROGRESS</th>
                  <th style={{ width: '140px' }}>CREATED AT</th>
                  <th style={{ width: '160px' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {paginatedJobs.map((job) => {
                  const statusInfo = getStatusBadge(job.status);
                  return (
                    <tr key={job.id}>
                      <td>
                        <div style={{ fontWeight: '600' }}>{job.id}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-light)' }}>{job.jobHash}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <img
                            src={job.image}
                            alt={job.title}
                            style={{
                              width: '40px',
                              height: '40px',
                              borderRadius: '4px',
                              objectFit: 'cover',
                            }}
                          />
                          <div>
                            <div style={{ fontWeight: '600', fontSize: '12px' }}>{job.title}</div>
                            <div style={{ fontSize: '11px', color: 'var(--text-light)' }}>{job.artist}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: '12px' }}>{job.mediaId}</div>
                        <button
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--primary-pink)',
                            cursor: 'pointer',
                            fontSize: '11px',
                            padding: 0,
                            marginTop: '2px',
                          }}
                          title="Copy"
                        >
                          📋
                        </button>
                      </td>
                      <td>
                        <div style={{ fontSize: '12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span>⚡</span> {job.engine}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-light)' }}>{job.engineVersion}</div>
                        </div>
                      </td>
                      <td>
                        <span className={`admin-badge admin-badge--${job.status.toLowerCase()}`}>
                          {statusInfo.icon} {statusInfo.label}
                        </span>
                      </td>
                      <td>
                        {job.status === 'PROCESSING' ? (
                          <div>
                            <div className="admin-progress" style={{ marginBottom: '4px' }}>
                              <div
                                className="admin-progress-bar"
                                style={{ width: `${job.progress}%` }}
                              />
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--text-light)' }}>
                              {job.progress}% Completed
                            </div>
                            {job.currentStage && (
                              <div style={{ fontSize: '11px', color: 'var(--text-light)', marginTop: '2px' }}>
                                {job.currentStage}
                              </div>
                            )}
                          </div>
                        ) : job.status === 'COMPLETED' ? (
                          <div style={{ fontSize: '11px', color: '#10b981' }}>
                            100% ✓
                          </div>
                        ) : (
                          <div style={{ fontSize: '11px', color: 'var(--text-light)' }}>—</div>
                        )}
                      </td>
                      <td style={{ fontSize: '11px', color: 'var(--text-light)' }}>
                        {job.createdAt}
                      </td>
                      <td>
                        <div style={{
                          display: 'flex',
                          gap: '6px',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                        }}>
                          {job.status === 'COMPLETED' && job.artifacts && (
                            <>
                              {job.artifacts.map(format => (
                                <button
                                  key={format}
                                  className="admin-btn admin-btn-success"
                                  style={{ padding: '4px 10px', fontSize: '11px' }}
                                  onClick={() => handleDownload(format)}
                                >
                                  {format.toUpperCase()} ↓
                                </button>
                              ))}
                            </>
                          )}
                          {job.status === 'FAILED' && (
                            <>
                              <div style={{ fontSize: '11px', color: '#ef4444' }}>
                                {job.errorReason}
                              </div>
                              <button
                                className="admin-btn admin-btn-danger"
                                style={{ padding: '4px 10px', fontSize: '11px' }}
                                onClick={() => handleRetry(job.id)}
                              >
                                🔄 Retry
                              </button>
                            </>
                          )}
                          {job.status === 'PROCESSING' && (
                            <button
                              className="admin-btn admin-btn-secondary"
                              style={{ padding: '4px 10px', fontSize: '11px' }}
                              onClick={() => alert('Refreshing job status...')}
                            >
                              🔄 Refresh
                            </button>
                          )}
                          <button
                            className="admin-btn admin-btn-secondary"
                            style={{ padding: '4px 10px', fontSize: '11px' }}
                            onClick={() => setSelectedJobId(selectedJobId === job.id ? null : job.id)}
                          >
                            ⋮
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
            Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredJobs.length)} of {filteredJobs.length} results
          </div>
        </>
      ) : (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">✨</div>
          <h3 className="admin-empty-title">No AI Jobs Yet</h3>
          <p className="admin-empty-description">
            {searchTerm ? 'No jobs match your search.' : 'No AI lyrics generation jobs found.'}
          </p>
          <button 
            className="admin-btn admin-btn-primary"
            onClick={() => alert('Navigate to create new job')}
          >
            <span>➕</span> Request First Job
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminAILyrics;
