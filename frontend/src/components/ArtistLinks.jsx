import React from 'react';
import { Link } from 'react-router-dom';

export default function ArtistLinks({
  artists = [],
  fallback = 'Unknown Artist',
  separator = ', ',
  className = '',
  style = {}
}) {
  const list = Array.isArray(artists)
    ? artists.filter((a) => a && a.name)
    : [];

  if (!list.length) {
    return <span className={className} style={style}>{fallback}</span>;
  }

  return (
    <span className={className} style={style}>
      {list.map((artist, index) => (
        <React.Fragment key={artist.id ? `artist-${artist.id}-${index}` : `artist-name-${index}`}>
          {index > 0 && separator}
          {artist.id ? (
            <Link
              to={`/artists/${artist.id}`}
              onClick={(e) => e.stopPropagation()}
              style={{
                color: 'inherit',
                textDecoration: 'none',
                transition: 'color 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--primary-pink, #ff2e93)';
                e.currentTarget.style.textDecoration = 'underline';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'inherit';
                e.currentTarget.style.textDecoration = 'none';
              }}
            >
              {artist.name}
            </Link>
          ) : (
            <span>{artist.name}</span>
          )}
        </React.Fragment>
      ))}
    </span>
  );
}
