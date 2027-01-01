import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import '../../assets/css/admin.css';
import {
  clearAiRemoteSession,
  cloneLyricsDraft,
  createManualLyricsDraft,
  getAiRemoteSession,
  getLyricsVersion,
  listAdminMedia,
  listLyricsVersions,
  saveLyricsDraft,
  testAiRemoteSession,
  transitionLyricsVersion,
  unwrapItems,
  updateAiRemoteSession
} from '../../services/adminApi';
import {
  downloadAiJobOutput,
  generateLyrics,
  getMediaAiJobs,
  syncAiJob
} from '../../services/mediaApi';
import { getMediaFiles } from '../../services/mediaFileApi';

const OUTPUT_FORMATS = ['lrc', 'srt', 'vtt', 'json'];
const VERSION_ACTIONS = ['approve', 'reject', 'publish', 'unpublish'];

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function fileName(file) {
  return file.original_name || file.originalName || `${file.file_type || file.fileType || 'FILE'} #${file.id}`;
}

function normalizeJob(job) {
  const outputs = [
    job.output_lrc_url || job.outputLrcUrl ? 'lrc' : null,
    job.output_srt_url || job.outputSrtUrl ? 'srt' : null,
    job.output_vtt_url || job.outputVttUrl ? 'vtt' : null,
    job.output_json_url || job.outputJsonUrl ? 'json' : null
  ].filter(Boolean);

  return {
    id: job.id,
    mediaId: job.media_item_id || job.mediaId,
    taskId: job.ai_task_id || job.taskId,
    route: job.route_type || job.route,
    status: job.status || 'PENDING',
    progress: Number(job.progress_percent ?? job.progress ?? 0),
    requestedOutputs: parseJsonArray(job.requested_outputs || job.requestedOutputs),
    outputs,
    error: job.error_summary || job.error || null,
    createdAt: job.created_at || job.createdAt,
    updatedAt: job.updated_at || job.updatedAt
  };
}

function normalizeLine(line, index) {
  return {
    index,
    startMs: Number(line.startMs ?? line.start_ms ?? 0),
    endMs: Number(line.endMs ?? line.end_ms ?? 1000),
    text: line.text || ''
  };
}

function AdminAILyrics() {
  const [mediaItems, setMediaItems] = useState([]);
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [files, setFiles] = useState([]);
  const [selectedFileId, setSelectedFileId] = useState('');
  const [jobs, setJobs] = useState([]);
  const [versions, setVersions] = useState([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [editorVersion, setEditorVersion] = useState(null);
  const [lines, setLines] = useState([]);
  const [outputFormats, setOutputFormats] = useState(OUTPUT_FORMATS);
  const [sourcePreference, setSourcePreference] = useState('quality');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [remoteSession, setRemoteSession] = useState(null);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [remoteKey, setRemoteKey] = useState('');
  const [remoteModel, setRemoteModel] = useState('medium');
  const [remoteDemucs, setRemoteDemucs] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);

  const selectedMedia = useMemo(
    () => mediaItems.find((item) => String(item.id) === String(selectedMediaId)),
    [mediaItems, selectedMediaId]
  );

  const audioFiles = useMemo(
    () => files.filter((file) => String(file.file_type || file.fileType || '').toUpperCase() === 'AUDIO'),
    [files]
  );

  const filteredJobs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const normalized = jobs.map(normalizeJob);
    if (!term) return normalized;
    return normalized.filter((job) => [
      job.id,
      job.taskId,
      job.status,
      job.route,
      job.requestedOutputs.join(',')
    ].some((value) => String(value || '').toLowerCase().includes(term)));
  }, [jobs, searchTerm]);

  async function loadMedia() {
    setLoading(true);
    setError('');
    try {
      const data = await listAdminMedia({ limit: 2000, offset: 0 });
      const items = unwrapItems(data);
      setMediaItems(items);
      if (!selectedMediaId && items[0]) {
        setSelectedMediaId(String(items[0].id));
      }
    } catch (err) {
      setError(err.message || 'Could not load media list');
    } finally {
      setLoading(false);
    }
  }

  async function loadWorkspace(mediaId = selectedMediaId) {
    if (!mediaId) return;
    setError('');
    try {
      const [fileData, jobData, versionData] = await Promise.all([
        getMediaFiles(mediaId).catch(() => []),
        getMediaAiJobs(mediaId).catch(() => []),
        listLyricsVersions(mediaId).catch(() => [])
      ]);
      setFiles(fileData || []);
      setJobs(jobData || []);
      setVersions(versionData || []);
      const firstAudio = (fileData || []).find((file) => String(file.file_type || file.fileType).toUpperCase() === 'AUDIO');
      setSelectedFileId(firstAudio ? String(firstAudio.id) : '');
      if (!versionData?.some((version) => String(version.id) === String(selectedVersionId))) {
        setSelectedVersionId('');
        setEditorVersion(null);
        setLines([]);
      }
    } catch (err) {
      setError(err.message || 'Could not load AI lyrics workspace');
    }
  }

  async function loadRemoteSession() {
    try {
      const session = await getAiRemoteSession();
      setRemoteSession(session || null);
      if (session) {
        setRemoteUrl(session.session_url || '');
        setRemoteModel(session.whisper_model || 'medium');
        setRemoteDemucs(Boolean(session.enable_demucs));
      }
    } catch {
      // Keep workspace usable even if ai-media-service is offline.
    }
  }

  useEffect(() => {
    loadMedia();
    loadRemoteSession();
  }, []);

  useEffect(() => {
    if (selectedMediaId) {
      loadWorkspace(selectedMediaId);
    }
  }, [selectedMediaId]);

  const hasActiveJobs = useMemo(
    () => jobs.some((job) => ['PENDING', 'QUEUED', 'PROCESSING'].includes(String(job.status || '').toUpperCase())),
    [jobs]
  );

  useEffect(() => {
    if (!selectedMediaId || !hasActiveJobs) return undefined;
    const timer = setInterval(async () => {
      const active = jobs.filter((job) => ['PENDING', 'QUEUED', 'PROCESSING'].includes(String(job.status || '').toUpperCase()));
      for (const job of active.slice(0, 3)) {
        if (job.ai_task_id || job.taskId) {
          await syncAiJob(selectedMediaId, job.id).catch(() => {});
        }
      }
      await loadWorkspace(selectedMediaId);
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedMediaId, hasActiveJobs, jobs]);

  async function handleSaveRemoteSession() {
    setRemoteBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        sessionUrl: remoteUrl.trim(),
        whisperModel: remoteModel,
        enableDemucs: remoteDemucs
      };
      if (remoteKey.trim()) {
        payload.sessionKey = remoteKey.trim();
      }
      const updated = await updateAiRemoteSession(payload);
      setRemoteSession(updated);
      setRemoteKey('');
      setNotice('Saved Kaggle/Colab Session API settings in memory.');
    } catch (err) {
      setError(err.message || 'Could not save remote AI session');
    } finally {
      setRemoteBusy(false);
    }
  }

  async function handleTestRemoteSession() {
    setRemoteBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = {};
      if (remoteUrl.trim()) payload.sessionUrl = remoteUrl.trim();
      if (remoteKey.trim()) payload.sessionKey = remoteKey.trim();
      const result = await testAiRemoteSession(payload);
      if (result.remote_session) {
        setRemoteSession(result.remote_session);
      }
      const gpu = result.health?.gpu_name || result.health?.device || 'Connected';
      const platform = result.health?.platform || 'notebook';
      setNotice(`Remote AI connected (${platform}: ${gpu}).`);
    } catch (err) {
      setError(err.message || 'Remote AI connection test failed');
      await loadRemoteSession();
    } finally {
      setRemoteBusy(false);
    }
  }

  async function handleClearRemoteSession() {
    setRemoteBusy(true);
    setError('');
    setNotice('');
    try {
      const cleared = await clearAiRemoteSession();
      setRemoteSession(cleared);
      setRemoteUrl('');
      setRemoteKey('');
      setNotice('Cleared remote AI session from memory.');
    } catch (err) {
      setError(err.message || 'Could not clear remote AI session');
    } finally {
      setRemoteBusy(false);
    }
  }

  async function handleGenerate() {
    if (!selectedMediaId) {
      setError('Please select a media item first');
      return;
    }
    if (!selectedFileId && audioFiles.length === 0) {
      setError('Upload an audio file before generating lyrics');
      return;
    }
    if (outputFormats.length === 0) {
      setError('Select at least one output format');
      return;
    }

    setWorking(true);
    setError('');
    setNotice('');
    try {
      await generateLyrics(selectedMediaId, {
        mediaFileId: selectedFileId ? Number(selectedFileId) : undefined,
        sourcePreference,
        outputFormats
      });
      setNotice('Lyrics generation job was created. Sync the job until it completes.');
      await loadWorkspace(selectedMediaId);
    } catch (err) {
      setError(err.message || 'Generate lyrics failed');
    } finally {
      setWorking(false);
    }
  }

  async function handleSyncJob(jobId) {
    setWorking(true);
    setError('');
    try {
      await syncAiJob(selectedMediaId, jobId);
      setNotice('Job synced from ai-media-service.');
      await loadWorkspace(selectedMediaId);
    } catch (err) {
      setError(err.message || 'Sync job failed');
    } finally {
      setWorking(false);
    }
  }

  async function handleDownload(jobId, format) {
    setWorking(true);
    setError('');
    try {
      const { blob, filename } = await downloadAiJobOutput(selectedMediaId, jobId, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || `Download ${format} failed`);
    } finally {
      setWorking(false);
    }
  }

  async function openVersion(versionId) {
    if (!versionId) return;
    setWorking(true);
    setError('');
    try {
      const version = await getLyricsVersion(selectedMediaId, versionId);
      setSelectedVersionId(String(version.id));
      setEditorVersion(version);
      setLines((version.lines || []).map(normalizeLine));
    } catch (err) {
      setError(err.message || 'Could not open lyrics version');
    } finally {
      setWorking(false);
    }
  }

  async function handleCreateManualDraft() {
    if (!selectedMediaId) return;
    setWorking(true);
    setError('');
    try {
      const version = await createManualLyricsDraft(selectedMediaId, {
        language: 'und',
        sourceType: 'MANUAL',
        lines: [{ index: 0, startMs: 0, endMs: 1000, text: 'New lyrics line' }]
      });
      setNotice('Manual draft created.');
      await loadWorkspace(selectedMediaId);
      await openVersion(version.id);
    } catch (err) {
      setError(err.message || 'Create draft failed');
    } finally {
      setWorking(false);
    }
  }

  function updateLine(index, field, value) {
    setLines((prev) => prev.map((line, lineIndex) => (
      lineIndex === index
        ? { ...line, [field]: field === 'text' ? value : Number(value) }
        : line
    )));
  }

  function addLine() {
    setLines((prev) => {
      const previous = prev[prev.length - 1];
      const startMs = previous ? Number(previous.endMs) : 0;
      return [...prev, {
        index: prev.length,
        startMs,
        endMs: startMs + 1000,
        text: ''
      }];
    });
  }

  function removeLine(index) {
    setLines((prev) => prev.filter((_, lineIndex) => lineIndex !== index).map(normalizeLine));
  }

  async function handleSaveDraft() {
    if (!editorVersion) return;
    setWorking(true);
    setError('');
    try {
      const normalizedLines = lines.map((line, index) => ({
        index,
        startMs: Number(line.startMs),
        endMs: Number(line.endMs),
        text: String(line.text || '').trim()
      }));
      const saved = await saveLyricsDraft(selectedMediaId, editorVersion.id, {
        expectedRevision: editorVersion.revision,
        language: editorVersion.language || 'und',
        lines: normalizedLines
      });
      setEditorVersion(saved);
      setLines((saved.lines || []).map(normalizeLine));
      setNotice('Draft saved.');
      await loadWorkspace(selectedMediaId);
    } catch (err) {
      setError(err.message || 'Save draft failed');
    } finally {
      setWorking(false);
    }
  }

  async function handleTransition(action) {
    if (!editorVersion) return;
    setWorking(true);
    setError('');
    try {
      const updated = await transitionLyricsVersion(selectedMediaId, editorVersion.id, action);
      setEditorVersion({ ...editorVersion, ...updated });
      setNotice(`Version ${action} completed.`);
      await loadWorkspace(selectedMediaId);
      await openVersion(editorVersion.id);
    } catch (err) {
      setError(err.message || `${action} failed`);
    } finally {
      setWorking(false);
    }
  }

  async function handleCloneDraft() {
    if (!editorVersion) return;
    setWorking(true);
    setError('');
    try {
      const draft = await cloneLyricsDraft(selectedMediaId, editorVersion.id);
      setNotice('Draft cloned.');
      await loadWorkspace(selectedMediaId);
      await openVersion(draft.id);
    } catch (err) {
      setError(err.message || 'Clone draft failed');
    } finally {
      setWorking(false);
    }
  }

  function toggleFormat(format) {
    setOutputFormats((prev) => (
      prev.includes(format)
        ? prev.filter((item) => item !== format)
        : [...prev, format]
    ));
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div className="admin-loading-spinner" style={{ margin: '0 auto', marginBottom: '16px' }} />
        <p style={{ color: 'var(--text-light)' }}>Loading AI lyrics workspace...</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h1 className="admin-page-title">AI Lyrics Workspace</h1>
        <p className="admin-page-subtitle">
          Generate lyrics through media-core-service, then review and publish approved lyrics versions.
        </p>
      </div>

      {error && (
        <div className="admin-empty-state" style={{ borderColor: '#ef4444', marginBottom: '16px', padding: '16px' }}>
          <strong style={{ color: '#ef4444' }}>Error:</strong> {error}
        </div>
      )}
      {notice && (
        <div className="admin-empty-state" style={{ borderColor: '#10b981', marginBottom: '16px', padding: '16px' }}>
          <strong style={{ color: '#10b981' }}>Done:</strong> {notice}
        </div>
      )}

      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
          <h3 className="admin-form-group-title" style={{ margin: 0 }}>0. Remote AI Worker (Kaggle / Colab Session)</h3>
          <span className={`admin-badge ${remoteSession?.last_health?.ok ? 'admin-badge--completed' : remoteSession?.configured ? 'admin-badge--processing' : ''}`}>
            {remoteSession?.last_health?.ok
              ? `Connected (${remoteSession.last_health.platform || 'notebook'}: ${remoteSession.last_health.gpu_name || remoteSession.last_health.device || 'GPU'})`
              : remoteSession?.configured
                ? 'Configured (click Test Connection)'
                : 'Not configured (DIRECT_LRC local only)'}
          </span>
        </div>
        <p style={{ color: 'var(--text-light)', fontSize: '13px', marginBottom: '14px' }}>
          Songs with synced LRCLib lyrics complete locally in &lt;1s without GPU. For songs needing Whisper/Demucs, run{' '}
          <code>ksquare_ai_session_kaggle.ipynb</code> or <code>ksquare_ai_session_colab.ipynb</code> and paste its Quick Tunnel URL &amp; Key (kept in RAM only).
        </p>
        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label">Session Tunnel URL</label>
            <input
              type="url"
              className="admin-form-input"
              placeholder="https://xxxx.trycloudflare.com"
              value={remoteUrl}
              onChange={(event) => setRemoteUrl(event.target.value)}
            />
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Session Key (KSQUARE_SESSION_KEY)</label>
            <input
              type="password"
              className="admin-form-input"
              placeholder={remoteSession?.has_key ? 'Saved in RAM (leave blank to keep)' : '32-256 characters'}
              value={remoteKey}
              onChange={(event) => setRemoteKey(event.target.value)}
            />
          </div>
        </div>
        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label">Remote Whisper Model</label>
            <select
              className="admin-form-select"
              value={remoteModel}
              onChange={(event) => setRemoteModel(event.target.value)}
            >
              <option value="small">small</option>
              <option value="medium">medium</option>
              <option value="large-v2">large-v2</option>
              <option value="large-v3">large-v3</option>
              <option value="large-v3-turbo">large-v3-turbo</option>
            </select>
          </div>
          <div className="admin-form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px' }}>
              <input
                type="checkbox"
                checked={remoteDemucs}
                onChange={(event) => setRemoteDemucs(event.target.checked)}
              />
              Use Demucs vocal separation on Kaggle/Colab
            </label>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="admin-btn admin-btn-primary" onClick={handleSaveRemoteSession} disabled={remoteBusy}>
            {remoteBusy ? 'Working...' : 'Save Connection'}
          </button>
          <button className="admin-btn admin-btn-secondary" onClick={handleTestRemoteSession} disabled={remoteBusy}>
            Test Connection
          </button>
          <button className="admin-btn admin-btn-secondary" onClick={handleClearRemoteSession} disabled={remoteBusy || !remoteSession?.configured}>
            Clear Session
          </button>
        </div>
        {remoteSession?.last_health && !remoteSession.last_health.ok && remoteSession.last_health.error && (
          <div style={{ color: '#ef4444', fontSize: '12px', marginTop: '10px' }}>
            Last check failed: {remoteSession.last_health.error}
          </div>
        )}
      </div>

      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <h3 className="admin-form-group-title">1. Select Media And Audio File</h3>
        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label">Media</label>
            <select
              className="admin-form-select"
              value={selectedMediaId}
              onChange={(event) => setSelectedMediaId(event.target.value)}
            >
              <option value="">Select media...</option>
              {mediaItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} #{item.id}
                </option>
              ))}
            </select>
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Audio File</label>
            <select
              className="admin-form-select"
              value={selectedFileId}
              onChange={(event) => setSelectedFileId(event.target.value)}
            >
              <option value="">Use default audio file</option>
              {audioFiles.map((file) => (
                <option key={file.id} value={file.id}>
                  {fileName(file)} #{file.id}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <Link className="admin-btn admin-btn-secondary" to="/admin/upload">Upload audio</Link>
          {selectedMediaId && (
            <Link className="admin-btn admin-btn-secondary" to={`/admin/media/${selectedMediaId}/edit`}>
              Edit selected media
            </Link>
          )}
          <button className="admin-btn admin-btn-secondary" onClick={() => loadWorkspace(selectedMediaId)} disabled={working || !selectedMediaId}>
            Refresh workspace
          </button>
        </div>
      </div>

      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <h3 className="admin-form-group-title">2. Generate Lyrics</h3>
        <p style={{ color: 'var(--text-light)', fontSize: '13px', marginBottom: '16px' }}>
          FE calls POST /api/media/:id/lyrics/generate. The backend then calls ai-media-service and stores jobs plus draft versions.
        </p>
        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label">Source Preference</label>
            <select
              className="admin-form-select"
              value={sourcePreference}
              onChange={(event) => setSourcePreference(event.target.value)}
            >
              <option value="quality">quality</option>
              <option value="speed">speed</option>
              <option value="lyrics-first">lyrics-first</option>
            </select>
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Output Formats</label>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {OUTPUT_FORMATS.map((format) => (
                <label key={format} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={outputFormats.includes(format)}
                    onChange={() => toggleFormat(format)}
                  />
                  {format.toUpperCase()}
                </label>
              ))}
            </div>
          </div>
        </div>
        <button className="admin-btn admin-btn-primary" onClick={handleGenerate} disabled={working || !selectedMediaId}>
          {working ? 'Working...' : 'Generate Lyrics'}
        </button>
      </div>

      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
          <h3 className="admin-form-group-title" style={{ margin: 0 }}>3. AI Jobs</h3>
          <div className="admin-search-bar" style={{ maxWidth: '320px' }}>
            <input
              type="text"
              placeholder="Search jobs..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>
        </div>
        {filteredJobs.length > 0 ? (
          <div className="admin-table-wrapper">
            <table className="admin-table" style={{ fontSize: '12px' }}>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Outputs</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>#{job.id}</div>
                      <div style={{ color: 'var(--text-light)', fontSize: '11px' }}>{job.taskId || 'local job'}</div>
                      <div style={{ color: 'var(--text-light)', fontSize: '11px' }}>{job.route || '-'}</div>
                    </td>
                    <td>
                      <span className={`admin-badge admin-badge--${String(job.status).toLowerCase()}`}>
                        {job.status}
                      </span>
                      {job.error && <div style={{ color: '#ef4444', marginTop: '4px' }}>{job.error}</div>}
                    </td>
                    <td>
                      <div className="admin-progress" style={{ marginBottom: '4px' }}>
                        <div className="admin-progress-bar" style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }} />
                      </div>
                      <span style={{ color: 'var(--text-light)' }}>{job.progress}%</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {(job.outputs.length > 0 ? job.outputs : job.requestedOutputs).map((format) => (
                          <span key={format} className="admin-badge">{String(format).toUpperCase()}</span>
                        ))}
                      </div>
                    </td>
                    <td>{formatDate(job.createdAt)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button className="admin-btn admin-btn-secondary" style={{ padding: '4px 10px', fontSize: '11px' }} onClick={() => handleSyncJob(job.id)} disabled={working}>
                          Sync
                        </button>
                        {job.status === 'COMPLETED' && job.outputs.map((format) => (
                          <button
                            key={format}
                            className="admin-btn admin-btn-success"
                            style={{ padding: '4px 10px', fontSize: '11px' }}
                            onClick={() => handleDownload(job.id, format)}
                            disabled={working}
                          >
                            {format.toUpperCase()} download
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty-state">
            <div className="admin-empty-icon">AI</div>
            <h3 className="admin-empty-title">No AI jobs for this media</h3>
            <p className="admin-empty-description">Generate lyrics after uploading an audio file.</p>
          </div>
        )}
      </div>

      <div className="admin-form" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
          <h3 className="admin-form-group-title" style={{ margin: 0 }}>4. Lyrics Versions</h3>
          <button className="admin-btn admin-btn-secondary" onClick={handleCreateManualDraft} disabled={working || !selectedMediaId}>
            Create manual draft
          </button>
        </div>

        {selectedMedia && (
          <p style={{ color: 'var(--text-light)', fontSize: '13px' }}>
            Current media: <strong>{selectedMedia.title}</strong>
          </p>
        )}

        {versions.length > 0 ? (
          <div className="admin-table-wrapper" style={{ marginBottom: '20px' }}>
            <table className="admin-table" style={{ fontSize: '12px' }}>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Source</th>
                  <th>Lines</th>
                  <th>Revision</th>
                  <th>Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((version) => (
                  <tr key={version.id}>
                    <td>#{version.versionNumber || version.id}</td>
                    <td><span className={`admin-badge admin-badge--${String(version.status).toLowerCase()}`}>{version.status}</span></td>
                    <td>{version.sourceType}</td>
                    <td>{version.lineCount ?? '-'}</td>
                    <td>{version.revision}</td>
                    <td>{formatDate(version.updatedAt || version.updated_at)}</td>
                    <td>
                      <button
                        className="admin-btn admin-btn-primary"
                        style={{ padding: '4px 10px', fontSize: '11px' }}
                        onClick={() => openVersion(version.id)}
                        disabled={working}
                      >
                        Open review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty-state" style={{ marginBottom: '20px' }}>
            <div className="admin-empty-icon">TXT</div>
            <h3 className="admin-empty-title">No lyrics versions</h3>
            <p className="admin-empty-description">A completed AI job can import a draft, or you can create a manual draft.</p>
          </div>
        )}

        {editorVersion && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 className="admin-form-group-title" style={{ marginBottom: '4px' }}>
                  Review Version #{editorVersion.versionNumber || editorVersion.id}
                </h3>
                <p style={{ color: 'var(--text-light)', fontSize: '13px', margin: 0 }}>
                  Status {editorVersion.status} | revision {editorVersion.revision} | language {editorVersion.language || 'und'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button className="admin-btn admin-btn-secondary" onClick={addLine} disabled={working}>Add line</button>
                <button className="admin-btn admin-btn-primary" onClick={handleSaveDraft} disabled={working || editorVersion.status !== 'DRAFT'}>
                  Save draft
                </button>
                {VERSION_ACTIONS.map((action) => (
                  <button
                    key={action}
                    className="admin-btn admin-btn-secondary"
                    onClick={() => handleTransition(action)}
                    disabled={working}
                  >
                    {action}
                  </button>
                ))}
                <button className="admin-btn admin-btn-secondary" onClick={handleCloneDraft} disabled={working}>
                  Clone draft
                </button>
              </div>
            </div>

            <div className="admin-table-wrapper">
              <table className="admin-table" style={{ fontSize: '12px' }}>
                <thead>
                  <tr>
                    <th style={{ width: '70px' }}>Index</th>
                    <th style={{ width: '120px' }}>Start ms</th>
                    <th style={{ width: '120px' }}>End ms</th>
                    <th>Text</th>
                    <th style={{ width: '90px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={`${selectedVersionId}-${index}`}>
                      <td>{index}</td>
                      <td>
                        <input
                          className="admin-form-input"
                          type="number"
                          min="0"
                          value={line.startMs}
                          onChange={(event) => updateLine(index, 'startMs', event.target.value)}
                          disabled={editorVersion.status !== 'DRAFT'}
                        />
                      </td>
                      <td>
                        <input
                          className="admin-form-input"
                          type="number"
                          min="1"
                          value={line.endMs}
                          onChange={(event) => updateLine(index, 'endMs', event.target.value)}
                          disabled={editorVersion.status !== 'DRAFT'}
                        />
                      </td>
                      <td>
                        <input
                          className="admin-form-input"
                          value={line.text}
                          onChange={(event) => updateLine(index, 'text', event.target.value)}
                          disabled={editorVersion.status !== 'DRAFT'}
                        />
                      </td>
                      <td>
                        <button
                          className="admin-table-action-btn"
                          onClick={() => removeLine(index)}
                          disabled={editorVersion.status !== 'DRAFT'}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminAILyrics;
