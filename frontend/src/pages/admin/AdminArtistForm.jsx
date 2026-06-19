import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
/**
 * AdminArtistForm Component
 * Routes: /admin/artists/new, /admin/artists/:id/edit
 * Form tạo/sửa Artist
 */
const USE_MOCK = true;

function AdminArtistForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    name: '',
    bio: '',
    status: 'ACTIVE',
    avatarUrl: '',
    coverUrl: '',
  });

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit && USE_MOCK) {
      const timer = setTimeout(() => {
        setFormData({
          name: 'Luna Wave',
          bio: 'Award-winning electronic music producer and performer',
          status: 'ACTIVE',
          avatarUrl: 'https://picsum.photos/150/150?random=10',
          coverUrl: 'https://picsum.photos/400/200?random=11',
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
    if (!formData.name.trim()) {
      alert('Please enter artist name');
      return;
    }
    
    setSaving(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    alert(`Artist ${isEdit ? 'updated' : 'created'} successfully!`);
    navigate('/admin/artists');
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading artist...</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">{isEdit ? 'Edit' : 'Create'} Artist</h1>
        <p className="admin-page-subtitle">
          {isEdit ? 'Update artist information' : 'Add a new artist to your platform'}
        </p>
      </div>

      <div className="admin-form">
        {/* Basic Info */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Basic Information</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">Artist Name *</label>
            <input
              type="text"
              name="name"
              className="admin-form-input"
              placeholder="Enter artist name..."
              value={formData.name}
              onChange={handleInputChange}
            />
          </div>
        </div>

        {/* Bio */}
        <div className="admin-form-group">
          <label className="admin-form-label">Biography <span className="admin-form-label-optional">(optional)</span></label>
          <textarea
            name="bio"
            className="admin-form-textarea"
            placeholder="Enter artist bio..."
            value={formData.bio}
            onChange={handleInputChange}
          />
        </div>

        {/* Images */}
        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Images</h3>
          
          <div className="admin-form-group">
            <label className="admin-form-label">Avatar URL</label>
            <input
              type="url"
              name="avatarUrl"
              className="admin-form-input"
              placeholder="https://example.com/avatar.jpg"
              value={formData.avatarUrl}
              onChange={handleInputChange}
            />
            {formData.avatarUrl && (
              <img
                src={formData.avatarUrl}
                alt="Avatar Preview"
                style={{
                  width: '100px',
                  height: '100px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  marginTop: '12px',
                }}
              />
            )}
          </div>

          <div className="admin-form-group">
            <label className="admin-form-label">Cover URL</label>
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
                  width: '100%',
                  maxWidth: '300px',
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
          onClick={() => navigate('/admin/artists')}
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
          {isEdit ? 'Update Artist' : 'Create Artist'}
        </button>
      </div>
    </div>
  );
}

export default AdminArtistForm;
