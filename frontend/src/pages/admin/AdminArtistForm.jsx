import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import '../../assets/css/admin.css';
import {
  createAdminArtist,
  getAdminArtist,
  updateAdminArtist,
  uploadArtistAsset
} from '../../services/adminApi';
/**
 * AdminArtistForm Component
 * Routes: /admin/artists/new, /admin/artists/:id/edit
 * Form tạo/sửa Artist
 */
function AdminArtistForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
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
  const [avatarFile, setAvatarFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [coverPreview, setCoverPreview] = useState('');

  useEffect(() => {
    async function loadArtist() {
      if (!isEdit) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const artist = await getAdminArtist(id);
        setFormData({
          name: artist.name || '',
          bio: artist.bio || artist.biography || '',
          status: artist.status || 'ACTIVE',
          avatarUrl: artist.avatarUrl || artist.image_url || '',
          coverUrl: artist.coverUrl || artist.cover_url || '',
        });
        setAvatarPreview(artist.avatarUrl || artist.image_url || '');
        setCoverPreview(artist.coverUrl || artist.cover_url || '');
      } catch (err) {
        notify(err.message || 'Load artist failed', 'error');
      } finally {
        setLoading(false);
      }
    }
    loadArtist();
  }, [id, isEdit]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    if (name === 'avatarUrl' && !avatarFile) setAvatarPreview(value);
    if (name === 'coverUrl' && !coverFile) setCoverPreview(value);
  };

  const handleImageChange = (assetType, file) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('Please select a JPEG, PNG, or WebP image', 'info');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    if (assetType === 'avatar') {
      if (avatarPreview?.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
      setAvatarFile(file);
      setAvatarPreview(previewUrl);
    } else {
      if (coverPreview?.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
      setCoverFile(file);
      setCoverPreview(previewUrl);
    }
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      notify('Please enter artist name', 'info');
      return;
    }
    
    setSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        bio: formData.bio || null,
        status: formData.status,
        avatarUrl: avatarFile ? null : formData.avatarUrl || null,
        coverUrl: coverFile ? null : formData.coverUrl || null
      };
      const artist = isEdit
        ? await updateAdminArtist(id, payload)
        : await createAdminArtist(payload);
      const artistId = artist?.id || id;
      if ((avatarFile || coverFile) && !artistId) {
        throw new Error('Artist was saved but the response did not include a valid id for image upload');
      }
      if (avatarFile) await uploadArtistAsset(artistId, 'avatar', avatarFile);
      if (coverFile) await uploadArtistAsset(artistId, 'cover', coverFile);
      notify(`Artist ${isEdit ? 'updated' : 'created'} successfully!`, 'success');
      navigate('/admin/artists');
    } catch (err) {
      notify(err.message || `Artist ${isEdit ? 'update' : 'create'} failed`, 'error');
    } finally {
      setSaving(false);
    }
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
            <label className="admin-form-label">Avatar Image</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="admin-form-input"
              onChange={(e) => handleImageChange('avatar', e.target.files?.[0])}
            />
            <div style={{ fontSize: '12px', color: 'var(--text-light)', marginTop: '8px' }}>
              Upload a local image, or leave it empty and use an external URL below.
            </div>
            <input
              type="url"
              name="avatarUrl"
              className="admin-form-input"
              placeholder="Optional fallback URL: https://example.com/avatar.jpg"
              value={formData.avatarUrl}
              onChange={handleInputChange}
              style={{ marginTop: '10px' }}
            />
            {avatarPreview && (
              <img
                src={avatarPreview}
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
            <label className="admin-form-label">Cover Image</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="admin-form-input"
              onChange={(e) => handleImageChange('cover', e.target.files?.[0])}
            />
            <div style={{ fontSize: '12px', color: 'var(--text-light)', marginTop: '8px' }}>
              Upload a local cover image, or leave it empty and use an external URL below.
            </div>
            <input
              type="url"
              name="coverUrl"
              className="admin-form-input"
              placeholder="Optional fallback URL: https://example.com/cover.jpg"
              value={formData.coverUrl}
              onChange={handleInputChange}
              style={{ marginTop: '10px' }}
            />
            {coverPreview && (
              <img
                src={coverPreview}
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
