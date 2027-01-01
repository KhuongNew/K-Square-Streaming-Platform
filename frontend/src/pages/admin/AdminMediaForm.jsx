import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import AdminDatePicker from '../../components/admin/AdminDatePicker';
import AdminSearchableSelect from '../../components/admin/AdminSearchableSelect';
import '../../assets/css/admin.css';
import {
  createAdminMedia,
  getAdminMedia,
  listAdminAlbums,
  listAdminArtists,
  slugify,
  unwrapItems,
  updateAdminMedia,
  analyzeAdminMediaMood
} from '../../services/adminApi';
import MoodBadge from '../../components/smartmood/MoodBadge';
import { getMoodMeta, formatPercent, isLowConfidence, MOOD_CONFIDENCE_THRESHOLD } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';
import { resolveApiUrl } from '../../services/apiClient';
import { uploadMediaFile } from '../../services/mediaFileApi';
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
const GENRES = [
  'Pop', 'Rock', 'Hip Hop', 'Electronic', 'Jazz', 'Classical',
  'Country', 'R&B', 'Indie', 'Alternative', 'Synthwave', 'Ambient'
];

function formatDuration(seconds) {
  if (!seconds) return 'Will be detected after choosing a file';
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function synchsafeToInt(bytes) {
  return ((bytes[0] & 0x7f) << 21) | ((bytes[1] & 0x7f) << 14) | ((bytes[2] & 0x7f) << 7) | (bytes[3] & 0x7f);
}

async function extractMp3Cover(file) {
  if (!file || file.type !== 'audio/mpeg') return null;
  const buffer = await file.slice(0, 1024 * 1024).arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const version = bytes[3];
  const tagSize = synchsafeToInt(bytes.slice(6, 10)) + 10;
  let offset = 10;

  while (offset + 10 < Math.min(tagSize, bytes.length)) {
    const frameId = String.fromCharCode(...bytes.slice(offset, offset + 4));
    const frameSize = version === 4
      ? synchsafeToInt(bytes.slice(offset + 4, offset + 8))
      : ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]);
    if (!frameId.trim() || frameSize <= 0) break;

    if (frameId === 'APIC') {
      let cursor = offset + 10;
      cursor += 1;
      const mimeStart = cursor;
      while (cursor < offset + 10 + frameSize && bytes[cursor] !== 0) cursor += 1;
      const mimeType = new TextDecoder().decode(bytes.slice(mimeStart, cursor)) || 'image/jpeg';
      cursor += 2;
      while (cursor < offset + 10 + frameSize && bytes[cursor] !== 0) cursor += 1;
      cursor += 1;
      const imageBytes = bytes.slice(cursor, offset + 10 + frameSize);
      if (imageBytes.length) {
        const extension = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
        return new File([imageBytes], `${file.name.replace(/\.[^.]+$/, '')}-cover.${extension}`, { type: mimeType });
      }
    }
    offset += 10 + frameSize;
  }
  return null;
}

function AdminMediaForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    mediaType: 'AUDIO',
    genre: '',
    status: 'ACTIVE',
    releaseDate: new Date().toISOString().split('T')[0],
    duration: '',
    coverUrl: '',
    accessLevel: 'FREE',
    visibility: 'PUBLIC',
    primaryArtist: '',
    featuredArtists: [],
    albumId: '',
    trackNumber: '1',
  });

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [artists, setArtists] = useState([]);
  const [albums, setAlbums] = useState([]);
  const [coverFile, setCoverFile] = useState(null);
  const [mediaFile, setMediaFile] = useState(null);
  const [detectedDuration, setDetectedDuration] = useState(0);
  const [coverPreview, setCoverPreview] = useState('');
  const [mood, setMood] = useState(null); // { label, confidence, modelVersion }
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    async function loadForm() {
      setLoading(true);
      try {
        const [artistResult, albumResult, mediaItem] = await Promise.all([
          listAdminArtists({ limit: 2000, offset: 0 }).catch(() => ({ items: [] })),
          listAdminAlbums({ limit: 2000, offset: 0 }).catch(() => ({ items: [] })),
          isEdit ? getAdminMedia(id) : Promise.resolve(null)
        ]);
        setArtists(unwrapItems(artistResult));
        setAlbums(unwrapItems(albumResult));
        if (mediaItem) {
          const primaryArtist = mediaItem.artists?.find((artist) => artist.credit_role === 'PRIMARY') || mediaItem.artists?.[0];
          setFormData({
            title: mediaItem.title || '',
            description: mediaItem.description || '',
            mediaType: mediaItem.media_type || 'AUDIO',
            genre: mediaItem.genres?.[0]?.name || '',
            status: mediaItem.status || 'DRAFT',
            releaseDate: mediaItem.release_date ? String(mediaItem.release_date).slice(0, 10) : '',
            duration: mediaItem.duration_seconds || '',
            coverUrl: mediaItem.cover_url || '',
            accessLevel: mediaItem.access_tier || 'FREE',
            visibility: mediaItem.visibility || 'PRIVATE',
            primaryArtist: primaryArtist?.id ? String(primaryArtist.id) : '',
            featuredArtists: [],
            albumId: mediaItem.album_id ? String(mediaItem.album_id) : '',
            trackNumber: mediaItem.track_number ? String(mediaItem.track_number) : '1',
          });
          setMood({
            label: mediaItem.mood_label || null,
            confidence: mediaItem.mood_confidence ?? null,
            modelVersion: mediaItem.mood_model_version || null
          });
          setDetectedDuration(Number(mediaItem.duration_seconds || 0));
          setCoverPreview(resolveApiUrl(mediaItem.cover_url) || '');
        }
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
    if (name === 'coverUrl' && !coverFile) setCoverPreview(value);
  };

  const handleSave = async (overrides = {}) => {
    if (!formData.title.trim()) {
      notify('Please enter a title', 'info');
      return;
    }
    
    setSaving(true);
    try {
      const payload = {
        title: formData.title.trim(),
        slug: slugify(formData.title, 'media'),
        description: formData.description || null,
        mediaType: formData.mediaType,
        status: overrides.status || formData.status,
        releaseDate: formData.releaseDate || null,
        coverUrl: formData.coverUrl || null,
        durationSeconds: detectedDuration || null,
        accessTier: formData.accessLevel,
        visibility: overrides.visibility || formData.visibility || 'PRIVATE',
        albumId: formData.albumId || null,
        trackNumber: formData.albumId ? Number(formData.trackNumber || 1) : null,
        artistIds: formData.primaryArtist ? [Number(formData.primaryArtist)] : []
      };
      const saved = isEdit
        ? await updateAdminMedia(id, payload)
        : await createAdminMedia(payload);
      const mediaId = saved?.id || id;
      if (mediaFile && mediaId) {
        await uploadMediaFile(mediaId, {
          file: mediaFile,
          fileType: formData.mediaType === 'VIDEO' ? 'VIDEO' : 'AUDIO'
        });
      }
      if (coverFile && mediaId) {
        await uploadMediaFile(mediaId, { file: coverFile, fileType: 'COVER_IMAGE' });
      }
      notify(`Media ${isEdit ? 'updated' : 'created'} successfully!`, 'success');
      navigate(`/admin/media/${saved.id || id}/edit`);
    } catch (err) {
      notify(err.message || `Media ${isEdit ? 'update' : 'create'} failed`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyzeMood = async () => {
    setAnalyzing(true);
    try {
      const result = await analyzeAdminMediaMood(id);
      setMood({
        label: result.mood_label || null,
        confidence: result.mood_confidence ?? null,
        modelVersion: result.mood_model_version || null
      });
      notify('Mood analysis completed', 'success');
    } catch (err) {
      notify(err.message || 'Mood analysis failed. Make sure an AI model is active and the media file is uploaded.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleMediaFileChange = async (file) => {
    setMediaFile(file || null);
    if (!file) return;

    const objectUrl = URL.createObjectURL(file);
    const element = document.createElement(formData.mediaType === 'VIDEO' ? 'video' : 'audio');
    element.preload = 'metadata';
    element.src = objectUrl;
    element.onloadedmetadata = () => {
      const seconds = Number.isFinite(element.duration) ? Math.round(element.duration) : 0;
      setDetectedDuration(seconds);
      URL.revokeObjectURL(objectUrl);
    };
    element.onerror = () => URL.revokeObjectURL(objectUrl);

    if (!coverFile && !formData.coverUrl) {
      const embeddedCover = await extractMp3Cover(file).catch(() => null);
      if (embeddedCover) {
        setCoverFile(embeddedCover);
        setCoverPreview(URL.createObjectURL(embeddedCover));
      }
    }
  };

  const handleCoverChange = (file) => {
    setCoverFile(file || null);
    setCoverPreview(file ? URL.createObjectURL(file) : formData.coverUrl);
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
        {isEdit && (
          <div className="sm-admin-box" style={{ '--mood-color': getMoodMeta(mood?.label)?.color }}>
            <div className="sm-admin-box__row">
              <div>
                <h3 className="admin-form-group-title" style={{ margin: 0 }}>AI Mood Label</h3>
                <div style={{ marginTop: 8 }}>
                  {mood?.label
                    ? <MoodBadge mood={mood.label} confidence={mood.confidence} showConfidence size="md" />
                    : <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Not analyzed yet</span>}
                </div>
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                onClick={handleAnalyzeMood}
                disabled={analyzing}
              >
                {analyzing ? 'Analyzing…' : (mood?.label ? 'Re-analyze mood' : 'Analyze mood')}
              </button>
            </div>
            {mood?.label && (
              <>
                <div className="sm-admin-bar"><span style={{ width: formatPercent(mood.confidence) }} /></div>
                <p className="sm-admin-box__meta">
                  {getMoodMeta(mood.label)?.label} · Confidence {formatPercent(mood.confidence)}
                  {mood.modelVersion ? ` · Model ${mood.modelVersion}` : ''}
                  {isLowConfidence(mood.confidence)
                    ? ` · Below ${formatPercent(MOOD_CONFIDENCE_THRESHOLD)} threshold — this track is excluded from AI recommendations (Knowledge Override applies).`
                    : ''}
                </p>
              </>
            )}
          </div>
        )}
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
                {GENRES.map(g => (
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
                className="admin-form-input"
                value={formatDuration(detectedDuration)}
                readOnly
              />
            </div>
            <AdminDatePicker
              label="Release Date"
              name="releaseDate"
              value={formData.releaseDate}
              onChange={handleInputChange}
            />
          </div>
        </div>

        <div style={{ marginBottom: '24px' }}>
          <h3 className="admin-form-group-title">Media File</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">{formData.mediaType === 'VIDEO' ? 'Upload WebM Video' : 'Upload Audio'}</label>
            <input
              type="file"
              accept={formData.mediaType === 'VIDEO' ? 'video/webm' : 'audio/mpeg,audio/wav,audio/flac,audio/ogg,audio/aac,audio/mp4'}
              className="admin-form-input"
              onChange={(event) => handleMediaFileChange(event.target.files?.[0])}
            />
            {mediaFile && (
              <div className="admin-file-summary">
                <strong>{mediaFile.name}</strong>
                <div>Duration: {formatDuration(detectedDuration)}</div>
                {coverFile && !formData.coverUrl && <div>Cover detected from MP3 or selected manually.</div>}
              </div>
            )}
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
            <label className="admin-form-label" style={{ marginTop: '16px' }}>Upload Cover Image</label>
            <input
              type="file"
              accept="image/*"
              className="admin-form-input"
              onChange={(event) => handleCoverChange(event.target.files?.[0])}
            />
            {(coverFile || formData.coverUrl) && (
              <img
                src={coverPreview || formData.coverUrl}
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
            <AdminSearchableSelect
              label="Primary Artist"
              value={formData.primaryArtist}
              options={artists.map((artist) => ({ value: artist.id, label: artist.name }))}
              placeholder="Search artist..."
              onChange={(value) => setFormData((prev) => ({ ...prev, primaryArtist: value }))}
            />
            <AdminSearchableSelect
              label="Album"
              value={formData.albumId}
              options={albums.map((album) => ({ value: album.id, label: album.title }))}
              placeholder="Search album..."
              onChange={(value) => setFormData((prev) => ({ ...prev, albumId: value }))}
            />
            {formData.albumId && (
              <div className="admin-form-group">
                <label className="admin-form-label">Track Number</label>
                <input
                  type="number"
                  min="1"
                  name="trackNumber"
                  className="admin-form-input"
                  value={formData.trackNumber}
                  onChange={handleInputChange}
                />
              </div>
            )}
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

          <div className="admin-form-group">
            <label className="admin-form-label">Visibility</label>
            <div className="admin-toggle-group">
              <button
                type="button"
                className={`admin-toggle-btn ${formData.visibility === 'PRIVATE' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, visibility: 'PRIVATE' }))}
              >
                Private
              </button>
              <button
                type="button"
                className={`admin-toggle-btn ${formData.visibility === 'PUBLIC' ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, visibility: 'PUBLIC' }))}
              >
                Public
              </button>
            </div>
            <p className="admin-form-hint">
              Media is visible to users only when status is Active and visibility is Public. New admin uploads are published by default.
            </p>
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
          onClick={() => handleSave({ status: 'DRAFT', visibility: 'PRIVATE' })}
          disabled={saving}
        >
          Save Draft
        </button>
        <button
          className="admin-btn admin-btn-secondary"
          onClick={() => handleSave({ status: 'ACTIVE', visibility: 'PUBLIC' })}
          disabled={saving}
        >
          Publish
        </button>
        <button
          className="admin-btn admin-btn-primary"
          onClick={() => handleSave({ status: 'ACTIVE', visibility: 'PUBLIC' })}
          disabled={saving}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {saving && <div className="admin-loading-spinner" style={{ width: '14px', height: '14px' }} />}
          {isEdit ? 'Update & Publish' : 'Create & Publish'}
        </button>
      </div>
    </div>
  );
}

export default AdminMediaForm;
