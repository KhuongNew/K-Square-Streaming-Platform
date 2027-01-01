import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import '../../assets/css/admin.css';
import '../../assets/css/adminAiModels.css';
import '../../assets/css/smartMood.css';
import {
  activateAiModel,
  downloadAiFeedbackExport,
  getAiSegmentStats,
  listAiModels,
  runAiMaintenance,
  uploadAiModel
} from '../../services/adminApi';
import { useToast } from '../../components/ToastProvider';
import {
  MAX_AI_MODEL_UPLOAD_BYTES,
  MAX_AI_MODEL_UPLOAD_MB,
  MOOD_CONFIDENCE_THRESHOLD,
  MOOD_LABELS,
  MOOD_META,
  PINNED_SKLEARN_VERSION,
  POISON_REASON_LABELS,
  formatPercent
} from '../../constants/smartMood';

/**
 * AdminAIModels
 * Route: /admin/ai-models
 *
 * Trang quản trị Smart Mood gồm 3 khối (Tài liệu 01 — Bảng 1.2, Tài liệu 03 — FR-002 / FR-006):
 *   1. Phiên bản .sav (LONGBLOB + SHA-256): upload, Kích hoạt nóng, Rollback.
 *   2. Thống kê LIKE/DISLIKE tách riêng 4 phân khúc (Phép đo từ xa) + Export CSV sạch.
 *   3. Bảo trì (dọn file tạm, xoay log, tối ưu index) — phân biệt rõ với Sửa lỗi & Cập nhật tri thức.
 *
 * Mọi lời gọi đi qua api-gateway (:4000) với guard requireAdmin; frontend KHÔNG bao giờ gọi
 * trực tiếp ai-media-service (bất biến kiến trúc).
 */

const TABS = [
  { id: 'models', label: 'Phiên bản .sav' },
  { id: 'stats', label: 'Thống kê 4 phân khúc' },
  { id: 'maintenance', label: 'Bảo trì' }
];

const ALGORITHM_SUGGESTIONS = [
  'SVM-RBF',
  'SVM-Poly',
  'Decision-Tree-C4.5',
  'kNN-Euclidean'
];

/** Số mẫu sạch tối thiểu để đánh giá một phân khúc (tránh kết luận khi quá ít dữ liệu). */
const MIN_SAMPLES_FOR_INSIGHT = 10;
/** Ngưỡng tham khảo: tỷ lệ hài lòng dưới mức này thì đề xuất bổ sung mẫu & retrain. */
const LOW_SATISFACTION_RATE = 0.5;
/** Mục tiêu Accuracy của Scikit-learn (Tài liệu 01, SC-002). */
const ACCURACY_TARGET = 0.85;

/* ───────────────────────── Helpers ───────────────────────── */

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('vi-VN', { hour12: false });
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function shortHash(hash, size = 10) {
  const text = String(hash || '');
  return text ? `${text.slice(0, size)}…${text.slice(-4)}` : '—';
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    return true;
  } catch {
    return false;
  }
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được file'));
    reader.readAsText(file);
  });
}

function isValidJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Chuẩn hóa Confusion Matrix về dạng { labels, matrix } để vẽ heatmap.
 * Chấp nhận: [[..],[..]] (thứ tự theo MOOD_LABELS) hoặc { labels, matrix|values }.
 */
function parseConfusionMatrix(raw) {
  let matrix = null;
  let labels = null;
  if (Array.isArray(raw)) {
    matrix = raw;
  } else if (raw && typeof raw === 'object') {
    matrix = raw.matrix || raw.values || raw.data || null;
    labels = Array.isArray(raw.labels) ? raw.labels : null;
  }
  if (!Array.isArray(matrix) || !matrix.length) return null;
  const isSquareNumeric = matrix.every(
    (row) => Array.isArray(row) && row.length === matrix.length && row.every((cell) => Number.isFinite(Number(cell)))
  );
  if (!isSquareNumeric) return null;
  const resolvedLabels = labels && labels.length === matrix.length
    ? labels
    : (matrix.length === MOOD_LABELS.length ? [...MOOD_LABELS] : matrix.map((_, index) => `L${index + 1}`));
  return { labels: resolvedLabels, matrix: matrix.map((row) => row.map(Number)) };
}

function moodShort(code) {
  return MOOD_META[code]?.short || code;
}

/* ───────────────────────── UI nhỏ dùng chung ───────────────────────── */

function Modal({ title, onClose, children, footer, wide = false, labelId }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="admin-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        className={`admin-modal aim-modal ${wide ? 'aim-modal--wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
      >
        <div className="admin-modal-header">
          <h2 className="admin-modal-title" id={labelId}>{title}</h2>
          <button type="button" className="admin-modal-close" onClick={onClose} aria-label="Đóng">×</button>
        </div>
        <div className="admin-modal-body">{children}</div>
        {footer && <div className="admin-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

function StatTile({ label, value, hint, tone = 'default' }) {
  return (
    <div className={`aim-stat-tile aim-stat-tile--${tone}`}>
      <div className="aim-stat-label">
        <span className="aim-stat-dot" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="aim-stat-value">{value}</div>
      {hint && <div className="aim-stat-hint">{hint}</div>}
    </div>
  );
}

function InlineNotice({ tone = 'info', title, children }) {
  return (
    <div className={`aim-notice aim-notice--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {title && <strong>{title}</strong>}
      <span>{children}</span>
    </div>
  );
}

function LoadingBlock({ text }) {
  return (
    <div className="aim-loading">
      <div className="admin-loading-spinner" />
      <p>{text}</p>
    </div>
  );
}

/* ───────────────────────── Trạng thái RAM của AI service ───────────────────────── */

function RuntimeStatus({ runtime, activeModel }) {
  const reachable = runtime?.reachable !== false;
  const loaded = Boolean(runtime?.loaded);
  const runtimeVersion = runtime?.version || null;
  const mismatch = loaded && activeModel && runtimeVersion && runtimeVersion !== activeModel.version;

  let state = 'ok';
  let title = 'Model đang nằm trong RAM';
  let description = 'ai-media-service đã nạp .sav và sẵn sàng suy luận kNN.';
  if (!reachable) {
    state = 'down';
    title = 'ai-media-service không phản hồi';
    description = 'Người nghe sẽ nhận Ghi đè tri thức KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK (danh sách thịnh hành) cho đến khi dịch vụ AI hoạt động lại.';
  } else if (!loaded) {
    state = 'idle';
    title = 'Chưa nạp model vào RAM';
    description = activeModel
      ? `Bản ${activeModel.version} đang là is_active = 1 trong DB. Cơ chế Auto-Reload sẽ nạp lại khi gặp 409 MODEL_NOT_LOADED, hoặc bấm "Nạp lại vào RAM" bên dưới.`
      : 'Chưa có phiên bản nào được kích hoạt. Hãy upload .sav rồi bấm Kích hoạt nóng.';
  } else if (mismatch) {
    state = 'warn';
    title = 'RAM và CSDL đang lệch phiên bản';
    description = `RAM đang chạy ${runtimeVersion} nhưng CSDL đánh dấu ${activeModel.version} là active. Bấm "Nạp lại vào RAM" để đồng bộ.`;
  }

  const runtimeSha = runtime?.sha256 || runtime?.model_sha256;
  const algorithm = runtime?.algorithm || runtime?.algorithm_name;

  return (
    <section className={`aim-runtime aim-runtime--${state}`} aria-live="polite">
      <div className="aim-runtime-pulse" aria-hidden="true" />
      <div className="aim-runtime-main">
        <div className="aim-runtime-title">{title}</div>
        <p className="aim-runtime-desc">{description}</p>
      </div>
      {loaded && (
        <dl className="aim-runtime-meta">
          <div><dt>Phiên bản</dt><dd>{runtimeVersion || '—'}</dd></div>
          <div><dt>Thuật toán</dt><dd>{algorithm || '—'}</dd></div>
          <div><dt>Nạp lúc</dt><dd>{formatDateTime(runtime?.loaded_at)}</dd></div>
          <div><dt>SHA-256</dt><dd title={runtimeSha || ''}>{shortHash(runtimeSha)}</dd></div>
        </dl>
      )}
    </section>
  );
}

/* ───────────────────────── Khối 1: Phiên bản .sav ───────────────────────── */

function ConfusionMatrixView({ raw }) {
  const parsed = useMemo(() => parseConfusionMatrix(raw), [raw]);
  if (!parsed) {
    return <p className="aim-muted">Phiên bản này chưa lưu Confusion Matrix (hoặc định dạng không phải ma trận vuông).</p>;
  }
  const { labels, matrix } = parsed;
  const maxCell = Math.max(...matrix.flat(), 1);

  return (
    <div className="aim-cm-wrap">
      <table className="aim-cm" aria-label="Confusion Matrix">
        <thead>
          <tr>
            <th className="aim-cm-corner">Thực tế ↓ / Dự đoán →</th>
            {labels.map((label) => <th key={label}>{moodShort(label)}</th>)}
            <th>Recall</th>
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, rowIndex) => {
            const rowTotal = row.reduce((sum, cell) => sum + cell, 0);
            const recall = rowTotal > 0 ? row[rowIndex] / rowTotal : null;
            return (
              <tr key={labels[rowIndex]}>
                <th>{moodShort(labels[rowIndex])}</th>
                {row.map((cell, cellIndex) => (
                  <td
                    key={`${rowIndex}-${cellIndex}`}
                    className={rowIndex === cellIndex ? 'aim-cm-diag' : ''}
                    style={{ '--cm-alpha': (cell / maxCell).toFixed(3) }}
                  >
                    {cell}
                  </td>
                ))}
                <td className={`aim-cm-recall ${recall !== null && recall < 0.7 ? 'is-low' : ''}`}>
                  {formatPercent(recall, 1)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="aim-muted aim-cm-note">
        Đường chéo = dự đoán đúng. Recall từng lớp giúp phát hiện <strong>phân bố lỗi</strong> bị che khuất bởi Accuracy tổng thể.
      </p>
    </div>
  );
}

function ModelDetailModal({ model, onClose }) {
  const schema = model.feature_schema;
  const featureList = Array.isArray(schema)
    ? schema
    : (Array.isArray(schema?.features) ? schema.features : null);

  return (
    <Modal title={`Chi tiết phiên bản ${model.version}`} onClose={onClose} wide labelId="aim-detail-title"
      footer={<button type="button" className="admin-btn admin-btn-secondary" onClick={onClose}>Đóng</button>}>
      <div className="aim-detail-grid">
        <div><span>Thuật toán</span><strong>{model.algorithm_name}</strong></div>
        <div><span>Accuracy</span><strong>{formatPercent(model.accuracy, 2)}</strong></div>
        <div><span>F1-macro</span><strong>{formatPercent(model.f1_macro, 2)}</strong></div>
        <div><span>scikit-learn</span><strong>{model.sklearn_version}</strong></div>
        <div><span>Dung lượng</span><strong>{formatBytes(model.file_size_bytes)}</strong></div>
        <div><span>Tên file</span><strong>{model.file_name}</strong></div>
        <div><span>Tải lên</span><strong>{formatDateTime(model.created_at)}</strong></div>
        <div><span>Kích hoạt gần nhất</span><strong>{formatDateTime(model.activated_at)}</strong></div>
      </div>

      <h3 className="aim-subtitle">Mã băm toàn vẹn SHA-256</h3>
      <code className="aim-hash">{model.model_sha256}</code>

      <h3 className="aim-subtitle">Confusion Matrix &amp; Recall từng phân khúc</h3>
      <ConfusionMatrixView raw={model.confusion_matrix} />

      <h3 className="aim-subtitle">Lược đồ đặc trưng librosa (feature_schema_json)</h3>
      {featureList ? (
        <div className="aim-feature-list">
          {featureList.map((item, index) => (
            <span key={`${String(item?.name || item)}-${index}`} className="aim-feature-chip">
              {typeof item === 'object' ? (item.name || JSON.stringify(item)) : String(item)}
            </span>
          ))}
          <p className="aim-muted aim-feature-count">{featureList.length} đặc trưng — thứ tự cột phải khớp lúc train và lúc suy luận.</p>
        </div>
      ) : (
        <pre className="aim-json">{JSON.stringify(schema, null, 2)}</pre>
      )}

      {model.notes && (
        <>
          <h3 className="aim-subtitle">Ghi chú</h3>
          <p className="aim-notes">{model.notes}</p>
        </>
      )}
    </Modal>
  );
}

function JsonField({ id, label, required, value, onChange, error, placeholder, hint }) {
  const fileRef = useRef(null);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      onChange(await readFileAsText(file));
    } catch {
      onChange('');
    }
  };

  return (
    <div className="admin-form-group">
      <div className="aim-field-head">
        <label className="admin-form-label" htmlFor={id}>
          {label}
          {!required && <span className="admin-form-label-optional">(tùy chọn)</span>}
        </label>
        <button type="button" className="aim-link-btn" onClick={() => fileRef.current?.click()}>
          Nạp từ file .json
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={handleFile} />
      </div>
      <textarea
        id={id}
        className={`admin-form-textarea aim-mono ${error ? 'is-invalid' : ''}`}
        rows={4}
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(error)}
      />
      {error ? <p className="aim-field-error">{error}</p> : hint && <p className="aim-field-hint">{hint}</p>}
    </div>
  );
}

const EMPTY_UPLOAD_FORM = {
  version: '',
  algorithmName: '',
  accuracy: '',
  f1Macro: '',
  sklearnVersion: PINNED_SKLEARN_VERSION,
  featureSchemaJson: '',
  confusionMatrixJson: '',
  notes: ''
};

function UploadModelModal({ existingVersions, onClose, onUploaded }) {
  const { notify } = useToast();
  const [form, setForm] = useState(EMPTY_UPLOAD_FORM);
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [progress, setProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const fileInputRef = useRef(null);

  const setField = (name) => (value) => {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const onInput = (name) => (event) => setField(name)(event.target.value);

  const pickFile = (candidate) => {
    if (!candidate) return;
    let message;
    if (!candidate.name.toLowerCase().endsWith('.sav')) message = 'File phải có đuôi .sav';
    else if (candidate.size <= 0) message = 'File .sav không được rỗng';
    else if (candidate.size > MAX_AI_MODEL_UPLOAD_BYTES) message = `File vượt quá giới hạn ${MAX_AI_MODEL_UPLOAD_MB} MB`;
    setErrors((current) => ({ ...current, file: message }));
    setFile(message ? null : candidate);
  };

  const validate = () => {
    const next = {};
    if (!file) next.file = 'Vui lòng chọn file .sav (Pipeline MinMaxScaler + Classifier)';
    const version = form.version.trim();
    if (!version) next.version = 'Bắt buộc nhập phiên bản (ví dụ mood-svm-v2)';
    else if (version.length > 64) next.version = 'Tối đa 64 ký tự';
    else if (existingVersions.includes(version)) next.version = 'Phiên bản này đã tồn tại';
    if (!form.algorithmName.trim()) next.algorithmName = 'Bắt buộc nhập tên thuật toán';
    else if (form.algorithmName.trim().length > 64) next.algorithmName = 'Tối đa 64 ký tự';

    const accuracy = Number(form.accuracy);
    if (form.accuracy === '' || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 1) {
      next.accuracy = 'Accuracy phải nằm trong (0, 1] — ví dụ 0.8712';
    }
    if (form.f1Macro !== '') {
      const f1 = Number(form.f1Macro);
      if (!Number.isFinite(f1) || f1 < 0 || f1 > 1) next.f1Macro = 'F1-macro phải nằm trong [0, 1]';
    }
    if (!form.sklearnVersion.trim() || form.sklearnVersion.trim().length > 32) {
      next.sklearnVersion = 'Bắt buộc, tối đa 32 ký tự';
    }

    const schemaText = form.featureSchemaJson.trim();
    if (!schemaText) {
      next.featureSchemaJson = 'Bắt buộc — danh sách đặc trưng librosa theo đúng thứ tự cột';
    } else if (!isValidJson(schemaText)) {
      next.featureSchemaJson = 'Không phải JSON hợp lệ';
    } else {
      const parsed = JSON.parse(schemaText);
      const empty = parsed === null
        || (Array.isArray(parsed) && parsed.length === 0)
        || (typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length === 0)
        || typeof parsed !== 'object';
      if (empty) next.featureSchemaJson = 'Phải là mảng hoặc object JSON không rỗng';
    }
    const confusionText = form.confusionMatrixJson.trim();
    if (confusionText && !isValidJson(confusionText)) next.confusionMatrixJson = 'Không phải JSON hợp lệ';
    if (form.notes.length > 2000) next.notes = 'Tối đa 2000 ký tự';
    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setSubmitting(true);
    setProgress(0);
    try {
      const model = await uploadAiModel({
        file,
        version: form.version,
        algorithmName: form.algorithmName,
        accuracy: Number(form.accuracy),
        f1Macro: form.f1Macro === '' ? null : Number(form.f1Macro),
        sklearnVersion: form.sklearnVersion,
        featureSchemaJson: form.featureSchemaJson.trim(),
        confusionMatrixJson: form.confusionMatrixJson.trim(),
        notes: form.notes
      }, setProgress);
      notify({
        type: 'success',
        title: 'Đã lưu LONGBLOB',
        message: `Phiên bản ${model.version} đã được lưu kèm SHA-256, chưa kích hoạt nên không ghi đè model đang chạy. Bấm "Kích hoạt nóng" để đưa vào RAM.`
      });
      onUploaded(model);
    } catch (err) {
      setSubmitError(err.code ? `${err.message} (${err.code})` : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Upload phiên bản .sav mới"
      onClose={submitting ? () => {} : onClose}
      wide
      labelId="aim-upload-title"
      footer={(
        <>
          <button type="button" className="admin-btn admin-btn-secondary" onClick={onClose} disabled={submitting}>Hủy</button>
          <button type="submit" form="aim-upload-form" className="admin-btn admin-btn-primary" disabled={submitting}>
            {submitting ? `Đang tải lên… ${progress}%` : 'Lưu vào LONGBLOB'}
          </button>
        </>
      )}
    >
      <form id="aim-upload-form" onSubmit={handleSubmit} noValidate>
        <InlineNotice tone="info" title="An toàn mặc định">
          File được lưu dạng <code>LONGBLOB</code> với <code>is_active = 0</code> — việc upload <strong>không</strong> thay đổi model đang chạy.
          SHA-256 được tính phía máy chủ trước khi lưu.
        </InlineNotice>

        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="aim-file">File mô hình (.sav, tối đa {MAX_AI_MODEL_UPLOAD_MB} MB)</label>
          <div
            className={`aim-dropzone ${errors.file ? 'is-invalid' : ''} ${file ? 'has-file' : ''}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => { event.preventDefault(); pickFile(event.dataTransfer.files?.[0]); }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInputRef.current?.click(); } }}
          >
            {file ? (
              <>
                <strong>{file.name}</strong>
                <span>{formatBytes(file.size)} — bấm để chọn file khác</span>
              </>
            ) : (
              <>
                <strong>Kéo thả file .sav vào đây</strong>
                <span>hoặc bấm để chọn từ máy (xuất từ Colab bằng joblib.dump)</span>
              </>
            )}
            <input
              id="aim-file"
              ref={fileInputRef}
              type="file"
              accept=".sav"
              hidden
              onChange={(event) => pickFile(event.target.files?.[0])}
            />
          </div>
          {errors.file && <p className="aim-field-error">{errors.file}</p>}
        </div>

        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="aim-version">Phiên bản</label>
            <input id="aim-version" className={`admin-form-input ${errors.version ? 'is-invalid' : ''}`}
              value={form.version} onChange={onInput('version')} placeholder="mood-svm-v2" maxLength={64} />
            {errors.version && <p className="aim-field-error">{errors.version}</p>}
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="aim-algorithm">Thuật toán</label>
            <input id="aim-algorithm" className={`admin-form-input ${errors.algorithmName ? 'is-invalid' : ''}`}
              list="aim-algorithm-options" value={form.algorithmName} onChange={onInput('algorithmName')}
              placeholder="SVM-RBF" maxLength={64} />
            <datalist id="aim-algorithm-options">
              {ALGORITHM_SUGGESTIONS.map((name) => <option key={name} value={name} />)}
            </datalist>
            {errors.algorithmName && <p className="aim-field-error">{errors.algorithmName}</p>}
          </div>
        </div>

        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="aim-accuracy">Accuracy (0 – 1)</label>
            <input id="aim-accuracy" type="number" step="0.0001" min="0" max="1"
              className={`admin-form-input ${errors.accuracy ? 'is-invalid' : ''}`}
              value={form.accuracy} onChange={onInput('accuracy')} placeholder="0.8712" />
            {errors.accuracy
              ? <p className="aim-field-error">{errors.accuracy}</p>
              : (Number(form.accuracy) > 0 && Number(form.accuracy) < ACCURACY_TARGET
                ? <p className="aim-field-warn">Thấp hơn mục tiêu &gt; 85%.</p>
                : <p className="aim-field-hint">Mục tiêu Scikit-learn: &gt; 85%.</p>)}
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="aim-f1">
              F1-macro <span className="admin-form-label-optional">(tùy chọn)</span>
            </label>
            <input id="aim-f1" type="number" step="0.0001" min="0" max="1"
              className={`admin-form-input ${errors.f1Macro ? 'is-invalid' : ''}`}
              value={form.f1Macro} onChange={onInput('f1Macro')} placeholder="0.8420" />
            {errors.f1Macro ? <p className="aim-field-error">{errors.f1Macro}</p> : <p className="aim-field-hint">Mục tiêu F1-macro ≥ 0.82.</p>}
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="aim-sklearn">scikit-learn</label>
            <input id="aim-sklearn" className={`admin-form-input ${errors.sklearnVersion ? 'is-invalid' : ''}`}
              value={form.sklearnVersion} onChange={onInput('sklearnVersion')} maxLength={32} />
            {errors.sklearnVersion
              ? <p className="aim-field-error">{errors.sklearnVersion}</p>
              : (form.sklearnVersion.trim() !== PINNED_SKLEARN_VERSION
                ? <p className="aim-field-warn">Runtime ghim cứng {PINNED_SKLEARN_VERSION} — khác phiên bản có thể lỗi joblib.load.</p>
                : <p className="aim-field-hint">Khớp phiên bản ghim cứng của runtime.</p>)}
          </div>
        </div>

        <JsonField
          id="aim-schema"
          label="Lược đồ đặc trưng (feature_schema_json)"
          required
          value={form.featureSchemaJson}
          onChange={setField('featureSchemaJson')}
          error={errors.featureSchemaJson}
          placeholder='["tempo","spectral_centroid","spectral_bandwidth","rms_energy","zcr","mfcc_1", …]'
          hint="Mảng/Object JSON không rỗng — thứ tự cột phải khớp lúc huấn luyện và lúc trích xuất librosa (sr=22050, 30s giữa bài)."
        />

        <JsonField
          id="aim-confusion"
          label="Confusion Matrix (confusion_matrix_json)"
          value={form.confusionMatrixJson}
          onChange={setField('confusionMatrixJson')}
          error={errors.confusionMatrixJson}
          placeholder="[[120,8,3,4],[10,131,5,2],[2,6,128,9],[5,3,11,121]]"
          hint="Ma trận vuông 4×4, thứ tự hàng/cột: ENERGETIC, HAPPY_CHILL, SAD_BALLAD, FOCUS_ACOUSTIC."
        />

        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="aim-notes">
            Ghi chú <span className="admin-form-label-optional">(tùy chọn)</span>
          </label>
          <textarea id="aim-notes" className="admin-form-textarea" rows={3} maxLength={2000}
            value={form.notes} onChange={onInput('notes')}
            placeholder="Ví dụ: Retrain từ feedback sạch (is_poison_suspect = 0), bổ sung mẫu cho SAD_BALLAD." />
          {errors.notes && <p className="aim-field-error">{errors.notes}</p>}
        </div>

        {submitting && (
          <div className="aim-upload-progress">
            <div className="admin-progress"><div className="admin-progress-bar" style={{ width: `${progress}%` }} /></div>
            <span>{progress < 100 ? `Đang truyền multipart/form-data… ${progress}%` : 'Máy chủ đang tính SHA-256 và ghi LONGBLOB…'}</span>
          </div>
        )}
        {submitError && <InlineNotice tone="danger" title="Upload thất bại">{submitError}</InlineNotice>}
      </form>
    </Modal>
  );
}

function ConfirmActivateModal({ model, mode, busy, onCancel, onConfirm }) {
  const copy = {
    activate: {
      title: 'Kích hoạt nóng phiên bản mới',
      cta: 'Kích hoạt nóng',
      lead: 'Đây là hành động Cập nhật tri thức — ghi đè tri thức cũ trong RAM mà không sửa mã nguồn, không restart container.'
    },
    rollback: {
      title: 'Rollback về phiên bản cũ',
      cta: 'Rollback',
      lead: 'Phiên bản này cũ hơn bản đang chạy. Dùng khi bản mới cho kết quả kém hoặc người nghe phản hồi Chưa hợp tăng.'
    },
    reload: {
      title: 'Nạp lại model vào RAM',
      cta: 'Nạp lại vào RAM',
      lead: 'Đồng bộ lại RAM của ai-media-service với bản ghi is_active = 1 trong CSDL (tương tự cơ chế Auto-Reload).'
    }
  }[mode];

  return (
    <Modal
      title={copy.title}
      onClose={busy ? () => {} : onCancel}
      labelId="aim-confirm-title"
      footer={(
        <>
          <button type="button" className="admin-btn admin-btn-secondary" onClick={onCancel} disabled={busy}>Hủy</button>
          <button type="button" className="admin-btn admin-btn-primary" onClick={onConfirm} disabled={busy}>
            {busy ? 'Đang nạp vào RAM…' : copy.cta}
          </button>
        </>
      )}
    >
      <p className="aim-confirm-lead">{copy.lead}</p>
      <dl className="aim-confirm-meta">
        <div><dt>Phiên bản</dt><dd>{model.version}</dd></div>
        <div><dt>Thuật toán</dt><dd>{model.algorithm_name}</dd></div>
        <div><dt>Accuracy</dt><dd>{formatPercent(model.accuracy, 2)}</dd></div>
        <div><dt>SHA-256</dt><dd>{shortHash(model.model_sha256, 14)}</dd></div>
      </dl>
      <ol className="aim-steps">
        <li>media-core-service đọc <code>model_blob</code> và đối chiếu SHA-256.</li>
        <li>Đẩy sang ai-media-service qua <code>multipart/form-data</code> (<code>x-ai-media-secret</code>) để <code>joblib.load</code> vào RAM.</li>
        <li>Chỉ khi nạp RAM thành công mới đổi <code>is_active = 1</code> trong transaction — lỗi giữa chừng sẽ giữ nguyên bản cũ.</li>
      </ol>
    </Modal>
  );
}

function ModelsBlock({ models, runtime, onUpload, onRefresh, refreshing }) {
  const { notify } = useToast();
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null); // { model, mode }
  const [activating, setActivating] = useState(false);

  const activeModel = useMemo(() => models.find((model) => model.is_active) || null, [models]);
  const runtimeVersion = runtime?.loaded ? runtime.version : null;

  const actionFor = (model) => {
    if (model.is_active) {
      const needsReload = runtime?.reachable !== false && (!runtime?.loaded || runtimeVersion !== model.version);
      return needsReload ? 'reload' : null;
    }
    if (activeModel && new Date(model.created_at) < new Date(activeModel.created_at)) return 'rollback';
    return 'activate';
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setActivating(true);
    try {
      const result = await activateAiModel(confirm.model.id);
      notify({
        type: 'success',
        title: confirm.mode === 'rollback' ? 'Rollback thành công' : 'Đã nạp vào RAM',
        message: `Phiên bản ${result.model?.version || confirm.model.version} đang chạy trong ai-media-service (SHA-256 khớp).`
      });
      setConfirm(null);
      await onRefresh();
    } catch (err) {
      notify({
        type: 'error',
        title: 'Kích hoạt thất bại — giữ nguyên bản đang chạy',
        message: err.code ? `${err.message} (${err.code})` : err.message
      });
    } finally {
      setActivating(false);
    }
  };

  const copyHash = async (hash) => {
    const ok = await copyText(hash);
    notify({ type: ok ? 'success' : 'warning', message: ok ? 'Đã sao chép SHA-256' : 'Trình duyệt không cho phép sao chép' });
  };

  return (
    <section className="aim-card" aria-labelledby="aim-models-heading">
      <header className="aim-card-header">
        <div>
          <h2 className="aim-card-title" id="aim-models-heading">Phiên bản mô hình (.sav — LONGBLOB)</h2>
          <p className="aim-card-subtitle">
            Mỗi bản ghi lưu nhị phân .sav kèm SHA-256 trong <code>ai_model_versions</code>. Kích hoạt nóng và Rollback không cần sửa mã nguồn.
          </p>
        </div>
        <div className="aim-card-actions">
          <button type="button" className="admin-btn admin-btn-secondary" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Đang tải…' : '↻ Làm mới'}
          </button>
          <button type="button" className="admin-btn admin-btn-primary" onClick={onUpload}>
            <img src="/admin/admin-upload.svg" className="admin-btn-icon aim-icon-white" alt="" /> Upload .sav mới
          </button>
        </div>
      </header>

      {models.length === 0 ? (
        <div className="admin-empty-state">
          <div className="admin-empty-icon">∅</div>
          <h3 className="admin-empty-title">Chưa có phiên bản .sav nào</h3>
          <p className="admin-empty-description">
            Upload file .sav v1 (Pipeline MinMaxScaler + Classifier xuất từ Colab) rồi bấm Kích hoạt nóng để bật Smart Mood.
          </p>
          <button type="button" className="admin-btn admin-btn-primary" onClick={onUpload}>Upload phiên bản đầu tiên</button>
        </div>
      ) : (
        <div className="admin-table-wrapper aim-table-wrapper">
          <table className="admin-table aim-table">
            <thead>
              <tr>
                <th>Phiên bản</th>
                <th>Thuật toán</th>
                <th>Accuracy</th>
                <th>F1-macro</th>
                <th>Dung lượng</th>
                <th>SHA-256</th>
                <th>Tải lên</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model) => {
                const action = actionFor(model);
                const inRam = runtimeVersion === model.version;
                const meetsTarget = Number(model.accuracy) >= ACCURACY_TARGET;
                return (
                  <tr key={model.id} className={model.is_active ? 'aim-row-active' : ''}>
                    <td>
                      <div className="aim-version">{model.version}</div>
                      <div className="aim-sub">{model.file_name} · sklearn {model.sklearn_version}</div>
                    </td>
                    <td>{model.algorithm_name}</td>
                    <td>
                      <span className={`aim-metric ${meetsTarget ? 'is-good' : 'is-warn'}`}
                        title={meetsTarget ? 'Đạt mục tiêu > 85%' : 'Chưa đạt mục tiêu > 85%'}>
                        {formatPercent(model.accuracy, 2)}
                      </span>
                    </td>
                    <td>{formatPercent(model.f1_macro, 2)}</td>
                    <td>{formatBytes(model.file_size_bytes)}</td>
                    <td>
                      <button type="button" className="aim-hash-btn" onClick={() => copyHash(model.model_sha256)} title="Bấm để sao chép SHA-256 đầy đủ">
                        {shortHash(model.model_sha256, 8)}
                      </button>
                    </td>
                    <td>{formatDateTime(model.created_at)}</td>
                    <td>
                      <div className="aim-status-stack">
                        {model.is_active
                          ? <span className="admin-badge admin-badge--active"><span className="admin-badge-dot" style={{ background: '#10b981' }} />Active</span>
                          : <span className="admin-badge admin-badge--draft">Chưa kích hoạt</span>}
                        {inRam && <span className="aim-ram-pill">Đang trong RAM</span>}
                      </div>
                    </td>
                    <td>
                      <div className="aim-row-actions">
                        <button type="button" className="admin-btn admin-btn-secondary admin-btn-small" onClick={() => setDetail(model)}>
                          Chi tiết
                        </button>
                        {action === 'activate' && (
                          <button type="button" className="admin-btn admin-btn-primary admin-btn-small"
                            onClick={() => setConfirm({ model, mode: 'activate' })}>Kích hoạt nóng</button>
                        )}
                        {action === 'rollback' && (
                          <button type="button" className="admin-btn admin-btn-danger admin-btn-small"
                            onClick={() => setConfirm({ model, mode: 'rollback' })}>Rollback</button>
                        )}
                        {action === 'reload' && (
                          <button type="button" className="admin-btn admin-btn-success admin-btn-small"
                            onClick={() => setConfirm({ model, mode: 'reload' })}>Nạp lại vào RAM</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="aim-flow" aria-label="Vòng đời cập nhật tri thức">
        <span>Upload .sav v2</span><i>→</i>
        <span>Lưu LONGBLOB + SHA-256</span><i>→</i>
        <span>Kích hoạt nóng (nạp RAM)</span><i>→</i>
        <span>Không sửa mã nguồn</span>
      </div>

      {detail && <ModelDetailModal model={detail} onClose={() => setDetail(null)} />}
      {confirm && (
        <ConfirmActivateModal
          model={confirm.model}
          mode={confirm.mode}
          busy={activating}
          onCancel={() => setConfirm(null)}
          onConfirm={handleConfirm}
        />
      )}
    </section>
  );
}

/* ───────────────────────── Khối 2: Thống kê 4 phân khúc ───────────────────────── */

function SegmentCard({ segment }) {
  const meta = MOOD_META[segment.mood_label];
  const likes = Number(segment.likes || 0);
  const dislikes = Number(segment.dislikes || 0);
  const total = likes + dislikes;
  const likeRate = segment.like_rate === null || segment.like_rate === undefined ? null : Number(segment.like_rate);
  const enough = total >= MIN_SAMPLES_FOR_INSIGHT;
  const low = enough && likeRate !== null && likeRate < LOW_SATISFACTION_RATE;

  return (
    <article className={`aim-segment ${low ? 'is-low' : ''}`} style={{ '--mood-color': meta?.color }}>
      <header className="aim-segment-head">
        <div className="aim-segment-identity">
          <span className="aim-segment-badge">
            <span className="aim-segment-dot" aria-hidden="true" />
            <span>{segment.mood_label}</span>
          </span>
          <div className="aim-segment-name">{meta?.label || segment.mood_label}</div>
        </div>
        <span className="aim-segment-count">{segment.media_count} bài</span>
      </header>

      <div className="aim-segment-rate">
        <div className="aim-segment-rate-row">
          <strong>{likeRate === null ? '—' : formatPercent(likeRate, 1)}</strong>
          {enough && !low && (
            <span className="aim-segment-inline-ok" title={`Ổn định ở ngưỡng tham khảo ≥ ${Math.round(LOW_SATISFACTION_RATE * 100)}%`}>
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.6" />
                <path d="M6.2 10.2L8.8 12.8L13.8 7.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Ổn định</span>
            </span>
          )}
        </div>
        <span>LIKE / (LIKE + DISLIKE)</span>
      </div>

      <div className="aim-split-bar" role="img"
        aria-label={`${likes} lượt hợp gu, ${dislikes} lượt không hợp gu`}>
        {total > 0 ? (
          <>
            <div className="aim-split-like" style={{ width: `${(likes / total) * 100}%` }} />
            <div className="aim-split-dislike" style={{ width: `${(dislikes / total) * 100}%` }} />
          </>
        ) : <div className="aim-split-empty" />}
      </div>

      <dl className="aim-segment-nums">
        <div><dt>Hợp gu</dt><dd>{likes}</dd></div>
        <div><dt>Chưa hợp</dt><dd>{dislikes}</dd></div>
        <div><dt>Cờ poison</dt><dd className={segment.poison_suspect_count > 0 ? 'is-warn' : ''}>{segment.poison_suspect_count}</dd></div>
      </dl>

      <div className={`aim-segment-status ${!enough ? 'is-muted' : low ? 'is-danger' : 'is-good'}`}>
        {!enough && <span>Mới có {total} phản hồi sạch (cần ≥ {MIN_SAMPLES_FOR_INSIGHT})</span>}
        {low && <span>Dưới ngưỡng {Math.round(LOW_SATISFACTION_RATE * 100)}% — cần bổ sung mẫu &amp; retrain</span>}
        {enough && !low && (
          <>
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5 10.5L8.4 13.8L15 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Đạt ngưỡng tham khảo ≥ {Math.round(LOW_SATISFACTION_RATE * 100)}%</span>
          </>
        )}
      </div>
    </article>
  );
}

function StatsBlock({ stats, error, onRetry, loading, activeModel }) {
  const { notify } = useToast();
  const [exporting, setExporting] = useState('');

  const segments = useMemo(() => {
    const byMood = new Map((stats?.segments || []).map((item) => [item.mood_label, item]));
    return MOOD_LABELS.map((mood) => byMood.get(mood) || {
      mood_label: mood, media_count: 0, likes: 0, dislikes: 0,
      total_clean_feedback: 0, like_rate: null, poison_suspect_count: 0
    });
  }, [stats]);

  const totals = useMemo(() => {
    const likes = segments.reduce((sum, s) => sum + Number(s.likes || 0), 0);
    const dislikes = segments.reduce((sum, s) => sum + Number(s.dislikes || 0), 0);
    const poison = segments.reduce((sum, s) => sum + Number(s.poison_suspect_count || 0), 0);
    const clean = likes + dislikes;
    return { likes, dislikes, poison, clean, rate: clean > 0 ? likes / clean : null };
  }, [segments]);

  const weakest = useMemo(() => {
    const candidates = segments.filter((s) => (Number(s.likes) + Number(s.dislikes)) >= MIN_SAMPLES_FOR_INSIGHT && s.like_rate !== null);
    if (!candidates.length) return null;
    return candidates.reduce((min, s) => (Number(s.like_rate) < Number(min.like_rate) ? s : min));
  }, [segments]);

  const handleExport = async (format) => {
    setExporting(format);
    try {
      const { blob, filename } = await downloadAiFeedbackExport(format);
      triggerDownload(blob, filename);
      notify({ type: 'success', title: 'Đã xuất dữ liệu sạch', message: `${filename} chỉ gồm bản ghi is_poison_suspect = 0 — sẵn sàng để huấn luyện lại.` });
    } catch (err) {
      notify({ type: 'error', title: 'Không xuất được dữ liệu', message: err.message });
    } finally {
      setExporting('');
    }
  };

  if (loading && !stats) return <LoadingBlock text="Đang tải thống kê 4 phân khúc…" />;
  if (error && !stats) {
    return (
      <div className="admin-empty-state">
        <div className="admin-empty-icon">!</div>
        <h3 className="admin-empty-title">Không tải được thống kê</h3>
        <p className="admin-empty-description">{error}</p>
        <button type="button" className="admin-btn admin-btn-primary" onClick={onRetry}>Thử lại</button>
      </div>
    );
  }

  return (
    <>
      <section className="aim-card" aria-labelledby="aim-stats-heading">
        <header className="aim-card-header">
          <div>
            <h2 className="aim-card-title" id="aim-stats-heading">Công cụ đo lường từ xa — 4 phân khúc tâm trạng</h2>
            <p className="aim-card-subtitle">
              Tổng hợp Hợp gu / Chưa hợp theo <code>mood_context</code>. Chỉ tính bản ghi sạch (<code>is_poison_suspect = 0</code>).
            </p>
          </div>
          <div className="aim-card-actions">
            <button type="button" className="admin-btn admin-btn-secondary" onClick={onRetry} disabled={loading}>
              {loading ? 'Đang tải…' : '↻ Làm mới'}
            </button>
          </div>
        </header>

        <div className="aim-stat-grid">
          <StatTile label="Phản hồi sạch" value={totals.clean} hint={`${totals.likes} Hợp gu · ${totals.dislikes} Chưa hợp`} />
          <StatTile label="Tỷ lệ hài lòng chung" value={totals.rate === null ? '—' : formatPercent(totals.rate, 1)}
            hint="LIKE / (LIKE + DISLIKE)" tone={totals.rate !== null && totals.rate < LOW_SATISFACTION_RATE ? 'danger' : 'good'} />
          <StatTile label="Bản ghi nghi đầu độc" value={totals.poison} hint="Đã loại khỏi thống kê & CSV" tone={totals.poison > 0 ? 'warn' : 'default'} />
          <StatTile label="Bài AUDIO chưa có nhãn" value={stats?.uncategorized_audio_count ?? 0}
            hint="Dùng Phân tích lại ở trang sửa bài" tone={(stats?.uncategorized_audio_count || 0) > 0 ? 'warn' : 'default'} />
        </div>

        {weakest ? (
          <InlineNotice tone={Number(weakest.like_rate) < LOW_SATISFACTION_RATE ? 'warn' : 'info'} title="Phân bố lỗi theo phân khúc">
            Phân khúc yếu nhất hiện tại: <strong>{MOOD_META[weakest.mood_label]?.label}</strong> với tỷ lệ hài lòng {formatPercent(weakest.like_rate, 1)}.
            Accuracy tổng thể cao có thể che khuất lỗi cục bộ — đối chiếu thêm Recall của lớp này trong Confusion Matrix.
          </InlineNotice>
        ) : (
          <InlineNotice tone="info" title="Chưa đủ dữ liệu trực tuyến">
            Cần ≥ {MIN_SAMPLES_FOR_INSIGHT} phản hồi sạch mỗi phân khúc để so sánh trước/sau khi nạp .sav v2.
          </InlineNotice>
        )}

        <div className="aim-segment-grid">
          {segments.map((segment) => <SegmentCard key={segment.mood_label} segment={segment} />)}
        </div>
      </section>

      <BeforeAfterBlock segments={segments} activeModel={activeModel} />

      <div className="aim-two-col">
        <section className="aim-card" aria-labelledby="aim-export-heading">
          <h2 className="aim-card-title" id="aim-export-heading">Xuất dữ liệu sạch để retrain .sav v2</h2>
          <p className="aim-card-subtitle">
            Hệ thống <strong>không</strong> tự retrain đè .sav. Quy trình có kiểm duyệt của Admin:
          </p>
          <ol className="aim-steps">
            <li>Xem thống kê, xác định phân khúc có nhiều phản hồi Chưa hợp.</li>
            <li>Xuất CSV/JSON sạch (chỉ <code>is_poison_suspect = 0</code>).</li>
            <li>Nhóm ML bổ sung mẫu chuẩn &amp; huấn luyện lại ngoại tuyến (Colab).</li>
            <li>Upload .sav v2 → Kích hoạt nóng → đo lại tỷ lệ Hợp gu theo 4 phân khúc.</li>
          </ol>
          <div className="aim-export-actions">
            <button type="button" className="admin-btn admin-btn-primary" onClick={() => handleExport('csv')} disabled={Boolean(exporting)}>
              {exporting === 'csv' ? 'Đang xuất…' : 'Xuất CSV sạch'}
            </button>
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => handleExport('json')} disabled={Boolean(exporting)}>
              {exporting === 'json' ? 'Đang xuất…' : 'Xuất JSON'}
            </button>
          </div>
        </section>

        <section className="aim-card" aria-labelledby="aim-poison-heading">
          <h2 className="aim-card-title" id="aim-poison-heading">3 luật chống Data Poisoning</h2>
          <p className="aim-card-subtitle">Backend gắn cờ tự động khi người nghe spam nút Hợp gu / Chưa hợp; bản ghi bị gắn cờ không vào thống kê và CSV.</p>
          <ul className="aim-rule-list">
            {Object.entries(POISON_REASON_LABELS).map(([code, label]) => (
              <li key={code}><code>{code}</code><span>{label}</span></li>
            ))}
          </ul>
          <p className="aim-muted">Ngưỡng tin cậy mô hình: <strong>{MOOD_CONFIDENCE_THRESHOLD.toFixed(2)}</strong> — dưới ngưỡng, người nghe nhận Ghi đè tri thức thay vì gợi ý kNN.</p>
        </section>
      </div>
    </>
  );
}

/* ───────────── Đánh giá trực tuyến: so sánh trước / sau khi nạp .sav v2 ───────────── */

const BASELINE_KEY = 'ksquare.aim.onlineBaseline';

function readBaseline() {
  try {
    const raw = window.localStorage.getItem(BASELINE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && Array.isArray(parsed.segments) ? parsed : null;
  } catch {
    return null;
  }
}

function writeBaseline(value) {
  try {
    if (value) window.localStorage.setItem(BASELINE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(BASELINE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Số liệu thống kê của backend là LŨY KẾ. Để đo đúng "trước/sau":
 *  - Giai đoạn A (trước): lũy kế tại thời điểm Admin bấm "Lưu mốc" (ngay trước khi kích hoạt v2).
 *  - Giai đoạn B (sau):   lũy kế hiện tại − mốc A (chỉ phản hồi phát sinh sau khi nạp v2).
 */
function buildComparison(baseline, segments) {
  const before = new Map((baseline?.segments || []).map((item) => [item.mood_label, item]));
  return MOOD_LABELS.map((mood) => {
    const now = segments.find((item) => item.mood_label === mood) || {};
    const b = before.get(mood) || {};
    const aLikes = Number(b.likes || 0);
    const aDislikes = Number(b.dislikes || 0);
    const bLikes = Math.max(0, Number(now.likes || 0) - aLikes);
    const bDislikes = Math.max(0, Number(now.dislikes || 0) - aDislikes);
    const aTotal = aLikes + aDislikes;
    const bTotal = bLikes + bDislikes;
    const aRate = aTotal > 0 ? aLikes / aTotal : null;
    const bRate = bTotal > 0 ? bLikes / bTotal : null;
    return {
      mood,
      aLikes, aDislikes, aTotal, aRate,
      bLikes, bDislikes, bTotal, bRate,
      delta: aRate !== null && bRate !== null ? bRate - aRate : null,
      enough: aTotal >= MIN_SAMPLES_FOR_INSIGHT && bTotal >= MIN_SAMPLES_FOR_INSIGHT
    };
  });
}

function comparisonToCsv(baseline, activeVersion, rows) {
  const head = ['mood_label', `truoc_${baseline.version || 'v1'}_like`, 'truoc_dislike', 'truoc_like_rate',
    `sau_${activeVersion || 'v2'}_like`, 'sau_dislike', 'sau_like_rate', 'chenh_lech_diem_phan_tram', 'du_mau'];
  const pct = (value) => (value === null ? '' : (value * 100).toFixed(2));
  const lines = rows.map((r) => [
    r.mood, r.aLikes, r.aDislikes, pct(r.aRate), r.bLikes, r.bDislikes, pct(r.bRate),
    r.delta === null ? '' : (r.delta * 100).toFixed(2), r.enough ? 'yes' : 'no'
  ].join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\n')}\n`;
}

function BeforeAfterBlock({ segments, activeModel }) {
  const { notify } = useToast();
  const [baseline, setBaseline] = useState(() => readBaseline());
  const activeVersion = activeModel?.version || '';

  const rows = useMemo(() => (baseline ? buildComparison(baseline, segments) : []), [baseline, segments]);
  const sameVersion = Boolean(baseline && activeVersion && baseline.version === activeVersion);
  const totals = useMemo(() => rows.reduce((acc, r) => ({
    aLikes: acc.aLikes + r.aLikes, aTotal: acc.aTotal + r.aTotal,
    bLikes: acc.bLikes + r.bLikes, bTotal: acc.bTotal + r.bTotal
  }), { aLikes: 0, aTotal: 0, bLikes: 0, bTotal: 0 }), [rows]);

  const saveBaseline = () => {
    const snapshot = {
      version: activeVersion || 'unknown',
      savedAt: new Date().toISOString(),
      segments: segments.map((item) => ({
        mood_label: item.mood_label,
        likes: Number(item.likes || 0),
        dislikes: Number(item.dislikes || 0)
      }))
    };
    if (!writeBaseline(snapshot)) {
      notify({ type: 'error', title: 'Không lưu được mốc', message: 'Trình duyệt đang chặn lưu trữ cục bộ (chế độ riêng tư?).' });
      return;
    }
    setBaseline(snapshot);
    notify({ type: 'success', title: 'Đã lưu mốc "trước"', message: `Lũy kế hiện tại của ${snapshot.version} được dùng làm giai đoạn A. Hãy kích hoạt .sav v2 rồi để người nghe tiếp tục đánh giá.` });
  };

  const clearBaseline = () => {
    writeBaseline(null);
    setBaseline(null);
  };

  const exportCsv = () => {
    const blob = new Blob([comparisonToCsv(baseline, activeVersion, rows)], { type: 'text/csv;charset=utf-8' });
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    triggerDownload(blob, `ksquare-online-before-after-${stamp}.csv`);
  };

  const overall = (likes, total) => (total > 0 ? formatPercent(likes / total, 1) : '—');

  return (
    <section className="aim-card" aria-labelledby="aim-ba-heading">
      <header className="aim-card-header">
        <div>
          <h2 className="aim-card-title" id="aim-ba-heading">Đánh giá trực tuyến — trước / sau khi nạp .sav v2</h2>
          <p className="aim-card-subtitle">
            Số liệu của hệ thống là <strong>lũy kế</strong>, nên cần lưu một mốc ngay trước khi kích hoạt v2.
            Giai đoạn sau = lũy kế hiện tại − mốc đã lưu (chỉ tính phản hồi phát sinh sau khi nạp v2).
          </p>
        </div>
        <div className="aim-card-actions">
          <button type="button" className="admin-btn admin-btn-primary" onClick={saveBaseline} disabled={!activeModel}>
            {baseline ? 'Lưu lại mốc mới' : 'Lưu mốc "trước v2"'}
          </button>
          {baseline && (
            <>
              <button type="button" className="admin-btn admin-btn-secondary" onClick={exportCsv}>Xuất CSV so sánh</button>
              <button type="button" className="admin-btn admin-btn-secondary" onClick={clearBaseline}>Xóa mốc</button>
            </>
          )}
        </div>
      </header>

      {!baseline ? (
        <InlineNotice tone="info" title="Chưa có mốc so sánh">
          Quy trình: (1) khi đang chạy v1, bấm <strong>Lưu mốc "trước v2"</strong> → (2) Upload &amp; Kích hoạt nóng v2 ở tab Phiên bản →
          (3) để người nghe tiếp tục đánh giá Hợp gu / Chưa hợp → (4) quay lại tab này để xem so sánh.
        </InlineNotice>
      ) : (
        <>
          <p className="aim-muted">
            Mốc lưu lúc {new Date(baseline.savedAt).toLocaleString('vi-VN')} · phiên bản tại mốc: <strong>{baseline.version}</strong> ·
            phiên bản đang active: <strong>{activeVersion || '—'}</strong>
          </p>
          {sameVersion && (
            <InlineNotice tone="warn" title="Phiên bản active chưa đổi">
              Vẫn đang chạy {activeVersion}, nên giai đoạn "sau" chỉ là phản hồi tiếp theo của chính phiên bản này. Hãy kích hoạt v2 trước khi đọc kết luận.
            </InlineNotice>
          )}

          <div className="aim-table-wrapper admin-table-container">
            <table className="admin-table aim-table">
              <thead>
                <tr>
                  <th>Phân khúc</th>
                  <th>Trước ({baseline.version})</th>
                  <th>Sau ({activeVersion || 'v2'})</th>
                  <th>Chênh lệch</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.mood}>
                    <td><span className="aim-ba-dot" style={{ background: MOOD_META[row.mood]?.color }} />{MOOD_META[row.mood]?.label}</td>
                    <td>
                      <strong>{row.aRate === null ? '—' : formatPercent(row.aRate, 1)}</strong>
                      <span className="aim-ba-n"> ({row.aLikes} hợp / {row.aDislikes} chưa hợp)</span>
                    </td>
                    <td>
                      <strong>{row.bRate === null ? '—' : formatPercent(row.bRate, 1)}</strong>
                      <span className="aim-ba-n"> ({row.bLikes} hợp / {row.bDislikes} chưa hợp)</span>
                    </td>
                    <td>
                      {row.delta === null ? '—' : (
                        <span className={`aim-ba-delta ${row.delta >= 0 ? 'is-up' : 'is-down'}`}>
                          {row.delta >= 0 ? '▲ +' : '▼ '}{(row.delta * 100).toFixed(1)} điểm %
                        </span>
                      )}
                      {!row.enough && row.delta !== null && <span className="aim-ba-n"> (mẫu &lt; {MIN_SAMPLES_FOR_INSIGHT})</span>}
                    </td>
                  </tr>
                ))}
                <tr className="aim-ba-total">
                  <td><strong>Toàn hệ thống</strong></td>
                  <td><strong>{overall(totals.aLikes, totals.aTotal)}</strong><span className="aim-ba-n"> {totals.aTotal} phản hồi</span></td>
                  <td><strong>{overall(totals.bLikes, totals.bTotal)}</strong><span className="aim-ba-n"> {totals.bTotal} phản hồi</span></td>
                  <td>
                    {totals.aTotal > 0 && totals.bTotal > 0
                      ? `${((totals.bLikes / totals.bTotal - totals.aLikes / totals.aTotal) * 100).toFixed(1)} điểm %`
                      : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="aim-muted">
            Chỉ tính bản ghi sạch (<code>is_poison_suspect = 0</code>). Phân khúc có dưới {MIN_SAMPLES_FOR_INSIGHT} phản hồi ở một giai đoạn chỉ mang tính tham khảo — không nên kết luận "v2 tốt hơn" từ mẫu quá nhỏ.
          </p>
        </>
      )}
    </section>
  );
}

/* ───────────────────────── Khối 3: Bảo trì ───────────────────────── */

const MAINTENANCE_COMPARE = [
  {
    id: 'maintenance',
    title: 'Bảo trì (Maintenance)',
    what: 'Dọn file tạm phát sinh khi nạp BLOB / xử lý audio, dọn & xoay log phình to, tối ưu chỉ mục và truy vấn media_core_db.',
    how: 'Bấm nút Bảo trì ở trang này.',
    code: 'Không đổi mã nguồn, không đổi tri thức.',
    current: true
  },
  {
    id: 'bugfix',
    title: 'Sửa lỗi (Bug Fix)',
    what: 'Vá mã nguồn khi logic sai hoặc dịch vụ crash.',
    how: 'Lập trình viên sửa code, build lại và deploy.',
    code: 'Có đổi mã nguồn.'
  },
  {
    id: 'knowledge',
    title: 'Cập nhật tri thức (Knowledge Upgrade)',
    what: 'Nạp bản ghi LONGBLOB .sav v2 mới và Kích hoạt nóng để ghi đè tri thức cũ trong RAM.',
    how: 'Tab "Phiên bản .sav" → Upload → Kích hoạt nóng.',
    code: 'Không đổi mã nguồn, có đổi tri thức.',
    goto: 'models'
  }
];

function renderResultValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function MaintenanceResult({ result }) {
  const ai = result.ai_service_cleanup || {};
  const aiOk = String(ai.status || '').toUpperCase() === 'COMPLETED';
  const extraAiEntries = Object.entries(ai).filter(([key]) => key !== 'status' && key !== 'reason');
  const tables = Array.isArray(result.analyzed_tables) ? result.analyzed_tables : [];

  return (
    <div className="aim-result">
      <div className="aim-result-head">
        <strong>Kết quả lần chạy</strong>
        <span>{formatDateTime(result.executed_at)}</span>
      </div>
      <div className="aim-result-grid">
        <div className="aim-result-item">
          <span>File tạm media-core đã dọn</span>
          <strong>{Number(result.media_core_temp_files_removed || 0)}</strong>
        </div>
        <div className="aim-result-item">
          <span>Dọn dẹp ai-media-service</span>
          <strong className={aiOk ? 'is-good' : 'is-warn'}>{aiOk ? 'COMPLETED' : (ai.status || 'SKIPPED')}</strong>
          {!aiOk && ai.reason && <em>{ai.reason}</em>}
        </div>
      </div>
      <div className="aim-result-tables">
        <span>Bảng đã phân tích &amp; tối ưu chỉ mục:</span>
        {tables.length ? tables.map((table) => <code key={table}>{table}</code>) : <em>—</em>}
      </div>
      {extraAiEntries.length > 0 && (
        <dl className="aim-result-extra">
          {extraAiEntries.map(([key, value]) => (
            <div key={key}><dt>{key}</dt><dd>{renderResultValue(value)}</dd></div>
          ))}
        </dl>
      )}
      {!aiOk && (
        <InlineNotice tone="warn" title="ai-media-service chưa dọn được">
          Phần dọn dẹp phía AI được thực hiện best-effort. Kiểm tra container ai-media-service đang chạy rồi chạy lại nếu cần.
        </InlineNotice>
      )}
    </div>
  );
}

function MaintenanceBlock({ onGoModels }) {
  const { notify } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState([]);

  const handleRun = async () => {
    setRunning(true);
    try {
      const result = await runAiMaintenance();
      setHistory((items) => [result, ...items].slice(0, 5));
      setConfirming(false);
      notify({ type: 'success', title: 'Bảo trì hoàn tất', message: `Đã dọn ${Number(result.media_core_temp_files_removed || 0)} file tạm và tối ưu chỉ mục media_core_db.` });
    } catch (err) {
      notify({ type: 'error', title: 'Bảo trì thất bại', message: err.code ? `${err.message} (${err.code})` : err.message });
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <section className="aim-card" aria-labelledby="aim-maint-heading">
        <header className="aim-card-header">
          <div>
            <h2 className="aim-card-title" id="aim-maint-heading">Bảo trì hệ thống thông minh</h2>
            <p className="aim-card-subtitle">Phân biệt rạch ròi 3 loại tác vụ vận hành.</p>
          </div>
        </header>
        <div className="aim-compare">
          {MAINTENANCE_COMPARE.map((item) => (
            <article key={item.id} className={`aim-compare-card ${item.current ? 'is-current' : ''}`}>
              {item.current && <span className="aim-compare-tag">Trang này thực thi</span>}
              <h3>{item.title}</h3>
              <p>{item.what}</p>
              <dl>
                <div><dt>Thực hiện</dt><dd>{item.how}</dd></div>
                <div><dt>Mã nguồn / tri thức</dt><dd>{item.code}</dd></div>
              </dl>
              {item.goto && (
                <button type="button" className="aim-link-btn" onClick={onGoModels}>Đi tới Phiên bản .sav →</button>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="aim-card" aria-labelledby="aim-run-heading">
        <header className="aim-card-header">
          <div>
            <h2 className="aim-card-title" id="aim-run-heading">Chạy Bảo trì</h2>
            <p className="aim-card-subtitle">Có thể chạy khi hệ thống đang phục vụ; không ảnh hưởng model trong RAM.</p>
          </div>
          <div className="aim-card-actions">
            <button type="button" className="admin-btn admin-btn-primary" onClick={() => setConfirming(true)} disabled={running}>
              <img src="/admin/admin-retry.svg" className="admin-btn-icon aim-icon-white" alt="" /> Bảo trì
            </button>
          </div>
        </header>

        <ul className="aim-task-list">
          <li><span className="aim-task-no">1</span><div><strong>Dọn file tạm</strong><p>Xóa file upload/BLOB tạm còn sót trong thư mục tạm của media-core-service và /app/input/jobs, /tmp của ai-media-service.</p></div></li>
          <li><span className="aim-task-no">2</span><div><strong>Xoay log AI</strong><p>Cắt/xoay file log cũ của ai-media-service, trả báo cáo dung lượng giải phóng.</p></div></li>
          <li><span className="aim-task-no">3</span><div><strong>Tối ưu chỉ mục</strong><p>Phân tích lại <code>media_items</code>, <code>recommendation_feedback</code>, <code>ai_model_versions</code> để bộ tối ưu truy vấn chọn plan tốt.</p></div></li>
        </ul>

        {history.length === 0
          ? <p className="aim-muted aim-history-empty">Chưa có lần chạy nào trong phiên làm việc này.</p>
          : (
            <div className="aim-history">
              <MaintenanceResult result={history[0]} />
              {history.length > 1 && (
                <div className="aim-history-list">
                  <h3 className="aim-subtitle">Các lần chạy trước (phiên hiện tại)</h3>
                  <ul>
                    {history.slice(1).map((item) => (
                      <li key={item.executed_at}>
                        <span>{formatDateTime(item.executed_at)}</span>
                        <span>{Number(item.media_core_temp_files_removed || 0)} file tạm</span>
                        <span>AI: {item.ai_service_cleanup?.status || '—'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
      </section>

      {confirming && (
        <Modal
          title="Xác nhận chạy Bảo trì"
          onClose={running ? () => {} : () => setConfirming(false)}
          labelId="aim-maint-confirm-title"
          footer={(
            <>
              <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setConfirming(false)} disabled={running}>Hủy</button>
              <button type="button" className="admin-btn admin-btn-primary" onClick={handleRun} disabled={running}>
                {running ? 'Đang bảo trì…' : 'Chạy Bảo trì'}
              </button>
            </>
          )}
        >
          <p className="aim-confirm-lead">
            Hệ thống sẽ dọn file tạm, xoay log AI và tối ưu chỉ mục media_core_db. Thao tác không thay đổi mã nguồn và không đổi model đang kích hoạt.
          </p>
        </Modal>
      )}
    </>
  );
}

/* ───────────────────────── Trang chính ───────────────────────── */

function AdminAIModels() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = TABS.some((tab) => tab.id === requestedTab) ? requestedTab : 'models';

  const [models, setModels] = useState([]);
  const [runtime, setRuntime] = useState(null);
  const [modelsError, setModelsError] = useState('');
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const loadAll = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    const [modelsResult, statsResult] = await Promise.allSettled([listAiModels(), getAiSegmentStats()]);

    if (modelsResult.status === 'fulfilled') {
      setModels(modelsResult.value.models);
      setRuntime(modelsResult.value.runtime);
      setModelsError('');
    } else {
      setModelsError(modelsResult.reason?.message || 'Không tải được danh sách phiên bản');
    }
    if (statsResult.status === 'fulfilled') {
      setStats(statsResult.value);
      setStatsError('');
    } else {
      setStatsError(statsResult.reason?.message || 'Không tải được thống kê');
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const activeModel = useMemo(() => models.find((model) => model.is_active) || null, [models]);
  const existingVersions = useMemo(() => models.map((model) => model.version), [models]);

  const selectTab = (tab) => setSearchParams(tab === 'models' ? {} : { tab }, { replace: true });

  const handleUploaded = async () => {
    setUploadOpen(false);
    selectTab('models');
    await loadAll({ silent: true });
  };

  const cleanFeedback = stats ? stats.segments.reduce((sum, s) => sum + Number(s.likes || 0) + Number(s.dislikes || 0), 0) : null;
  const poisonFeedback = stats
    ? (stats.poisoning?.total_suspects ?? stats.segments.reduce((sum, s) => sum + Number(s.poison_suspects || 0), 0))
    : null;
  const likeTotal = stats ? stats.segments.reduce((sum, s) => sum + Number(s.likes || 0), 0) : 0;
  const satisfactionPct = cleanFeedback > 0 ? `${Math.round((likeTotal / cleanFeedback) * 100)}%` : '—';

  return (
    <div className="aim-page">
      <div className="aim-page-head">
        <div>
          <h1 className="admin-page-title">Trung Tâm Quản Trị Smart Mood AI</h1>
          <p className="admin-page-subtitle">
            Quản lý phiên bản mô hình phân loại tâm trạng (.sav), theo dõi độ hài lòng người nghe theo 4 phân khúc, lọc chống đầu độc dữ liệu và bảo trì hệ thống.
          </p>
        </div>
      </div>

      {loading ? (
        <LoadingBlock text="Đang tải trạng thái mô hình AI…" />
      ) : (
        <>
          {modelsError ? (
            <InlineNotice tone="danger" title="Không đọc được dữ liệu mô hình">
              {modelsError}{' '}
              <button type="button" className="aim-link-btn" onClick={() => loadAll()}>Thử lại</button>
            </InlineNotice>
          ) : (
            <RuntimeStatus runtime={runtime} activeModel={activeModel} />
          )}

          <div className="aim-overview-banner">
            <div className="aim-overview-kpis">
              <div className="aim-kpi">
                <span className="aim-kpi__label">Mô hình đang chạy</span>
                <span className="aim-kpi__value">{activeModel?.version || 'Chưa bật'}</span>
                <span className="aim-kpi__sub">
                  {activeModel ? `${activeModel.algorithm_name} · ${models.length} bản đã lưu` : 'Hãy kích hoạt một bản .sav'}
                </span>
              </div>
              <div className="aim-kpi">
                <span className="aim-kpi__label">Độ chính xác (Accuracy / F1)</span>
                <span className="aim-kpi__value">
                  {activeModel ? formatPercent(activeModel.accuracy, 2) : '—'}
                </span>
                <span className="aim-kpi__sub">
                  F1-macro: {activeModel ? formatPercent(activeModel.f1_macro, 2) : '—'} · Mục tiêu &gt; 85%
                </span>
              </div>
              <div className="aim-kpi">
                <span className="aim-kpi__label">Tỷ lệ hài lòng gợi ý</span>
                <span className="aim-kpi__value">{satisfactionPct}</span>
                <span className="aim-kpi__sub">
                  {cleanFeedback ?? 0} phản hồi sạch ({likeTotal} Hợp gu)
                </span>
              </div>
              <div className="aim-kpi">
                <span className="aim-kpi__label">Bộ lọc chống đầu độc</span>
                <span className="aim-kpi__value">{poisonFeedback ?? 0} mẫu bị chặn</span>
                <span className="aim-kpi__sub">Tự động tách spam cooldown / burst / flip</span>
              </div>
            </div>

            <div className="aim-flow-steps">
              <div className="aim-flow-step">
                <span className="aim-flow-step__num">1</span>
                <div>
                  <strong>Thu thập &amp; Lọc phản hồi</strong>
                  Người nghe bấm Hợp gu / Chưa hợp; hệ thống tự động gắn cờ nghi đầu độc để giữ tập dữ liệu sạch.
                </div>
              </div>
              <div className="aim-flow-step">
                <span className="aim-flow-step__num">2</span>
                <div>
                  <strong>Xuất CSV sạch &amp; Huấn luyện lại</strong>
                  Vào tab <em>Thống kê 4 phân khúc</em> để xuất CSV sạch, huấn luyện mô hình <code>.sav</code> mới và kiểm tra Confusion Matrix.
                </div>
              </div>
              <div className="aim-flow-step">
                <span className="aim-flow-step__num">3</span>
                <div>
                  <strong>Kích hoạt nóng &amp; Rollback</strong>
                  Upload bản <code>.sav</code> ở tab <em>Phiên bản .sav</em> rồi bấm <em>Kích hoạt nóng</em> hoặc <em>Rollback</em> không cần khởi động lại server.
                </div>
              </div>
            </div>
          </div>

          <div className="admin-tabs" role="tablist" aria-label="Khối quản trị Smart Mood">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`aim-tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls={`aim-panel-${tab.id}`}
                className={`admin-tab ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => selectTab(tab.id)}
              >
                {tab.label}
                {tab.id === 'models' && <span className="admin-tab-badge">{models.length}</span>}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`aim-panel-${activeTab}`} aria-labelledby={`aim-tab-${activeTab}`}>
            {activeTab === 'models' && (
              modelsError
                ? null
                : (
                  <ModelsBlock
                    models={models}
                    runtime={runtime}
                    onUpload={() => setUploadOpen(true)}
                    onRefresh={() => loadAll({ silent: true })}
                    refreshing={refreshing}
                  />
                )
            )}
            {activeTab === 'stats' && (
              <StatsBlock stats={stats} error={statsError} loading={refreshing} activeModel={activeModel} onRetry={() => loadAll({ silent: true })} />
            )}
            {activeTab === 'maintenance' && <MaintenanceBlock onGoModels={() => selectTab('models')} />}
          </div>
        </>
      )}

      {uploadOpen && (
        <UploadModelModal
          existingVersions={existingVersions}
          onClose={() => setUploadOpen(false)}
          onUploaded={handleUploaded}
        />
      )}
    </div>
  );
}

export default AdminAIModels;
