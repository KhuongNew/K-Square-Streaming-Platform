import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../assets/css/admin.css';
import { createAdminMedia, listAdminArtists, slugify, unwrapItems } from '../../services/adminApi';
import { uploadMediaFile } from '../../services/mediaFileApi';
/**
 * AdminUploadMedia Component
 * Route: /admin/upload
 * Trang tải lên media với drag & drop
 * - Upload audio/video files
 * - Nhập metadata
 * - Chọn artist, genre
 * - Đặt access level và visibility
 */
function AdminUploadMedia() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState(null);
  const [uploadedFile, setUploadedFile] = useState(null);
  const [artists, setArtists] = useState([]);

  const [formData, setFormData] = useState({
    title: '',
    artist: '',
    genre: '',
    accessLevel: 'FREE',
    visibility: 'PUBLIC',
  });

  const supportedAudio = ['mp3', 'wav'];

  useEffect(() => {
    listAdminArtists({ limit: 2000, offset: 0 })
      .then((result) => setArtists(unwrapItems(result)))
      .catch(() => setArtists([]));
  }, []);

  const validateFile = (file) => {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!supportedAudio.includes(ext)) {
      setError(`Invalid file format. Please upload .mp3 or .wav`);
      return false;
    }
    setError(null);
    return true;
  };

  const handleFileSelect = (file) => {
    if (validateFile(file)) {
      setUploadedFile(file);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.15)';
  };

  const handleDragLeave = (e) => {
    e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.05)';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.currentTarget.style.backgroundColor = 'rgba(238, 16, 176, 0.05)';
    
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      handleFileSelect(files[0]);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleUpload = async () => {
    if (!formData.title.trim()) {
      alert('Please enter a title');
      return;
    }

    setIsUploading(true);
    setError(null);
    try {
      if (!uploadedFile) {
        throw new Error('Please choose an audio file');
      }
      const media = await createAdminMedia({
        title: formData.title.trim(),
        slug: slugify(formData.title, 'media'),
        description: null,
        mediaType: 'AUDIO',
        status: 'DRAFT',
        visibility: formData.visibility,
        accessTier: formData.accessLevel,
        artistIds: formData.artist ? [Number(formData.artist)] : []
      });
      await uploadMediaFile(media.id, { file: uploadedFile, fileType: 'AUDIO' });
      alert('Media uploaded successfully!');
      navigate(`/admin/media/${media.id}/edit`);
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">Upload New Media</h1>
        <p className="admin-page-subtitle">Upload audio files and add metadata</p>
      </div>

      {/* Upload Area */}
      <div
        className="admin-upload-area"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        <div className="admin-upload-icon">☁️</div>
        <div className="admin-upload-title">Drag & Drop your files here</div>
        <div className="admin-upload-description">
          Supports audio (.mp3, .wav)
        </div>
        <button 
          type="button"
          className="admin-btn admin-btn-secondary"
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          <span>📁</span> Browse Files
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="admin-upload-input"
          accept=".mp3,.wav"
          onChange={(e) => {
            if (e.target.files?.[0]) {
              handleFileSelect(e.target.files[0]);
            }
          }}
        />
      </div>

      {/* Upload Progress */}
      {isUploading && (
        <div style={{ marginTop: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: '600' }}>Uploading...</span>
            <span style={{ fontSize: '13px', color: 'var(--primary-pink)' }}>{uploadProgress}%</span>
          </div>
          <div className="admin-progress">
            <div
              className="admin-progress-bar"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div style={{
          marginTop: '16px',
          padding: '12px 16px',
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: '6px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          color: '#ef4444',
          fontSize: '13px',
        }}>
          <span>⚠️ {error}</span>
          <button
            style={{
              background: 'none',
              border: 'none',
              color: '#ef4444',
              cursor: 'pointer',
              fontSize: '16px',
            }}
            onClick={() => setError(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* Metadata Form */}
      {uploadedFile && (
        <div className="admin-form" style={{ marginTop: '24px' }}>
          <h3 className="admin-form-group-title">Metadata</h3>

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
              <label className="admin-form-label">Artist</label>
              <select
                name="artist"
                className="admin-form-select"
                value={formData.artist}
                onChange={handleInputChange}
              >
                <option value="">Select artist...</option>
                {artists.map((artist) => (
                  <option key={artist.id} value={artist.id}>{artist.name}</option>
                ))}
              </select>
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
                <option value="Pop">Pop</option>
                <option value="Rock">Rock</option>
                <option value="Synthwave">Synthwave</option>
                <option value="Electronic">Electronic</option>
              </select>
            </div>
          </div>

          {/* Access Control */}
          <div style={{ marginTop: '24px' }}>
            <h3 className="admin-form-group-title">Access Control</h3>
            <div className="admin-form-group-buttons">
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

          {/* Visibility */}
          <div style={{ marginTop: '24px' }}>
            <h3 className="admin-form-group-title">Visibility</h3>
            <div className="admin-form-group-buttons">
              <div className="admin-toggle-group">
                <button
                  type="button"
                  className={`admin-toggle-btn ${formData.visibility === 'PUBLIC' ? 'active' : ''}`}
                  onClick={() => setFormData(prev => ({ ...prev, visibility: 'PUBLIC' }))}
                >
                  Public
                </button>
                <button
                  type="button"
                  className={`admin-toggle-btn ${formData.visibility === 'PRIVATE' ? 'active' : ''}`}
                  onClick={() => setFormData(prev => ({ ...prev, visibility: 'PRIVATE' }))}
                >
                  Private
                </button>
              </div>
            </div>
          </div>

          {/* File Info */}
          <div style={{
            marginTop: '24px',
            padding: '12px 16px',
            backgroundColor: 'rgba(238, 16, 176, 0.05)',
            borderRadius: '6px',
            fontSize: '13px',
            color: 'var(--text-light)',
          }}>
            <div style={{ marginBottom: '8px' }}>
              <strong>File:</strong> {uploadedFile.name}
            </div>
            <div>
              <strong>Size:</strong> {(uploadedFile.size / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
        </div>
      )}

      {/* Actions */}
      {uploadedFile && (
        <div style={{
          display: 'flex',
          gap: '12px',
          justifyContent: 'flex-end',
          marginTop: '24px',
        }}>
          <button
            className="admin-btn admin-btn-secondary"
            onClick={() => {
              setUploadedFile(null);
              setFormData({
                title: '',
                artist: '',
                genre: '',
                accessLevel: 'FREE',
                visibility: 'PUBLIC',
              });
            }}
          >
            Reset
          </button>
          <button
            className="admin-btn admin-btn-primary"
            onClick={handleUpload}
            disabled={isUploading}
          >
            <span>☁️</span> Upload Media
          </button>
        </div>
      )}
    </div>
  );
}

export default AdminUploadMedia;
