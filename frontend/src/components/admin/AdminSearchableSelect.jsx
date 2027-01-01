import { useMemo, useState } from 'react';

function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export default function AdminSearchableSelect({
  label,
  value,
  options,
  placeholder = 'Search...',
  emptyLabel = 'No results',
  onChange
}) {
  const [query, setQuery] = useState('');
  const indexed = useMemo(
    () => options.map((option) => ({
      ...option,
      _norm: normalizeSearch(option.label)
    })),
    [options]
  );
  const selected = useMemo(
    () => indexed.find((option) => String(option.value) === String(value)),
    [indexed, value]
  );
  const filtered = useMemo(() => {
    const normalized = normalizeSearch(query);
    if (!normalized) return indexed.slice(0, 30);
    return indexed
      .filter((option) => option._norm.includes(normalized))
      .slice(0, 30);
  }, [indexed, query]);

  return (
    <div className="admin-form-group admin-searchable-select">
      {label && <label className="admin-form-label">{label}</label>}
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
