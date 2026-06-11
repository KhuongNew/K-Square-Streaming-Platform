import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import {
  generateLyrics,
  getMedia,
  getMediaAiJobs,
  getMediaLyrics,
  getMediaSubtitles,
  syncAiJob
} from '../services/mediaApi';
import { formatDate, formatDuration, labelFromEnum } from '../utils/formatters';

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
