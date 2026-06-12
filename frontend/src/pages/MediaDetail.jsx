import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import { getMediaFileDownloadUrl } from '../services/mediaFileApi';
import {
  generateLyrics,
  getMedia,
  getMediaAiJobs,
  getMediaLyrics,
  getMediaSubtitles,
  syncAiJob
} from '../services/mediaApi';
import useMediaFileStore from '../store/mediaFileStore';
import {
  formatDate,
  formatDuration,
  formatFileSize,
  labelFromEnum
} from '../utils/formatters';

const OUTPUT_FORMATS = ['lrc', 'srt', 'vtt', 'json'];

function trackPath(track) {
  return track.storage_url || 'Path unavailable';
}

function jobHasArtifacts(job) {
  return Boolean(
    job?.output_lrc_url
    || job?.output_srt_url
    || job?.output_vtt_url
    || job?.output_json_url
  );
}

function MediaDetail() {
  const { id } = useParams();
  const [data, setData] = useState({ media: null, jobs: [], lyrics: [], subtitles: [] });
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [audioPath, setAudioPath] = useState('');
  const [outputFormats, setOutputFormats] = useState(OUTPUT_FORMATS);
  const [operation, setOperation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(null);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadType, setUploadType] = useState('AUDIO');
  const [fileOperation, setFileOperation] = useState(null);
  const mediaFiles = useMediaFileStore((state) => state.files);
  const filesLoading = useMediaFileStore((state) => state.isLoading);
  const isUploading = useMediaFileStore((state) => state.isUploading);
  const filesError = useMediaFileStore((state) => state.error);
  const fetchFiles = useMediaFileStore((state) => state.fetchFiles);
  const uploadMediaFile = useMediaFileStore((state) => state.uploadFile);
  const deleteMediaFile = useMediaFileStore((state) => state.deleteFile);
  const clearFiles = useMediaFileStore((state) => state.clearFiles);

  const selectedJob = useMemo(
    () => data.jobs.find((job) => String(job.id) === String(selectedJobId)) || data.jobs[0] || null,
    [data.jobs, selectedJobId]
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [media, jobs, lyrics, subtitles] = await Promise.all([
        getMedia(id),
        getMediaAiJobs(id),
        getMediaLyrics(id),
        getMediaSubtitles(id)
      ]);
      setData({ media, jobs, lyrics, subtitles });
      setSelectedJobId((current) => current || jobs[0]?.id || null);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    fetchFiles(id).catch(() => {});
    return clearFiles;
  }, [clearFiles, fetchFiles, id]);

  function toggleFormat(format) {
    setOutputFormats((current) => (
      current.includes(format)
        ? current.filter((item) => item !== format)
        : [...current, format]
    ));
  }

  async function handleGenerate(event) {
    event.preventDefault();
    if (!outputFormats.length) {
      setOperation({ type: 'error', message: 'Select at least one output format.' });
      return;
    }

    setWorking(true);
    setOperation(null);
    try {
      const result = await generateLyrics(id, { audioPath, outputFormats });
      const jobs = await getMediaAiJobs(id);
      setData((current) => ({ ...current, jobs }));
      setSelectedJobId(result.job?.id || jobs[0]?.id || null);
      setOperation({
        type: 'success',
        message: 'AI job was handed off successfully.',
        aiResponse: result.aiResponse || null
      });
    } catch (requestError) {
      setOperation({ type: 'error', message: requestError.message, code: requestError.code });
    } finally {
      setWorking(false);
    }
  }

  async function handleSync() {
    if (!selectedJob) {
      return;
    }

    setWorking(true);
    setOperation(null);
    try {
      const result = await syncAiJob(id, selectedJob.id);
      const [jobs, lyrics, subtitles] = await Promise.all([
        getMediaAiJobs(id),
        getMediaLyrics(id),
        getMediaSubtitles(id)
      ]);
      setData((current) => ({ ...current, jobs, lyrics, subtitles }));
      setOperation({
        type: 'success',
        message: 'AI job status synchronized.',
        aiResponse: result.aiResponse || null
      });
    } catch (requestError) {
      setOperation({ type: 'error', message: requestError.message, code: requestError.code });
    } finally {
      setWorking(false);
    }
  }

  async function handleFileUpload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!uploadFile) {
      setFileOperation({ type: 'error', message: 'Choose a file to upload.' });
      return;
    }

    setFileOperation(null);
    try {
      const uploaded = await uploadMediaFile(id, uploadFile, uploadType);
      setUploadFile(null);
      form.reset();
      setUploadType('AUDIO');
      setFileOperation({
        type: 'success',
        message: `${uploaded.original_name || 'File'} uploaded successfully.`
      });
    } catch (requestError) {
      setFileOperation({
        type: 'error',
        code: requestError.code,
        message: requestError.message
      });
    }
  }

  async function handleFileDelete(file) {
    const confirmed = window.confirm(
      `Delete ${file.original_name || `file #${file.id}`}?`
    );
    if (!confirmed) {
      return;
    }

    setFileOperation(null);
    try {
      await deleteMediaFile(id, file.id);
      setFileOperation({
        type: 'success',
        message: `${file.original_name || `File #${file.id}`} deleted.`
      });
    } catch (requestError) {
      setFileOperation({
        type: 'error',
        code: requestError.code,
        message: requestError.message
      });
    }
  }

  if (loading) {
    return <div className="page"><LoadingState label="Loading media details..." /></div>;
  }
  if (error) {
    return <div className="page"><ErrorState error={error} onRetry={loadDetail} /></div>;
  }

  const { media, jobs, lyrics, subtitles } = data;

  return (
    <div className="page">
      <Link className="back-link" to="/media">Back to media</Link>

      <section className="detail-header">
        {media.cover_url ? (
          <img className="detail-cover" src={media.cover_url} alt="" />
        ) : (
          <div className="detail-cover media-cover-fallback" aria-hidden="true">
            {media.title?.charAt(0)?.toUpperCase() || 'K'}
          </div>
        )}
        <div>
          <div className="tag-row">
            <span className="tag">{labelFromEnum(media.media_type)}</span>
            <span className="tag tag-neutral">{labelFromEnum(media.access_tier)}</span>
          </div>
          <h1>{media.title}</h1>
          <p>{media.description || 'No description available.'}</p>
          <dl className="inline-facts">
            <div><dt>Duration</dt><dd>{formatDuration(media.duration_seconds)}</dd></div>
            <div><dt>Released</dt><dd>{media.release_date || 'Not available'}</dd></div>
            <div><dt>Status</dt><dd>{labelFromEnum(media.status)}</dd></div>
          </dl>
        </div>
      </section>

      <section className="content-section media-files-section" aria-labelledby="media-files-title">
        <div className="section-heading section-heading-row">
          <div>
            <p className="eyebrow">Local storage foundation</p>
            <h2 id="media-files-title">Media Files</h2>
          </div>
          <span>{mediaFiles.length}</span>
        </div>

        <form className="media-upload-form" onSubmit={handleFileUpload}>
          <label>
            File type
            <select
              value={uploadType}
              onChange={(event) => setUploadType(event.target.value)}
              disabled={isUploading}
            >
              <option value="AUDIO">Audio</option>
              <option value="COVER_IMAGE">Cover image</option>
            </select>
          </label>
          <label className="upload-file-input">
            Local file
            <input
              type="file"
              accept={uploadType === 'AUDIO'
                ? 'audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/mp4,audio/aac,audio/ogg'
                : 'image/jpeg,image/png,image/webp'}
              onChange={(event) => setUploadFile(event.target.files?.[0] || null)}
              disabled={isUploading}
              required
            />
          </label>
          <button className="button button-primary" type="submit" disabled={isUploading}>
            {isUploading ? 'Uploading...' : 'Upload file'}
          </button>
        </form>

        {fileOperation && (
          <div className={`operation-result ${fileOperation.type}`} role="status">
            <strong>{fileOperation.code || (fileOperation.type === 'success' ? 'File operation complete' : 'File operation failed')}</strong>
            <p>{fileOperation.message}</p>
          </div>
        )}

        {filesLoading && mediaFiles.length === 0 && <LoadingState label="Loading media files..." />}
        {!filesLoading && filesError && mediaFiles.length === 0 && (
          <ErrorState error={filesError} onRetry={() => fetchFiles(id).catch(() => {})} />
        )}
        {!filesLoading && !filesError && mediaFiles.length === 0 && (
          <div className="empty-state media-files-empty">
            <div>
              <h2>No uploaded files</h2>
              <p>Upload an audio file or cover image for this media item.</p>
            </div>
          </div>
        )}
        {mediaFiles.length > 0 && (
          <div className="media-file-list">
            {mediaFiles.map((file) => (
              <article className="media-file-row" key={file.id}>
                <div className="media-file-main">
                  <div className="tag-row">
                    <span className="tag">{labelFromEnum(file.file_type)}</span>
                    <span className="tag tag-neutral">{labelFromEnum(file.status)}</span>
                  </div>
                  <strong title={file.original_name}>{file.original_name || `File #${file.id}`}</strong>
                  <span>{file.mime_type} · {formatFileSize(file.size_bytes)}</span>
                </div>
                <div className="media-file-actions">
                  <a
                    className="button button-secondary button-small"
                    href={getMediaFileDownloadUrl(file.id)}
                  >
                    Download
                  </a>
                  <button
                    className="button button-danger button-small"
                    type="button"
                    disabled={filesLoading || isUploading}
                    onClick={() => handleFileDelete(file)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="detail-columns">
        <section className="content-section" aria-labelledby="ai-tools-title">
          <div className="section-heading">
            <p className="eyebrow">Development integration</p>
            <h2 id="ai-tools-title">Generate lyrics and subtitles</h2>
          </div>
          <form className="ai-form" onSubmit={handleGenerate}>
            <label>
              Audio path visible to ai-media-service
              <input
                type="text"
                value={audioPath}
                onChange={(event) => setAudioPath(event.target.value)}
                placeholder="C:\shared\input\sample.wav"
                required
              />
            </label>
            <fieldset>
              <legend>Output formats</legend>
              <div className="checkbox-row">
                {OUTPUT_FORMATS.map((format) => (
                  <label className="checkbox-label" key={format}>
                    <input
                      type="checkbox"
                      checked={outputFormats.includes(format)}
                      onChange={() => toggleFormat(format)}
                    />
                    {format.toUpperCase()}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="button-row">
              <button className="button button-primary" type="submit" disabled={working}>
                {working ? 'Working...' : 'Generate'}
              </button>
              <button
                className="button button-secondary"
                type="button"
                onClick={handleSync}
                disabled={working || !selectedJob}
              >
                Sync selected job
              </button>
            </div>
          </form>

          {operation && (
            <div className={`operation-result ${operation.type}`} role="status">
              <strong>{operation.code || (operation.type === 'success' ? 'Request complete' : 'Request failed')}</strong>
              <p>{operation.message}</p>
              {operation.aiResponse && (
                <dl className="result-facts">
                  <div>
                    <dt>Artifacts available</dt>
                    <dd>{String(operation.aiResponse.artifactsAvailable ?? false)}</dd>
                  </div>
                  <div>
                    <dt>Output status</dt>
                    <dd>{operation.aiResponse.outputStatus || 'Not reported'}</dd>
                  </div>
                  <div>
                    <dt>Output warning</dt>
                    <dd>{operation.aiResponse.outputWarning || 'None'}</dd>
                  </div>
                </dl>
              )}
            </div>
          )}
        </section>

        <section className="content-section" aria-labelledby="jobs-title">
          <div className="section-heading section-heading-row">
            <div>
              <p className="eyebrow">Processing history</p>
              <h2 id="jobs-title">AI jobs</h2>
            </div>
            <span>{jobs.length}</span>
          </div>
          {jobs.length === 0 ? (
            <p className="muted-text">No AI jobs for this media item.</p>
          ) : (
            <div className="job-list">
              {jobs.map((job) => (
                <label className={`job-row ${String(job.id) === String(selectedJob?.id) ? 'selected' : ''}`} key={job.id}>
                  <input
                    type="radio"
                    name="selectedJob"
                    checked={String(job.id) === String(selectedJob?.id)}
                    onChange={() => setSelectedJobId(job.id)}
                  />
                  <span className="job-main">
                    <strong>Job #{job.id}</strong>
                    <span>{labelFromEnum(job.status)} · {job.progress_percent ?? 0}%</span>
                  </span>
                  <span className={`status-dot ${String(job.status).toLowerCase()}`} aria-hidden="true" />
                </label>
              ))}
            </div>
          )}
          {selectedJob && (
            <dl className="job-detail">
              <div><dt>AI task</dt><dd>{selectedJob.ai_task_id || 'Pending handoff'}</dd></div>
              <div><dt>Route</dt><dd>{labelFromEnum(selectedJob.route_type)}</dd></div>
              <div><dt>Updated</dt><dd>{formatDate(selectedJob.updated_at)}</dd></div>
              <div><dt>Artifacts available</dt><dd>{String(jobHasArtifacts(selectedJob))}</dd></div>
              <div>
                <dt>Output status</dt>
                <dd>{jobHasArtifacts(selectedJob) ? 'AVAILABLE' : selectedJob.status === 'COMPLETED' ? 'NOT_GENERATED' : 'PENDING'}</dd>
              </div>
              <div><dt>Output warning</dt><dd>{selectedJob.error_summary || 'None'}</dd></div>
            </dl>
          )}
        </section>
      </div>

      <div className="metadata-grid">
        <section className="content-section" aria-labelledby="lyrics-title">
          <div className="section-heading section-heading-row">
            <h2 id="lyrics-title">Lyrics metadata</h2>
            <span>{lyrics.length}</span>
          </div>
          {lyrics.length === 0 ? (
            <p className="muted-text">No lyrics tracks available.</p>
          ) : (
            <ul className="track-list">
              {lyrics.map((track) => (
                <li key={track.id}>
                  <strong>{String(track.format).toUpperCase()} · {track.language_code}</strong>
                  <span title={trackPath(track)}>{trackPath(track)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="content-section" aria-labelledby="subtitles-title">
          <div className="section-heading section-heading-row">
            <h2 id="subtitles-title">Subtitle metadata</h2>
            <span>{subtitles.length}</span>
          </div>
          {subtitles.length === 0 ? (
            <p className="muted-text">No subtitle tracks available.</p>
          ) : (
            <ul className="track-list">
              {subtitles.map((track) => (
                <li key={track.id}>
                  <strong>{String(track.format).toUpperCase()} · {track.language_code}</strong>
                  <span title={trackPath(track)}>{trackPath(track)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default MediaDetail;
