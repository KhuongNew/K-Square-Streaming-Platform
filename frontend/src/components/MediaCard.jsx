import { Link } from 'react-router-dom';

import { resolveApiUrl } from '../services/apiClient';
import { formatDuration, labelFromEnum } from '../utils/formatters';

function MediaCard({ item }) {
  return (
    <article className="media-card">
      <Link className="media-cover-link" to={`/media/${item.id}`} aria-label={`Open ${item.title}`}>
        {item.cover_url ? (
          <img className="media-cover" src={resolveApiUrl(item.cover_url)} alt="" loading="lazy" />
        ) : (
          <div className="media-cover media-cover-fallback" aria-hidden="true">
            {item.title?.charAt(0)?.toUpperCase() || 'K'}
          </div>
        )}
      </Link>
      <div className="media-card-content">
        <div className="media-card-meta">
          <span className="tag">{labelFromEnum(item.media_type)}</span>
          <span>{formatDuration(item.duration_seconds)}</span>
        </div>
        <h2><Link to={`/media/${item.id}`}>{item.title}</Link></h2>
        <p>{item.description || 'No description available.'}</p>
        <div className="media-card-footer">
          <span>{labelFromEnum(item.access_tier)}</span>
          <Link className="text-link" to={`/media/${item.id}`}>View details</Link>
        </div>
      </div>
    </article>
  );
}

export default MediaCard;
