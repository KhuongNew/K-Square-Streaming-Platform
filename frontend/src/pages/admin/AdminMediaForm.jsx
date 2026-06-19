import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
/**
 * AdminMediaForm Component
 * Routes: /admin/media/new, /admin/media/:id/edit
 * Form tạo/sửa Media với các fields:
 * - Title, Description
 * - Media Type, Genre
 * - Status, Release Date
 * - Duration, Cover URL
 * - Access Level
 */
const USE_MOCK = true;

const MOCK_GENRES = [
  'Pop', 'Rock', 'Hip Hop', 'Electronic', 'Jazz', 'Classical',
  'Country', 'R&B', 'Indie', 'Alternative', 'Synthwave', 'Ambient'
];

const MOCK_ARTISTS = [
  { id: '1', name: 'Luna Wave' },
  { id: '2', name: 'Sunset Boulevard' },
  { id: '3', name: 'Midnight Riders' },
  { id: '4', name: 'The Noise Division' },
  { id: '5', name: 'Astral Drift' },
];

const MOCK_ALBUMS = [
  { id: '1', title: 'Synthwave Dreams' },
  { id: '2', title: 'Sunset Paradise' },
  { id: '3', title: 'Neon City' },
];

function AdminMediaForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    mediaType: 'AUDIO',
    genre: '',
    status: 'DRAFT',
    releaseDate: new Date().toISOString().split('T')[0],
    duration: '',
    coverUrl: '',
    accessLevel: 'FREE',
    primaryArtist: '',
    featuredArtists: [],
    albumId: '',
  });

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit && USE_MOCK) {
      // Simulate loading existing media
      const timer = setTimeout(() => {
        setFormData({
          title: 'Neon Dreams',
          description: 'A beautiful synthwave track with neon vibes',
          mediaType: 'AUDIO',
          genre: 'Synthwave',
          status: 'DRAFT',
          releaseDate: '2025-06-19',
          duration: '03:42',
          coverUrl: 'https://picsum.photos/200/200?random=1',
          accessLevel: 'PREMIUM',
          primaryArtist: '1',
          featuredArtists: [],
          albumId: '1',
        });
        setLoading(false);
      }, 500);
      return () => clearTimeout(timer);
    }
    setLoading(false);
  }, [id]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSave = async () => {
    if (!formData.title.trim()) {
      alert('Please enter a title');
      return;
    }
    
    setSaving(true);
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    alert(`Media ${isEdit ? 'updated' : 'created'} successfully!`);
    navigate('/admin/media');
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading media...</p>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">{isEdit ? 'Edit' : 'Create'} Media</h1>
        <p className="admin-page-subtitle">
          {isEdit ? 'Update media information' : 'Add a new media to your library'}
        </p>
      </div>

      {/* Form */}
      <div className="admin-form">
        {/* Basic Information */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Basic Information</h3>
          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label">Title *</label>
              <input
                type="text"
                name="title"
                className="admin-form-input"
                placeholder="Enter song title..."
                value={formData.title}
                onChange={handleInputChange}
              />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Genre</label>
              <select
                name="genre"
                className="admin-form-select"
                value={formData.genre}
                onChange={handleInputChange}
              >
                <option value="">Select genre...</option>
                {MOCK_GENRES.map(g => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Description */}
        <div className="admin-form-group">
          <label className="admin-form-label">Description <span className="admin-form-label-optional">(optional)</span></label>
          <textarea
            name="description"
            className="admin-form-textarea"
            placeholder="Enter media description..."
            value={formData.description}
            onChange={handleInputChange}
          />
        </div>

        {/* Media Details */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Media Details</h3>
          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label">Media Type</label>
              <select
                name="mediaType"
                className="admin-form-select"
                value={formData.mediaType}
                onChange={handleInputChange}
              >
                <option value="AUDIO">Audio</option>
                <option value="VIDEO">Video</option>
              </select>
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Duration</label>
              <input
                type="text"
                name="duration"
                className="admin-form-input"
                placeholder="MM:SS (e.g., 3:42)"
                value={formData.duration}
                onChange={handleInputChange}
              />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Release Date</label>
              <input
                type="date"
                name="releaseDate"
                className="admin-form-input"
                value={formData.releaseDate}
                onChange={handleInputChange}
              />
            </div>
          </div>
        </div>

        {/* Cover & URLs */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Cover & URLs</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">Cover Image URL</label>
            <input
              type="url"
              name="coverUrl"
              className="admin-form-input"
              placeholder="https://example.com/cover.jpg"
              value={formData.coverUrl}
              onChange={handleInputChange}
            />
            {formData.coverUrl && (
              <img
                src={formData.coverUrl}
                alt="Cover Preview"
                style={{
                  width: '120px',
                  height: '120px',
                  borderRadius: '8px',
                  objectFit: 'cover',
                  marginTop: '12px',
                }}
              />
            )}
          </div>
        </div>

        {/* Artist & Album */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Artist & Album</h3>
          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label">Primary Artist</label>
              <select
                name="primaryArtist"
                className="admin-form-select"
                value={formData.primaryArtist}
                onChange={handleInputChange}
              >
                <option value="">Select artist...</option>
                {MOCK_ARTISTS.map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Album</label>
              <select
                name="albumId"
                className="admin-form-select"
                value={formData.albumId}
                onChange={handleInputChange}
              >
                <option value="">Select album...</option>
                {MOCK_ALBUMS.map(a => (
                  <option key={a.id} value={a.id}>{a.title}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Status & Access */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Status & Access Control</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">Status</label>
            <div className="admin-toggle-group">
              <button
                type="button"
                className={`admin-toggle-btn ${formData.status === 'DRAFT' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, status: 'DRAFT' }))}
              >
                Draft
              </button>
              <button
                type="button"
                className={`admin-toggle-btn ${formData.status === 'PROCESSING' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, status: 'PROCESSING' }))}
              >
                Processing
              </button>
              <button
                type="button"
                className={`admin-toggle-btn ${formData.status === 'ACTIVE' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, status: 'ACTIVE' }))}
              >
                Active
              </button>
              <button
                type="button"
                className={`admin-toggle-btn ${formData.status === 'DISABLED' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, status: 'DISABLED' }))}
              >
                Disabled
              </button>
            </div>
          </div>

          <div className="admin-form-group">
            <label className="admin-form-label">Access Level</label>
            <div className="admin-toggle-group">
              <button
                type="button"
                className={`admin-toggle-btn ${formData.accessLevel === 'FREE' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, accessLevel: 'FREE' }))}
              >
                Free
              </button>
              <button
                type="button"
                className={`admin-toggle-btn ${formData.accessLevel === 'PREMIUM' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, accessLevel: 'PREMIUM' }))}
              >
                Premium
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Form Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'flex-end',
      }}>
        <button
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/media')}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          className="admin-btn admin-btn-primary"
          onClick={() => setFormData(prev => ({ ...prev, status: 'DRAFT' }))}
          disabled={saving}
        >
          Save Draft
        </button>
        <button
          className="admin-btn admin-btn-primary"
          onClick={handleSave}
          disabled={saving}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {saving && <div className="admin-loading-spinner" style={{ width: '14px', height: '14px' }} />}
          {isEdit ? 'Update Media' : 'Create Media'}
        </button>
      </div>
    </div>
  );
}

export default AdminMediaForm;
