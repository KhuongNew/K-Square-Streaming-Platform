import { useMemo } from 'react';
import { scrollToTop } from '../../utils/scroll';

export default function AdminPagination({
  currentPage,
  totalItems,
  itemsPerPage,
  itemLabel = 'items',
  onPageChange,
  onPageSizeChange
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = [1];
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    if (start > 2) pages.push('left-ellipsis');
    for (let p = start; p <= end; p += 1) pages.push(p);
    if (end < totalPages - 1) pages.push('right-ellipsis');
    pages.push(totalPages);
    return pages;
  }, [currentPage, totalPages]);

  const goTo = (page) => {
    const safe = Math.min(Math.max(1, page), totalPages);
    if (safe === currentPage) return;
    onPageChange(safe);
    scrollToTop('smooth');
  };

  const from = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const to = Math.min(currentPage * itemsPerPage, totalItems);

  return (
    <div style={{ marginTop: '18px' }}>
      {totalPages > 1 && (
        <div className="admin-pagination" style={{ flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            className="admin-pagination-btn"
            disabled={currentPage <= 1}
            onClick={() => goTo(currentPage - 1)}
          >
            ← Prev
          </button>
          {pageNumbers.map((item) => (
            typeof item === 'string' ? (
              <span
                key={item}
                style={{ padding: '0 6px', color: 'var(--text-light)', userSelect: 'none' }}
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={`admin-pagination-btn ${currentPage === item ? 'active' : ''}`}
                onClick={() => goTo(item)}
              >
                {item}
              </button>
            )
          ))}
          <button
            type="button"
            className="admin-pagination-btn"
            disabled={currentPage >= totalPages}
            onClick={() => goTo(currentPage + 1)}
          >
            Next →
          </button>
        </div>
      )}

      <div style={{
        marginTop: '12px',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '14px',
        flexWrap: 'wrap',
        fontSize: '13px',
        color: 'var(--text-light)'
      }}>
        <span>
          Showing <strong>{from.toLocaleString()}</strong> to <strong>{to.toLocaleString()}</strong> of{' '}
          <strong>{totalItems.toLocaleString()}</strong> {itemLabel} (Page {currentPage}/{totalPages})
        </span>
        {onPageSizeChange && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>Per page:</span>
            <select
              className="admin-form-select"
              value={itemsPerPage}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              style={{ width: 'auto', padding: '4px 8px', fontSize: '12px' }}
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
