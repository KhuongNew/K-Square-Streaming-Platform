import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';

/**
 * AdminAlbumForm Component
 * Routes: /admin/albums/new, /admin/albums/:id/edit
 * Form tạo/sửa Album
 */
const USE_MOCK = true;

const MOCK_ALBUM_TYPES = ['Studio Album', 'EP', 'Compilation', 'Live Album', 'Remix Album'];
const MOCK_ARTISTS = [
  { id: '1', name: 'Luna Wave' },
  { id: '2', name: 'Sunset Boulevard' },
  { id: '3', name: 'Midnight Riders' },
];

function AdminAlbumForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    albumType: 'Studio Album',
    releaseDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    coverUrl: '',
    primaryArtist: '',
  });

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit && USE_MOCK) {
      const timer = setTimeout(() => {
        setFormData({
          title: 'Synthwave Dreams',
          description: 'An electronic album showcasing modern synthwave music',
          albumType: 'Studio Album',
          releaseDate: '2025-03-15',
          status: 'ACTIVE',
          coverUrl: 'https://picsum.photos/200/200?random=20',
          primaryArtist: '1',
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
      alert('Please enter album title');
      return;
    }
    
    setSaving(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    alert(`Album ${isEdit ? 'updated' : 'created'} successfully!`);
    navigate('/admin/albums');
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading album...</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">{isEdit ? 'Edit' : 'Create'} Album</h1>
        <p className="admin-page-subtitle">
          {isEdit ? 'Update album information' : 'Create a new album'}
        </p>
      </div>

      <div className="admin-form">
        {/* Basic Info */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Basic Information</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">Album Title *</label>
            <input
              type="text"
              name="title"
              className="admin-form-input"
              placeholder="Enter album title..."
              value={formData.title}
              onChange={handleInputChange}
            />
          </div>
        </div>

        {/* Description */}
        <div className="admin-form-group">
          <label className="admin-form-label">Description <span className="admin-form-label-optional">(optional)</span></label>
          <textarea
            name="description"
            className="admin-form-textarea"
            placeholder="Enter album description..."
            value={formData.description}
            onChange={handleInputChange}
          />
        </div>

        {/* Album Details */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Album Details</h3>
          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label">Album Type</label>
              <select
                name="albumType"
                className="admin-form-select"
                value={formData.albumType}
                onChange={handleInputChange}
              >
                {MOCK_ALBUM_TYPES.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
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
          </div>
        </div>

        {/* Cover */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Cover Art</h3>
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
                  width: '150px',
                  height: '150px',
                  borderRadius: '8px',
                  objectFit: 'cover',
                  marginTop: '12px',
                }}
              />
            )}
          </div>
        </div>

        {/* Status */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Status</h3>
          <div className="admin-toggle-group">
            <button
              type="button"
              className={`admin-toggle-btn ${formData.status === 'ACTIVE' ? 'active' : ''}`}
              onClick={() => setFormData(prev => ({ ...prev, status: 'ACTIVE' }))}
            >
              Active
            </button>
            <button
              type="button"
              className={`admin-toggle-btn ${formData.status === 'INACTIVE' ? 'active' : ''}`}
              onClick={() => setFormData(prev => ({ ...prev, status: 'INACTIVE' }))}
            >
              Inactive
            </button>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'flex-end',
      }}>
        <button
          className="admin-btn admin-btn-secondary"
          onClick={() => navigate('/admin/albums')}
          disabled={saving}
        >
          Cancel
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
          {isEdit ? 'Update Album' : 'Create Album'}
        </button>
      </div>
    </div>
  );
}

export default AdminAlbumForm;
