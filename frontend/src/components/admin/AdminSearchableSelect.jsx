import { useMemo, useState } from 'react';

export default function AdminSearchableSelect({
  label,
  value,
  options,
  placeholder = 'Search...',
  emptyLabel = 'No results',
  onChange
}) {
  const [query, setQuery] = useState('');
  const selected = options.find((option) => String(option.value) === String(value));
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options.slice(0, 20);
    return options
      .filter((option) => option.label.toLowerCase().includes(normalized))
      .slice(0, 20);
  }, [options, query]);

  return (
    <div className="admin-form-group admin-searchable-select">
      <label className="admin-form-label">{label}</label>
      <input
        type="search"
        className="admin-form-input"
        placeholder={selected ? selected.label : placeholder}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {selected && (
        <div className="admin-selected-pill">
          <span>{selected.label}</span>
          <button type="button" onClick={() => onChange('')}>Remove</button>
        </div>
      )}
      <div className="admin-select-results">
        {filtered.length === 0 && <div className="admin-select-empty">{emptyLabel}</div>}
        {filtered.map((option) => (
          <button
            key={option.value}
            type="button"
            className={String(option.value) === String(value) ? 'active' : ''}
            onClick={() => {
              onChange(String(option.value));
              setQuery('');
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
