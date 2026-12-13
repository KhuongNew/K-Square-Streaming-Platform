import { useRef } from 'react';

export default function AdminDatePicker({ label, name, value, onChange }) {
  const inputRef = useRef(null);

  const openPicker = () => {
    if (inputRef.current?.showPicker) {
      inputRef.current.showPicker();
    } else {
      inputRef.current?.focus();
    }
  };

  return (
    <div className="admin-form-group">
      <label className="admin-form-label" htmlFor={name}>{label}</label>
      <div className="admin-date-picker">
        <input
          ref={inputRef}
          id={name}
          type="date"
          name={name}
          className="admin-form-input"
          value={value}
          onChange={onChange}
        />
        <button type="button" className="admin-date-button" onClick={openPicker} aria-label={`Open ${label} calendar`}>
          <img src="/admin/admin-clock.svg" alt="" width="16" height="16" />
        </button>
      </div>
    </div>
  );
}
