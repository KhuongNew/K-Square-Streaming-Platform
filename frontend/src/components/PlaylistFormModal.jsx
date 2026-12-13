import { useEffect, useState } from 'react';

export default function PlaylistFormModal({
  isOpen,
  onClose,
  onSubmit,
  isLoading,
  initialData = null
}) {
  const isEdit = Boolean(initialData);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('PRIVATE');
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!isOpen) return;
    setName(initialData?.name || '');
    setDescription(initialData?.description || '');
    setVisibility(initialData?.visibility || 'PRIVATE');
    setErrors({});
  }, [isOpen, initialData]);

  const validate = () => {
    const newErrors = {};
    if (!name.trim()) {
      newErrors.name = 'Tên playlist không được để trống';
    } else if (name.length > 100) {
      newErrors.name = 'Tên playlist tối đa 100 ký tự';
    }
    if (description.length > 500) {
      newErrors.description = 'Mô tả tối đa 500 ký tự';
    }
    return newErrors;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const newErrors = validate();
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    onSubmit({
      name: name.trim(),
      description: description.trim(),
      visibility
    });
  };

  if (!isOpen) return null;

  return (
    <div className="pl-modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="pl-modal-title">
      <div className="pl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pl-modal__header">
          <h2 id="pl-modal-title">{isEdit ? 'Chỉnh sửa Playlist' : 'Tạo Playlist Mới'}</h2>
          <button
            type="button"
            className="pl-modal__close"
            onClick={onClose}
            disabled={isLoading}
            aria-label="Đóng hộp thoại"
          >
            ×
          </button>
        </div>

        <form className="pl-modal__form" onSubmit={handleSubmit}>
          <div className="pl-form-group">
            <label className="pl-label" htmlFor="playlist-form-name">Tên Playlist *</label>
            <input
              id="playlist-form-name"
              type="text"
              className={`pl-input ${errors.name ? 'pl-input--error' : ''}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nhập tên playlist"
              maxLength={100}
              disabled={isLoading}
            />
            {errors.name && <p className="pl-error">{errors.name}</p>}
            <p className="pl-char-count">{name.length}/100</p>
          </div>

          <div className="pl-form-group">
            <label className="pl-label" htmlFor="playlist-form-desc">Mô Tả</label>
            <textarea
              id="playlist-form-desc"
              className={`pl-textarea ${errors.description ? 'pl-input--error' : ''}`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Nhập mô tả (tùy chọn)"
              maxLength={500}
              rows={4}
              disabled={isLoading}
            />
            {errors.description && <p className="pl-error">{errors.description}</p>}
            <p className="pl-char-count">{description.length}/500</p>
          </div>

          <div className="pl-form-group">
            <label className="pl-label" htmlFor="playlist-form-visibility">Chế độ hiển thị</label>
            <select
              id="playlist-form-visibility"
              className="pl-select"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              disabled={isLoading}
            >
              <option value="PRIVATE">Riêng tư (Chỉ bạn)</option>
              <option value="PUBLIC">Công khai (Mọi người)</option>
            </select>
          </div>

          <div className="pl-modal__actions">
            <button type="button" className="pl-btn pl-btn--outline" onClick={onClose} disabled={isLoading}>
              Hủy
            </button>
            <button type="submit" className="pl-btn pl-btn--pink" disabled={isLoading}>
              {isLoading ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Tạo Playlist'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
