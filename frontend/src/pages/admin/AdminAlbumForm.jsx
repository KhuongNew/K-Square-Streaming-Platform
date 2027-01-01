import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminDatePicker from '../../components/admin/AdminDatePicker';
import AdminSearchableSelect from '../../components/admin/AdminSearchableSelect';
import '../../assets/css/admin.css';
import {
  createAdminAlbum,
  getAdminAlbum,
  listAdminArtists,
  uploadAlbumCover,
  unwrapItems,
  updateAdminAlbum
} from '../../services/adminApi';

/**
 * AdminAlbumForm Component
 * Routes: /admin/albums/new, /admin/albums/:id/edit
 * Form tạo/sửa Album
 */
const ALBUM_TYPES = ['SINGLE', 'EP', 'ALBUM', 'COMPILATION'];

function AdminAlbumForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    albumType: 'ALBUM',
    releaseDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    coverUrl: '',
    primaryArtist: '',
  });

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [artists, setArtists] = useState([]);
  const [coverFile, setCoverFile] = useState(null);

  useEffect(() => {
    async function loadForm() {
      setLoading(true);
      try {
        const artistResult = await listAdminArtists({ limit: 2000, offset: 0 }).catch(() => ({ items: [] }));
        setArtists(unwrapItems(artistResult));
        if (!isEdit) return;
        const album = await getAdminAlbum(id);
        setFormData({
          title: album.title || '',
          description: album.description || '',
          albumType: album.albumType || album.album_type || 'ALBUM',
          releaseDate: album.releaseDate ? String(album.releaseDate).slice(0, 10) : album.release_date ? String(album.release_date).slice(0, 10) : '',
          status: album.status || 'ACTIVE',
          coverUrl: album.coverUrl || album.cover_url || '',
          primaryArtist: album.primary_artist_id ? String(album.primary_artist_id) : album.artists?.[0]?.id ? String(album.artists[0].id) : '',
        });
      } catch (err) {
        notify(err.message || 'Load album failed', 'error');
      } finally {
        setLoading(false);
      }
    }
    loadForm();
  }, [id, isEdit]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSave = async () => {
    if (!formData.title.trim()) {
      notify('Please enter album title', 'info');
      return;
    }
    
    setSaving(true);
    try {
      const payload = {
        title: formData.title.trim(),
        description: formData.description || null,
        albumType: formData.albumType,
        releaseDate: formData.releaseDate || null,
        status: formData.status,
        coverUrl: formData.coverUrl || null,
        artistIds: formData.primaryArtist ? [Number(formData.primaryArtist)] : []
      };
      const savedAlbum = isEdit
        ? await updateAdminAlbum(id, payload)
        : await createAdminAlbum(payload);
      const albumId = savedAlbum?.id || id;
      if (coverFile && albumId) {
        await uploadAlbumCover(albumId, coverFile);
      }
      notify(`Album ${isEdit ? 'updated' : 'created'} successfully!`, 'success');
      navigate('/admin/albums');
    } catch (err) {
      notify(err.message || `Album ${isEdit ? 'update' : 'create'} failed`, 'error');
    } finally {
      setSaving(false);
    }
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
                {ALBUM_TYPES.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>
            <AdminDatePicker
              label="Release Date"
              name="releaseDate"
              value={formData.releaseDate}
              onChange={handleInputChange}
            />
            <AdminSearchableSelect
              label="Primary Artist"
              value={formData.primaryArtist}
              options={artists.map((artist) => ({ value: artist.id, label: artist.name }))}
              placeholder="Search artist..."
              onChange={(value) => setFormData((prev) => ({ ...prev, primaryArtist: value }))}
            />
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
            <label className="admin-form-label" style={{ marginTop: '16px' }}>Upload Cover Image</label>
            <input
              type="file"
              accept="image/*"
              className="admin-form-input"
              onChange={(event) => setCoverFile(event.target.files?.[0] || null)}
            />
            {(coverFile || formData.coverUrl) && (
              <img
                src={coverFile ? URL.createObjectURL(coverFile) : formData.coverUrl}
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
